import { describe, expect, it } from 'vitest';
import { calendarDay, eventDates, isPast, matchUniversity, pickNewEvents, priceLabel, taskBody, urlKey } from '@/lib/learning';

describe('urlKey', () => {
  it('ignores scheme, www, case and trailing slash', () => {
    expect(urlKey('https://www.Example.org/HR/')).toBe('example.org/hr');
    expect(urlKey('http://example.org/hr')).toBe('example.org/hr');
  });
});

describe('pickNewEvents', () => {
  const today = '2026-12-14';
  const base = { title: 'HR Forum', url: 'https://hr.test/forum', format: 'online', region: 'ua', start_date: '2027-01-20' };
  it('keeps valid future events and maps fields', () => {
    const [e] = pickNewEvents([{ ...base, provider: 'HR Club', price: '', end_date: '2027-01-21' }], [], today);
    expect(e).toMatchObject({ title: 'HR Forum', provider: 'HR Club', starts_on: '2027-01-20', ends_on: '2027-01-21', price: null });
  });
  it('drops past, broken and duplicate events', () => {
    const out = pickNewEvents(
      [
        { ...base, start_date: '2026-12-01' },
        { ...base, url: 'not a link' },
        { ...base, url: 'https://www.hr.test/forum/' },
        { ...base, url: 'https://other.test/x', title: 'hr forum' },
        { ...base, url: 'https://new.test/a', title: 'Курс', start_date: 'скоро', format: 'weird', region: 'mars' },
        { ...base, url: 'https://new.test/a', title: 'Курс копія' },
      ],
      [{ title: 'HR Forum', url: 'https://hr.test/forum', starts_on: '2027-01-20' }],
      today,
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ title: 'Курс', starts_on: null, format: 'online', region: 'ua' });
  });
  it('keeps a running course that ends later', () => {
    expect(pickNewEvents([{ ...base, start_date: '2026-12-01', end_date: '2027-02-01' }], [], today)).toHaveLength(1);
  });
  it('drops end date before start', () => {
    expect(pickNewEvents([{ ...base, end_date: '2027-01-01' }], [], today)[0].ends_on).toBeNull();
  });
});

describe('formatting', () => {
  it('formats dates', () => {
    expect(eventDates({ starts_on: '2027-01-12', ends_on: null, dates_text: null })).toBe('12 січня 2027 р.');
    expect(eventDates({ starts_on: '2027-01-12', ends_on: '2027-01-14', dates_text: null })).toBe('12–14 січня 2027 р.');
    expect(eventDates({ starts_on: '2027-01-30', ends_on: '2027-02-02', dates_text: null })).toBe('30 січня – 2 лютого 2027 р.');
    expect(eventDates({ starts_on: null, ends_on: null, dates_text: 'у власному темпі' })).toBe('у власному темпі');
  });
  it('past, price, calendar day', () => {
    expect(isPast({ starts_on: '2026-12-01', ends_on: null }, '2026-12-14')).toBe(true);
    expect(isPast({ starts_on: '2026-12-01', ends_on: '2026-12-20' }, '2026-12-14')).toBe(false);
    expect(isPast({ starts_on: null, ends_on: null }, '2026-12-14')).toBe(false);
    expect(priceLabel({ price: null, is_free: true })).toBe('Безкоштовно');
    expect(priceLabel({ price: null, is_free: null })).toBe('Уточнюйте');
    expect(calendarDay({ starts_on: '2026-12-01', ends_on: '2026-12-20' }, '2026-12-14')).toBe('2026-12-14');
    expect(calendarDay({ starts_on: '2027-01-12', ends_on: null }, '2026-12-14')).toBe('2027-01-12');
    expect(calendarDay({ starts_on: null, ends_on: null }, '2026-12-14')).toBeNull();
  });
  it('task text has title, provider, dates and link', () => {
    expect(
      taskBody({ title: 'HR Forum', provider: 'HR Club', starts_on: '2027-01-12', ends_on: null, dates_text: null, format: 'offline', city: 'Київ', url: 'https://hr.test' }),
    ).toBe('Навчання: HR Forum (HR Club) — 12 січня 2027 р., офлайн, Київ. https://hr.test');
  });
});

describe('matchUniversity', () => {
  const unis = [
    { id: 'a', name: 'Київський національний університет будівництва і архітектури', short_name: 'КНУБА' },
    { id: 'b', name: 'Національний авіаційний університет', short_name: 'НАУ' },
  ];
  it('finds by abbreviation as a whole word or by full name', () => {
    expect(matchUniversity('День кар’єри КНУБА 2027', unis)).toBe('a');
    expect(matchUniversity('Ярмарок у Національний авіаційний університет', unis)).toBe('b');
    expect(matchUniversity('НАУКОВА конференція', unis)).toBeNull();
    expect(matchUniversity(null, unis)).toBeNull();
  });
});

