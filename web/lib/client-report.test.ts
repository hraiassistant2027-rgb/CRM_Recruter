import { describe, expect, it } from 'vitest';
import { clientReportBody, clientReportStats, type ReportApp, type ReportMeeting, type ReportStage } from './client-report';
import { buildMimeEmail, parseAddressList } from './email';

const st = (code: string, order: number, kind = 'open', contact: string | null = null): ReportStage => ({ id: code, code, name: code, sort_order: order, kind, contact_kind: contact });
const STAGES = [
  st('new', 1),
  st('resume_processed', 2),
  st('first_contact', 3),
  st('phone_interview', 5, 'open', 'phone'),
  st('manager_interview', 6, 'open', 'manager'),
  st('offer', 8, 'offer', 'offer'),
  st('hired', 11, 'hired', 'start'),
  st('rejected', 12, 'rejected'),
  st('withdrawn', 13, 'withdrawn'),
];
const app = (id: string, stage: string, past: string[] = [], reason: string | null = null): ReportApp => ({
  id,
  candidate_id: `c-${id}`,
  full_name: `Кандидат ${id}`,
  stage_id: stage,
  rejection_reason: reason,
  past_stage_ids: past,
});

describe('звіт замовнику: підсумок воронки', () => {
  const now = new Date('2026-12-14T10:00:00Z');
  const apps = [
    app('a', 'new'), // ще не прозвонений
    app('b', 'resume_processed', ['new']), // ще не прозвонений
    app('c', 'phone_interview', ['new', 'first_contact']),
    app('d', 'manager_interview', ['phone_interview']),
    app('e', 'rejected', ['new', 'first_contact'], 'Не відповідає вимогам'), // прозвонений, відмова компанії
    app('f', 'rejected', ['new'], 'Не відповідає вимогам'), // відсіяний за резюме — не прозвонений
    app('g', 'withdrawn', ['new'], 'Зарплата'), // сам відмовився — розмова була
    app('h', 'withdrawn', ['first_contact'], null),
    app('i', 'hired', ['offer']),
  ];
  const meetings: ReportMeeting[] = [
    { application_id: 'c', starts_at: '2026-12-16T08:00:00Z', kind: 'manager', location: 'Київ, вул. Хрещатик 1', meet_link: null },
    { application_id: 'c', starts_at: '2026-12-18T08:00:00Z', kind: 'manager', location: null, meet_link: null }, // друга — не дублюємо
    { application_id: 'd', starts_at: '2026-12-15T12:30:00Z', kind: 'repeat', location: null, meet_link: 'https://meet.google.com/x' },
    { application_id: 'b', starts_at: '2026-12-15T09:00:00Z', kind: 'phone', location: null, meet_link: null }, // внутрішня, не для замовника
    { application_id: 'a', starts_at: '2026-12-10T09:00:00Z', kind: 'manager', location: null, meet_link: null }, // уже минула
  ];
  const s = clientReportStats(STAGES, apps, meetings, now);

  it('рахує прозвонених, відмови за причинами і тих, хто в роботі', () => {
    expect(s.total).toBe(9);
    expect(s.called).toBe(6); // c, d, e, g, h, i
    expect(s.notCalled).toBe(3);
    expect(s.inWork).toBe(4); // a, b, c, d
    expect(s.rejectedByCompany).toEqual({ count: 2, reasons: [{ reason: 'Не відповідає вимогам', count: 2 }] });
    expect(s.withdrew.count).toBe(2);
    expect(s.withdrew.reasons).toEqual([
      { reason: 'Зарплата', count: 1 },
      { reason: 'причину не вказано', count: 1 },
    ]);
  });

  it('зустрічі: лише з керівником, найближча на кандидата, за часом', () => {
    expect(s.meetings.map((m) => [m.application_id, m.kind])).toEqual([
      ['d', 'repeat'],
      ['c', 'manager'],
    ]);
    expect(s.meetings[0].place).toBe('онлайн, Google Meet: https://meet.google.com/x');
    // для вкладень одразу відмічені: запрошені на зустріч і ті, хто на етапі керівника й далі
    expect(s.suggested.sort()).toEqual(['c', 'd']);
  });

  it('текст листа з цифрами, причинами і зустрічами', () => {
    const body = clientReportBody({ vacancyTitle: 'Прораб', dateLabel: '14.12.2026', stats: s, attachedCount: 2, recruiterName: 'Анна', recruiterPhone: '+380501112233' });
    expect(body).toContain('Надсилаю звіт по вакансії «Прораб» станом на 14.12.2026.');
    expect(body).toContain('Прозвонено кандидатів: 6\nВідмов: 4');
    expect(body).toContain('Не підійшли за нашими вимогами — 2:\n   – Не відповідає вимогам: 2');
    expect(body).toContain('Запрошені на зустріч — 2:\n1. Кандидат d — ');
    expect(body).toMatch(/2\. Кандидат c — .+ о 10:00, Київ, вул\. Хрещатик 1/);
    expect(body).toContain('У вкладенні — резюме відібраних кандидатів (2).');
    expect(body.endsWith('З повагою,\nАнна\n+380501112233')).toBe(true);
  });

  it('без зустрічей і без вкладень', () => {
    const empty = clientReportStats(STAGES, [app('a', 'new')], [], now);
    const body = clientReportBody({ vacancyTitle: 'X', dateLabel: '1.1', stats: empty, attachedCount: 0 });
    expect(body).toContain('Зустрічі з кандидатами ще не призначені.');
    expect(body).not.toContain('У вкладенні');
  });
});

describe('лист з вкладеннями', () => {
  it('multipart/mixed: текст, HTML і файли з українськими назвами', () => {
    const mime = buildMimeEmail({
      fromEmail: 'hr@gmail.com',
      to: 'boss@kan.ua',
      subject: 'Звіт',
      text: 'Текст',
      html: '<p>Текст</p>',
      attachments: [{ name: 'Іваненко Петро — резюме.pdf', type: 'application/pdf', data: new Uint8Array([37, 80, 68, 70]) }],
    });
    expect(mime).toMatch(/^Content-Type: multipart\/mixed; boundary="crm_/m);
    expect(mime).toMatch(/Content-Type: multipart\/alternative; boundary="crm_/);
    expect(mime).toContain(`filename*=UTF-8''${encodeURIComponent('Іваненко Петро — резюме.pdf')}`);
    expect(mime).toContain('Content-Type: application/pdf; name=');
    expect(mime).toContain(Buffer.from('%PDF').toString('base64'));
    expect(/[^\x00-\x7f]/.test(mime)).toBe(false); // лише ASCII — безпечно для Gmail
  });
  it('без вкладень — як раніше, multipart/alternative', () => {
    const mime = buildMimeEmail({ fromEmail: 'hr@gmail.com', to: 'a@b.ua', subject: 'Т', text: 'т', html: '<p>т</p>' });
    expect(mime).toContain('Content-Type: multipart/alternative;');
    expect(mime).not.toContain('multipart/mixed');
  });
  it('розбір адрес замовника', () => {
    expect(parseAddressList('Boss@Kan.ua; hr@kan.ua, boss@kan.ua')).toEqual({ list: ['boss@kan.ua', 'hr@kan.ua'], bad: [] });
    expect(parseAddressList('не-адреса').bad).toEqual(['не-адреса']);
  });
});
