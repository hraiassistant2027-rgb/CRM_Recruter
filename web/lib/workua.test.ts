import { describe, expect, it, vi, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));
import {
  WorkuaError,
  dispositionName,
  responseToCandidate,
  workuaCheck,
  workuaJobs,
  workuaQuota,
  workuaResponseFile,
  workuaDiagnose,
  workuaProbe,
  workuaResponsesOfType,
  workuaResponses,
} from './workua';

afterEach(() => vi.unstubAllGlobals());

const creds = { login: 'crm@kan.ua', password: 'секрет' };
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers });

describe('Work.ua API', () => {
  it('кожен запит: Basic-авторизація, User-Agent з контактом і українська мова', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(null, 404));
    vi.stubGlobal('fetch', fetchMock);
    await workuaCheck(creds); // 404 = вакансій немає, вхід правильний
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.work.ua/jobs/my?page=1&limit=10');
    const h = init.headers as Record<string, string>;
    expect(Buffer.from(h.Authorization.replace('Basic ', ''), 'base64').toString('utf8')).toBe('crm@kan.ua:секрет');
    expect(h['User-Agent']).toBe('KAN-CRM (crm@kan.ua)');
    expect(h['X-Locale']).toBe('uk_UA');
  });

  it('коди помилок → зрозумілі причини', async () => {
    for (const [status, kind] of [
      [401, 'auth'],
      [403, 'blocked'],
      [429, 'rate'],
      [500, 'temporary'],
    ] as const) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({}, status)));
      const err = await workuaCheck(creds).catch((e) => e);
      expect(err).toBeInstanceOf(WorkuaError);
      expect(err.kind).toBe(kind);
    }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({ status: 'error', errors: [{ id: 'x', message: 'не вибрано місто' }] }, 400)));
    await expect(workuaCheck(creds)).rejects.toThrow(/не вибрано місто/);
  });

  it('вакансії гортаються сторінками до last_page', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(json({ status: 'ok', items: [{ id: 1, name: 'Прораб', active: 1, blocked: 0, region: 108 }], pagination: { last_page: 2 } }))
      .mockResolvedValueOnce(json({ status: 'ok', items: [{ id: 2, name: 'Муляр', active: 0, blocked: 1 }], pagination: { last_page: 2 } }));
    vi.stubGlobal('fetch', fetchMock);
    const jobs = await workuaJobs(creds);
    expect(jobs.map((j) => [j.id, j.active, j.blocked, j.region])).toEqual([
      [1, true, false, 108],
      [2, false, true, null],
    ]);
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.work.ua/jobs/my?all=1&page=2&limit=100');
  });

  it('відгуки: параметри запиту і порожній результат при 404', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 'ok', items: [{ id: '15', job_id: 7 }, { id: 'x' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const list = await workuaResponses(creds, { lastId: 10, sort: 1 });
    expect(list.map((r) => r.id)).toEqual([15]);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.work.ua/jobs/responses?limit=50&last_id=10&sort=1');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(null, 404)));
    expect(await workuaResponses(creds)).toEqual([]);
  });

  it('усі види відгуків: резюме, телефон, чат', async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ status: 'ok', items: [] }));
    vi.stubGlobal('fetch', fetchMock);
    await workuaResponses(creds, { sort: 0, types: ['send', 'phonecall', 'messenger'] });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.searchParams.getAll('from_type[]')).toEqual(['send', 'phonecall', 'messenger']);
  });

  it('діагностика: скільки вакансій і відгуків бачить вхід', async () => {
    const route = (url: string) => {
      if (url.includes('/jobs/my?page')) return json(null, 404);
      if (url.includes('/jobs/my?all=1')) return json({ status: 'ok', items: [{ id: 1 }, { id: 2 }], pagination: { total: 2 } });
      if (url.includes('send')) return json({ status: 'ok', items: [{ id: 5, job_id: 1, date: '2026-12-20T10:00:00+02:00', fio: 'Гончаров Іван' }] });
      if (url.includes('messenger')) return json({ status: 'ok', items: [{ id: 6, date: '2026-12-22T10:00:00+02:00' }] });
      return json(null, 404);
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => route(url)));
    const d = await workuaDiagnose(creds);
    expect({ ...d, latest: undefined, order: undefined }).toEqual({
      jobsOwn: 0,
      jobsCompany: 2,
      responses: { send: 1, phonecall: 0, messenger: 1 },
      shape: 'ключі: status, items',
      latest: undefined,
      order: undefined,
    });
    expect(d.latest).toEqual([
      { id: 6, jobId: null, date: '2026-12-22T10:00:00+02:00', fio: '', kind: 'messenger' },
      { id: 5, jobId: 1, date: '2026-12-20T10:00:00+02:00', fio: 'Гончаров Іван', kind: 'send' },
    ]);
  });

  it('відгуки одного виду: якщо Work.ua віддає від старих до нових, гортаємо вперед до найновішого', async () => {
    const page = (from: number, n: number) => ({ items: Array.from({ length: n }, (_, i) => ({ id: from + i, date: '2026-12-01T10:00:00+02:00' })) });
    const fetchMock = vi.fn(async (url: string) => {
      const last = Number(new URL(url).searchParams.get('last_id') ?? 0);
      if (!last) return json(page(1, 50));
      if (last === 50) return json(page(51, 50));
      if (last === 100) return json(page(101, 7));
      return json(null, 404);
    });
    vi.stubGlobal('fetch', fetchMock);
    const w = await workuaResponsesOfType(creds, 'send', { maxPages: 10 });
    expect([w.order, w.pages, w.complete, w.list.length, Math.max(...w.list.map((r) => r.id))]).toEqual(['oldest-first', 3, true, 107, 107]);
    expect(String(fetchMock.mock.calls[1][0])).toContain('last_id=50');
  });

  it('відгуки одного виду: від нових до старих — назад через before_id до вікна днів', async () => {
    const items = (ids: number[], date: string) => ({ items: ids.map((id) => ({ id, date })) });
    const fetchMock = vi.fn(async (url: string) => {
      const before = Number(new URL(url).searchParams.get('before_id') ?? 0);
      if (!before) return json(items(Array.from({ length: 50 }, (_, i) => 200 - i), '2026-12-22T10:00:00+02:00'));
      return json(items(Array.from({ length: 50 }, (_, i) => 150 - i), '2026-10-01T10:00:00+02:00'));
    });
    vi.stubGlobal('fetch', fetchMock);
    const w = await workuaResponsesOfType(creds, 'phonecall', { sinceMs: Date.parse('2026-12-01'), maxPages: 10 });
    expect([w.order, w.pages, w.list.length, w.list[0].from_type]).toEqual(['newest-first', 2, 100, 'phonecall']);
    expect(String(fetchMock.mock.calls[1][0])).toContain('before_id=151');
  });

  it('глибша перевірка: кожен запит окремо, збій одного не зупиняє решту', async () => {
    const r = (date: string) => ({ id: 1, date });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json({ items: [r('2026-11-13T10:00:00+02:00'), r('2026-11-01T10:00:00+02:00')] }))
        .mockRejectedValueOnce(new Error('network'))
        .mockResolvedValueOnce(json({ items: [{ candidate_id: 1, updated_datetime: '2026-12-22T11:00:00+02:00' }], pagination: { total: 120 } }))
        .mockResolvedValueOnce(json({ items: [{ id: 9, name: 'Бухгалтер', date: '2026-12-20T10:00:00+02:00' }] }))
        .mockResolvedValueOnce(json({ items: [r('2026-11-09T10:00:00+02:00')] }))
        .mockResolvedValueOnce(json({ items: [{ candidate_id: 2, updated_datetime: '2026-12-22T12:00:00+02:00' }], pagination: { total: 38 } })),
    );
    const steps = await workuaProbe(creds, [9]);
    expect(steps.map((s) => [s.label, s.ok])).toEqual([
      ['Загальний список відгуків, без сортування', true],
      ['Загальний список відгуків, sort=1', false],
      ['Кандидати нового кабінету Work.ua (/candidates)', true],
      ['Активні вакансії компанії', true],
      ['«Бухгалтер»: відгуки вакансії', true],
      ['«Бухгалтер»: кандидати вакансії в новому кабінеті', true],
    ]);
    expect(steps[0].info).toMatch(/^2 шт\., найновіший 13\.11\.26/);
    expect(steps[1].info).toMatch(/не відповідає/);
    expect(steps[5].info).toMatch(/^38 шт\., остання активність 22\.12\.26/);
  });

  it('залишки публікацій і контактів', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json([{ id: 'standart_job', total: 10 }]))
        .mockResolvedValueOnce(json([{ region: null, in_stock: 5, expire_date: '2027-01-31' }])),
    );
    expect(await workuaQuota(creds)).toEqual({
      publications: [{ id: 'standart_job', total: 10 }],
      contacts: [{ region: null, in_stock: 5, expire_date: '2027-01-31' }],
    });
  });

  it('файл відгуку: переходимо за тимчасовим посиланням без пароля', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'https://files.example/presigned?sig=1' } }))
      .mockResolvedValueOnce(
        new Response('PDFDATA', { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': "attachment; filename*=UTF-8''%D0%A0%D0%B5%D0%B7%D1%8E%D0%BC%D0%B5.pdf" } }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const file = await workuaResponseFile(creds, 7, 15);
    expect(file?.name).toBe('Резюме.pdf');
    expect(file?.bytes.toString()).toBe('PDFDATA');
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.work.ua/response_files/7/15');
    expect(fetchMock.mock.calls[1][1]?.headers).toBeUndefined();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json(null, 404)));
    expect(await workuaResponseFile(creds, 7, 16)).toBeNull();
  });

  it('ім’я файлу з Content-Disposition', () => {
    expect(dispositionName('attachment; filename="cv.docx"')).toBe('cv.docx');
    expect(dispositionName(null)).toBeNull();
  });
});

describe('відгук → картка кандидата', () => {
  it('звичайний відгук з резюме', () => {
    const c = responseToCandidate({
      id: 1,
      fio: 'Іваненко  Іван',
      phone: '+380 (67) 123-45-67',
      email: 'ivan@example.com',
      type: 'resume',
      text: '<p>Досвід: прораб 5 років</p>',
      cover: 'Хочу у вашу команду',
    });
    expect(c.raw.full_name).toBe('Іваненко Іван');
    expect(c.raw.phone).toBe('+380 (67) 123-45-67');
    expect(c.raw.summary).toContain('Супровідний лист:\nХочу у вашу команду');
    expect(c.raw.summary).toContain('Досвід: прораб 5 років');
    expect(c.confidential).toBe(false);
  });

  it('конфіденційне резюме і відгук без резюме', () => {
    const c = responseToCandidate({ id: 2, fio: '', type: 'easy', cover: 'Подзвоніть', from_type: 'send' });
    expect(c.raw.full_name).toBe('Конфіденційне резюме (Work.ua)');
    expect(c.raw.summary).toMatch(/^Конфіденційне резюме.*Відгук без резюме\./);
    expect(c.confidential).toBe(true);
  });
});
