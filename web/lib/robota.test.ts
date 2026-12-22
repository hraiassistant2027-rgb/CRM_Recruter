import { describe, expect, it, vi, afterEach } from 'vitest';

vi.mock('server-only', () => ({}));
import { applyFileType, applyToCandidate, inactiveState, robotaApplies, robotaApplyFile, robotaCities, robotaLogin, robotaVacancies } from './robota';

afterEach(() => vi.unstubAllGlobals());

const reply = (body: unknown, status = 200) =>
  vi.fn().mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

describe('robota.ua', () => {
  it('вхід повертає токен у різних форматах відповіді', async () => {
    vi.stubGlobal('fetch', reply('"eyJhbGciOiJIUzI1NiJ9.payload.signature"'));
    expect(await robotaLogin('hr@kan.ua', 'x')).toBe('eyJhbGciOiJIUzI1NiJ9.payload.signature');
    vi.stubGlobal('fetch', reply({ token: 'eyJhbGciOiJIUzI1NiJ9.other.sig' }));
    expect(await robotaLogin('hr@kan.ua', 'x')).toBe('eyJhbGciOiJIUzI1NiJ9.other.sig');
  });

  it('невірний пароль — зрозуміла помилка', async () => {
    vi.stubGlobal('fetch', reply({ message: 'bad' }, 401));
    await expect(robotaLogin('hr@kan.ua', 'x')).rejects.toThrow(/логін або пароль/);
  });

  it('403: розрізняє захист сайту і відмову користувачу', async () => {
    const res = (body: string, headers: Record<string, string>) => vi.fn().mockResolvedValue(new Response(body, { status: 403, headers }));
    vi.stubGlobal('fetch', res('<html>Attention Required</html>', { 'content-type': 'text/html', 'cf-ray': 'abc-FRA' }));
    await expect(robotaLogin('hr@kan.ua', 'x')).rejects.toThrow(/Захист сайту.*cf-ray abc-FRA/);
    vi.stubGlobal('fetch', res('', { 'x-trace-id': 't1', 'cf-ray': 'abc-FRA' }));
    await expect(robotaLogin('hr@kan.ua', 'x')).rejects.toThrow(/відмовив у вході цьому користувачу.*trace t1/);
  });

  it('список вакансій і відгуків', async () => {
    vi.stubGlobal('fetch', reply({ vacancies: [{ id: 101, name: 'Прораб', state: 'Publicated', cityName: 'Київ' }, { vacancyId: 0 }] }));
    expect(await robotaVacancies('t')).toEqual([{ id: 101, name: 'Прораб', state: 'Publicated', city: 'Київ' }]);
    vi.stubGlobal('fetch', reply({ applies: [{ id: 7, name: 'Іван' }] }));
    expect((await robotaApplies('t', 101, 0)).map((a) => a.id)).toEqual([7]);
  });

  it('закриті вакансії не перевіряємо', () => {
    expect(inactiveState('Closed')).toBe(true);
    expect(inactiveState('Publicated')).toBe(false);
    expect(inactiveState(null)).toBe(false);
  });

  it('відгук → поля картки', () => {
    const r = applyToCandidate({
      id: 1,
      resumeId: 555,
      name: ' Петренко Іван ',
      eMail: 'ivan@test.ua',
      phones: [{ value: '+380 (67) 123-45-67' }],
      speciality: 'Прораб',
      cityName: 'Київ',
      salary: 40000,
      skillsSummary: '<p>AutoCAD,&nbsp;кошториси</p>',
      experiences: [
        { position: 'Майстер', company: 'Буд', dateFrom: '2020-01-01T00:00:00', dateTo: '2022-01-01T00:00:00', description: '<b>Нагляд</b>' },
        { position: '', company: '' },
      ],
    });
    expect(r.raw.full_name).toBe('Петренко Іван');
    expect(r.raw.phone).toBe('+380 (67) 123-45-67');
    expect(r.raw.desired_salary).toBe('40000');
    expect(r.raw.summary).toContain('AutoCAD, кошториси');
    expect(r.raw.summary).toContain('https://robota.ua/candidates/555');
    expect(r.experience).toHaveLength(1);
    expect(r.experience[0]).toMatchObject({ position: 'Майстер', start: '2020-01-01', end: '2022-01-01', description: 'Нагляд' });
    expect(r.months).toBeGreaterThan(23);
  });

  it('відгук без імені', () => {
    expect(applyToCandidate({ id: 2, experiences: [{ dateFrom: '0001-01-01T00:00:00', position: 'X' }] }).raw.full_name).toBe('Без імені (robota.ua)');
  });

  it('місто за довідником, контакти з contacts, опис резюме-файлом', async () => {
    vi.stubGlobal('fetch', reply([{ id: 1, name: 'Киев', nameUkr: 'Київ' }]));
    const cities = await robotaCities();
    const a = {
      id: 3,
      cityId: 1,
      fileName: 'cv.pdf',
      contacts: { phones: [{ value: '+380671234567' }], emails: [{ value: 'a@test.ua' }] },
      resumeFile: { summary: 'Кошторисник, 5 років' },
    };
    const { raw } = applyToCandidate(a, { cities });
    expect(raw).toMatchObject({ city: 'Київ', phone: '+380671234567', email: 'a@test.ua' });
    expect(raw.summary).toContain('Кошторисник, 5 років');
    expect(raw.summary).toContain('прикріпив файл');
    expect(applyToCandidate(a, { cities, fileSaved: true }).raw.summary).not.toContain('прикріпив файл');
    vi.stubGlobal('fetch', reply({ vacancies: [{ vacancyId: 5, vacancyName: 'Муляр', cityId: 1 }] }));
    expect((await robotaVacancies('t', cities))[0].city).toBe('Київ');
  });

  it('тип резюме для файлу', () => {
    expect(applyFileType({ id: 1, resumeType: 'AttachedFile' })).toBe('AttachedFile');
    expect(applyFileType({ id: 1, resumeType: 2 })).toBe('Notepad');
    expect(applyFileType({ id: 1, resumeType: 'NoCvApply', fileName: 'x.pdf' })).toBeNull();
    expect(applyFileType({ id: 1, resumeType: 'Interaction' })).toBeNull();
    expect(applyFileType({ id: 1, fileName: 'x.pdf' })).toBe('AttachedFile');
  });

  it('файл резюме: формат за вмістом, назва із заголовка', async () => {
    const file = (body: string, headers: Record<string, string>, status = 200) => vi.fn().mockResolvedValue(new Response(body, { status, headers }));
    const a = { id: 9, resumeType: 'Notepad' };
    const f = file('%PDF-1.7 ...', { 'content-type': 'application/octet-stream', 'content-disposition': "attachment; filename*=UTF-8''%D0%86%D0%B2%D0%B0%D0%BD.pdf" });
    vi.stubGlobal('fetch', f);
    expect(await robotaApplyFile('t', a)).toMatchObject({ name: 'Іван.pdf', ext: 'pdf' });
    expect(f.mock.calls[0][0]).toBe('https://employer-api.robota.ua/apply/getfile/9?resumeType=Notepad');
    vi.stubGlobal('fetch', file('%PDF-1.7', {}));
    expect(await robotaApplyFile('t', a)).toMatchObject({ name: 'resume-9.pdf', ext: 'pdf' });
    vi.stubGlobal('fetch', file('{"key":"x"}', { 'content-type': 'application/json' }, 500));
    expect(await robotaApplyFile('t', a)).toBeNull();
    vi.stubGlobal('fetch', file('', {}, 503));
    await expect(robotaApplyFile('t', a)).rejects.toThrow(/спробуємо пізніше/);
  });
});