describe('materials', () => {
  it('maps type, publication date and value; unknown type becomes event', () => {
    const [m, e] = pickNewEvents(
      [
        { title: 'Звіт про ринок праці', url: 'https://r.test/a', format: 'online', region: 'ua', item_type: 'research', published_date: '2026-12-10', value: 'Для планування зарплат' },
        { title: 'Вебінар', url: 'https://r.test/b', format: 'online', region: 'ua', item_type: 'podcast', start_date: '2027-01-10' },
      ],
      [],
      '2026-12-14',
    );
    expect(m).toMatchObject({ item_type: 'research', published_on: '2026-12-10', value: 'Для планування зарплат', starts_on: null });
    expect(e.item_type).toBe('event');
  });
  it('material is past after 60 days and shows its publication date', () => {
    expect(isPast({ starts_on: null, ends_on: null, published_on: '2026-12-01' }, '2026-12-14')).toBe(false);
    expect(isPast({ starts_on: null, ends_on: null, published_on: '2026-09-01' }, '2026-12-14')).toBe(true);
    expect(eventDates({ starts_on: null, ends_on: null, dates_text: null, published_on: '2026-12-10' })).toBe('опубліковано 10 грудня 2026 р.');
  });
});

describe('plan and materials', async () => {
  const { planMonths, monthCells, coversDay, inMonth, materialMime, storageName, fileSizeLabel } = await import('./learning');
  it('planMonths crosses the year', () => {
    expect(planMonths('2026-12-14')).toEqual(['2026-12-01', '2027-01-01', '2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01']);
  });
  it('monthCells starts on Monday', () => {
    const c = monthCells('2027-02-01'); // 1 лютого 2027 — понеділок
    expect(c[0]).toBe('2027-02-01');
    expect(c.length).toBe(28);
    const d = monthCells('2026-12-01'); // вівторок
    expect(d[0]).toBeNull();
    expect(d[1]).toBe('2026-12-01');
    expect(d.at(-1)).toBe('2026-12-31');
  });
  it('coversDay and inMonth', () => {
    const e = { starts_on: '2027-01-30', ends_on: '2027-02-02' };
    expect(coversDay(e, '2027-02-01')).toBe(true);
    expect(coversDay(e, '2027-02-03')).toBe(false);
    expect(inMonth(e, '2027-01-01')).toBe(true);
    expect(inMonth(e, '2027-02-01')).toBe(true);
    expect(inMonth(e, '2027-03-01')).toBe(false);
    expect(inMonth({ starts_on: null, ends_on: null }, '2027-03-01')).toBe(false);
  });
  it('materials helpers', () => {
    expect(materialMime('Звіт.PPTX')).toContain('presentationml');
    expect(materialMime('virus.exe')).toBeNull();
    expect(storageName('Презентація курсу.pdf')).toBe('file.pdf');
    expect(storageName('Slides v2 (final).pdf')).toBe('Slides_v2_final.pdf');
    expect(fileSizeLabel(1536 * 1024)).toBe('1,5 МБ');
  });
});

describe('priceKind', async () => {
  const { priceKind } = await import('./learning');
  it('classifies prices', () => {
    expect(priceKind({ price: 'Безкоштовно', is_free: null })).toBe('free');
    expect(priceKind({ price: null, is_free: true })).toBe('free');
    expect(priceKind({ price: '0 грн', is_free: null })).toBe('free');
    expect(priceKind({ price: '4 900 грн', is_free: null })).toBe('paid');
    expect(priceKind({ price: 'Платно', is_free: null })).toBe('paid');
    expect(priceKind({ price: null, is_free: null })).toBe('unknown');
  });
});

describe('projects', async () => {
  const { defaultStudentEvent, projectFormSchema } = await import('./projects');
  it('builds the Students label like the import does', () => {
    expect(defaultStudentEvent('КНУБА', '2025-03-14')).toBe('КНУБА, березень 2025');
    expect(defaultStudentEvent('КНУБА', null)).toBe('КНУБА');
    expect(defaultStudentEvent(null, '2025-03-14')).toBeNull();
  });
  it('validates the form', () => {
    const base = { title: 'День кар’єри', university_id: '', event_id: '', starts_on: '2027-03-10', ends_on: '2027-03-09', participant_ids: [], participants_note: '', student_event: '', summary: '' };
    expect(projectFormSchema.safeParse(base).success).toBe(false);
    const ok = projectFormSchema.parse({ ...base, ends_on: '' });
    expect(ok.ends_on).toBeNull();
    expect(ok.university_id).toBeNull();
  });
});
