import { describe, expect, it } from 'vitest';
import {
  eventAvailability,
  NOT_DONE,
  type ItemApproval,
  availableFor,
  doneItems,
  debtOf,
  compStatus,
  directionBalances,
  dirColumns,
  parseDir,
  GENERAL,
  addMonths,
  adExpenses,
  byCategory,
  byMonth,
  documentCoverage,
  estimateRows,
  fundingByItem,
  parseAmount,
  fundingTotals,
  uah,
  nextDate,
  occurrences,
  yearlyCost,
  type BudgetCategory,
  type BudgetExpense,
  type EstimateItem,
} from './budget';

const cat = (id: string, code: string | null = null): BudgetCategory => ({ id, name: id, code, color: '#000000', sort_order: 1, is_active: true });
const exp = (id: string, category_id: string, amount: number, expense_date: string, status: BudgetExpense['status'], extra: Partial<BudgetExpense> = {}): BudgetExpense => ({
  id, category_id, title: id, amount, expense_date, status, vendor: null, number: null, legal_entity_id: null, vacancy_id: null, project_id: null,
  estimate_item_id: null, recurring_id: null, comment: null, approval_note: null, approved_by: null, approved_at: null, file_name: null, created_by: null, funding_source: 'direct', approved_amount: null, ...extra,
});

describe('дати регулярних платежів', () => {
  it('додає місяці, не виходячи за кінець місяця', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-11-15', 3)).toBe('2027-02-15');
    expect(addMonths('2026-03-10', -3)).toBe('2025-12-10');
    expect(nextDate('2026-12-18', 'year')).toBe('2027-12-18');
  });

  it('рахує майбутні оплати в періоді і річну вартість', () => {
    const r = { next_date: '2026-12-18', period: 'month' as const, is_active: true, amount: 950 };
    expect(occurrences(r, '2026-12-01', '2027-03-31')).toEqual(['2026-12-18', '2027-01-18', '2027-02-18', '2027-03-18']);
    expect(occurrences({ ...r, is_active: false }, '2026-12-01', '2027-03-31')).toEqual([]);
    expect(yearlyCost(r)).toBe(11400);
    expect(yearlyCost({ amount: 9000, period: 'quarter' })).toBe(36000);
  });
});

describe('план / факт', () => {
  const cats = [cat('ads', 'ads'), cat('events'), cat('ai')];
  const plans = [
    { category_id: 'events', month: '2026-11-01', amount: 150000 },
    { category_id: 'ai', month: '2026-12-01', amount: 2000 },
  ];
  const expenses = [
    exp('loc', 'events', 109568, '2026-11-12', 'paid'),
    exp('forum', 'events', 35000, '2026-12-28', 'planned'),
    exp('hr', 'events', 6000, '2026-12-23', 'rejected'),
    exp('gpt', 'ai', 900, '2026-12-05', 'paid'),
    ...adExpenses([{ id: 'w', source_id: 's', amount: 12000, paid_on: '2026-12-10', number: null, legal_entity_id: null, kind: 'package', comment: null }], 'ads', () => 'Work.ua'),
  ];

  it('рахує по статтях: оплачено, заплановано, залишок; відхилене не рахується', () => {
    const rows = byCategory(cats, plans, expenses, '2026-01-01', '2026-12-31');
    const ev = rows.find((r) => r.category.id === 'events')!;
    expect(ev).toMatchObject({ plan: 150000, fact: 109568, open: 35000, left: 5432 });
    expect(rows.find((r) => r.category.id === 'ads')!.fact).toBe(12000);
    expect(rows.reduce((a, r) => a + r.share, 0)).toBeCloseTo(1);
  });

  it('рахунки за рекламу стають оплаченими витратами статті «Реклама вакансій»', () => {
    const ad = expenses.find((e) => e.fromAds)!;
    expect(ad).toMatchObject({ category_id: 'ads', status: 'paid', amount: 12000, title: 'Work.ua · пакет публікацій' });
  });

  it('розкладає по місяцях', () => {
    const m = byMonth(2026, plans, expenses);
    expect(m[10]).toMatchObject({ plan: 150000, fact: 109568, open: 0 });
    expect(m[11]).toMatchObject({ plan: 2000, fact: 12900, open: 35000 });
  });

  it('частка витрат із документом (без реклами)', () => {
    const d = documentCoverage([...expenses, exp('doc', 'ai', 100, '2026-12-01', 'paid', { file_name: 'чек.pdf' })]);
    expect(d.total).toBe(110568);
    expect(d.withDoc).toBe(100);
    expect(d.missing).toBe(2);
  });
});

describe('кошторис заходу', () => {
  const item = (id: string, parent_id: string | null, planned: number, sort_order = 0): EstimateItem => ({ id, project_id: 'p', parent_id, title: id, quantity: null, unit_price: null, planned, sort_order });
  it('план статті = сума підстатей, факт — оплачені витрати по статтях', () => {
    const items = [item('Призи', null, 0, 1), item('Powerbank', 'Призи', 2999, 1), item('Навушники', 'Призи', 5101, 2), item('Локація', null, 109568, 2)];
    const res = estimateRows(items, [
      { estimate_item_id: 'Powerbank', amount: 2999, status: 'paid' },
      { estimate_item_id: 'Локація', amount: 109568, status: 'paid' },
      { estimate_item_id: 'Навушники', amount: 5101, status: 'planned' },
      { estimate_item_id: null, amount: 500, status: 'paid' },
    ]);
    expect(res.rows.map((r) => [r.item.id, r.level, r.plan, r.fact])).toEqual([
      ['Призи', 0, 8100, 2999],
      ['Powerbank', 1, 2999, 2999],
      ['Навушники', 1, 5101, 0],
      ['Локація', 0, 109568, 109568],
    ]);
    expect(res.plan).toBe(117668);
    expect(res.unassigned).toBe(500);
    expect(res.fact).toBe(113067);
  });

  it('надходження мінус повернення', () => {
    expect(fundingTotals([
      { kind: 'income', amount: 19266 },
      { kind: 'refund', amount: 5416 },
    ])).toEqual({ income: 19266, refund: 5416, net: 13850 });
  });

  it('перерозподіл не змінює загальну суму, компенсація співробітнику — не надходження', () => {
    expect(fundingTotals([
      { kind: 'income', amount: 1000 },
      { kind: 'transfer', amount: -300 },
      { kind: 'transfer', amount: 300 },
      { kind: 'compensation', amount: 200 },
    ]).net).toBe(1000);
  });

  it('цільове фінансування за статтями кошторису (як у «Кандидат мрії»)', () => {
    const items = [
      { id: 'print', parent_id: null, title: 'Поліграфія', sort_order: 2 },
      { id: 'comics', parent_id: 'print', title: 'Комікси', sort_order: 1 },
      { id: 'brand', parent_id: null, title: 'Брендування', sort_order: 5 },
    ];
    const res = fundingByItem(
      items,
      [
        { kind: 'income', amount: 15655, estimate_item_id: 'print' },
        { kind: 'income', amount: 3611, estimate_item_id: 'brand' },
      ],
      [
        { status: 'paid', estimate_item_id: 'comics', amount: 10720, funding_source: 'received' },
        { status: 'paid', estimate_item_id: 'print', amount: 3130, funding_source: 'received' },
        { status: 'paid', estimate_item_id: 'print', amount: 999, funding_source: 'direct' },
      ],
    );
    expect(res.rows.map((r) => [r.title, r.received, r.spent, r.left, r.short])).toEqual([
      ['Поліграфія', 15655, 3130, 12525, 0],
      ['Поліграфія → Комікси', 0, 10720, 0, -10720],
      ['Брендування', 3611, 0, 3611, 0],
    ]);
    // «Разом» не гасить нестачу одного напряму залишком іншого
    expect(res.left).toBe(16136);
    expect(res.short).toBe(-10720);
  });

  it('транші статті: початковий і додаткові, особисті кошти — лише через компенсацію з отриманих коштів', () => {
    const items = [{ id: 'a', parent_id: null, title: 'Друк', sort_order: 1 }];
    const res = fundingByItem(
      items,
      [
        { id: 'f2', kind: 'income', amount: 2000, estimate_item_id: 'a', received_on: '2026-03-10' },
        { id: 'f1', kind: 'income', amount: 5000, estimate_item_id: 'a', received_on: '2026-03-01' },
        { id: 'f3', kind: 'refund', amount: 500, estimate_item_id: 'a', received_on: '2026-03-20' },
        { id: 'c1', kind: 'compensation', amount: 2000, estimate_item_id: 'a', received_on: '2026-03-21', comp_source: 'received' },
        { id: 'c2', kind: 'compensation', amount: 1000, estimate_item_id: 'a', received_on: '2026-03-22', comp_source: 'received' },
        { id: 'c3', kind: 'compensation', amount: 900, estimate_item_id: 'a', received_on: '2026-03-23', comp_source: 'direct' },
      ],
      [
        { status: 'paid', estimate_item_id: 'a', amount: 4000, funding_source: 'personal' },
        { status: 'paid', estimate_item_id: 'a', amount: 3000, funding_source: 'personal' },
      ],
    );
    expect(res.rows[0].tranches.map((t) => [t.label, t.amount])).toEqual([
      ['Початковий транш', 5000],
      ['Додатковий транш №1', 2000],
    ]);
    expect([res.rows[0].received, res.rows[0].spent, res.rows[0].left]).toEqual([6500, 3000, 3500]);
  });

  it('погодження статей: змішаний статус батьківської і «N з M»', () => {
    const base = { project_id: 'p', quantity: null, unit_price: null, planned: 100 };
    const res = estimateRows(
      [
        { ...base, id: 't', parent_id: null, title: 'Т', sort_order: 1 },
        { ...base, id: 'k1', parent_id: 't', title: 'К1', sort_order: 1, approval: 'approved' },
        { ...base, id: 'k2', parent_id: 't', title: 'К2', sort_order: 2 },
        { ...base, id: 'o', parent_id: null, title: 'О', sort_order: 2, approval: 'rejected' },
      ],
      [],
    );
    expect(res.rows[0].approval).toMatchObject({ state: 'mixed', yes: 1, total: 2 });
    expect(res.rows[3].approval.state).toBe('rejected');
    expect(res.approval).toMatchObject({ yes: 1, no: 1, total: 3 });
    expect([res.rejected, res.pending]).toEqual([100, 100]);
    expect(res.plan).toBe(300);
  });

  it('сума факту з клітинки', () => {
    expect(parseAmount('8 500,5')).toBe(8500.5);
    expect(parseAmount('0')).toBe(0);
    expect(parseAmount('-5')).toBeNull();
    expect(parseAmount('1.234')).toBeNull();
  });

  it('гроші у форматі макета', () => {
    expect(uah(152107).replace(/\s/g, ' ')).toBe('152 107 ₴');
  });

  it('компенсація: борг, статус, без зміни факту; не є надходженням', () => {
    const e = { status: 'paid' as const, funding_source: 'personal' as const, amount: 2500 };
    expect(debtOf({ ...e, compensated: 0 })).toBe(2500);
    expect(debtOf({ ...e, compensated: 1000 })).toBe(1500);
    expect(compStatus({ amount: 2500, compensated: 1000 })).toBe('Частково компенсовано');
    expect(compStatus({ amount: 2500, compensated: 2500 })).toBe('Повністю компенсовано');
    expect(compStatus({ amount: 2500, compensated: 0 })).toBe('Не компенсовано');
    expect(debtOf({ ...e, funding_source: 'received', compensated: 0 })).toBe(0);
    expect(fundingTotals([{ kind: 'income', amount: 1000 }, { kind: 'compensation', amount: 400 }]).net).toBe(1000);
  });

  it('напрями: точний рахунок (захід без статті окремо від статей), без подвійного рахунку', () => {
    const ev = '11111111-1111-4111-8111-111111111111';
    const it1 = '22222222-2222-4222-8222-222222222222';
    const rec = '33333333-3333-4333-8333-333333333333';
    const cat = '44444444-4444-4444-8444-444444444444';
    const sub = '55555555-5555-4555-8555-555555555555';
    const funding = [
      { kind: 'income' as const, amount: 10000, project_id: ev, estimate_item_id: it1 },
      { kind: 'income' as const, amount: 3000, project_id: null },
      { kind: 'transfer' as const, amount: -2000, project_id: ev, estimate_item_id: it1 },
      { kind: 'transfer' as const, amount: 2000, project_id: null, recurring_id: rec },
      { kind: 'income' as const, amount: 500, project_id: null, category_id: cat },
      { kind: 'compensation' as const, amount: 700, project_id: ev, comp_source: 'received' as const },
    ];
    const ex = (id: string, o: object) => ({ id, status: 'paid' as const, funding_source: 'received' as const, amount: 100, project_id: null, estimate_item_id: null, recurring_id: null, category_id: cat, ...o });
    const b = directionBalances(
      funding,
      [ex('e1', { project_id: ev, estimate_item_id: it1, amount: 1000 }), ex('e2', { recurring_id: rec, amount: 600 }), ex('e3', { category_id: sub, amount: 200 }), ex('e4', { category_id: 'x', amount: 50 }), ex('e5', { funding_source: 'personal', amount: 999 })],
      (c) => (c === sub ? cat : null),
    );
    expect(b.get(`item:${it1}`)).toMatchObject({ received: 8000, spent: 1000, balance: 7000 });
    expect(b.get(`event:${ev}`)).toMatchObject({ received: 0, spent: 700, balance: -700 });
    expect(b.get(`recurring:${rec}`)).toMatchObject({ received: 2000, spent: 600, balance: 1400 });
    expect(b.get(`category:${cat}`)).toMatchObject({ received: 500, spent: 200, balance: 300 });
    expect(b.get(GENERAL)).toMatchObject({ received: 3000, spent: 50, balance: 2950 });
    expect(b.get(`item:${it1}`)).toMatchObject({ income: 10000, tout: 2000, tin: 0 });
    expect(dirColumns(`recurring:${rec}`)).toMatchObject({ recurring_id: rec, project_id: null });
    expect(parseDir('bad')).toBeNull();
  });

  it('перерозподіл зі статті кошторису — лише з ✓ і в межах невикористаних отриманих коштів', () => {
    const P = '11111111-1111-4111-8111-1111111111a0', K1 = '11111111-1111-4111-8111-1111111111a1', K2 = '11111111-1111-4111-8111-1111111111a2', L = '11111111-1111-4111-8111-1111111111b0';
    const done = doneItems([
      { id: P, parent_id: null, approval: undefined },
      { id: K1, parent_id: P, approval: 'approved' },
      { id: K2, parent_id: P, approval: 'pending' },
      { id: L, parent_id: null, approval: 'approved' },
    ]);
    expect([...done].sort()).toEqual([K1, L].sort());
    expect(availableFor(`item:${L}`, 3611, done)).toEqual({ available: 3611 });
    expect(availableFor(`item:${K2}`, 500, done).available).toBe(0);
    expect(availableFor(`item:${P}`, 500, done).lock).toBeTruthy();
    expect(availableFor(`item:${L}`, -200, done).available).toBe(0);
    expect(availableFor('general', 1000, done).available).toBe(1000);
  });

  it('доступно для перерозподілу: економія статті з ✓ із коштів, отриманих на захід загалом', () => {
    const E = 'e0000000-0000-4000-8000-000000000001';
    const A = 'a0000000-0000-4000-8000-000000000001', B = 'b0000000-0000-4000-8000-000000000001', C = 'c0000000-0000-4000-8000-000000000001';
    const it = (id: string, planned: number, approval: ItemApproval, sort_order: number) => ({ id, project_id: E, parent_id: null, title: id, quantity: null, unit_price: null, planned, sort_order, approval });
    const items = [it(A, 16389, 'approved', 1), it(B, 3611, 'approved', 2), it(C, 1000, 'pending', 3)];
    const ex = [{ status: 'paid' as const, estimate_item_id: A, amount: 16389 }];
    const funding = [
      { kind: 'income' as const, amount: 20000, project_id: E },
      { kind: 'income' as const, amount: 1000, project_id: E, estimate_item_id: C },
    ];
    const exB = [{ id: 'x', status: 'paid' as const, funding_source: 'received' as const, amount: 16389, project_id: E, estimate_item_id: A, recurring_id: null, category_id: 'k' }];
    let av = eventAvailability(E, items, ex, directionBalances(funding, exB, () => null));
    expect(av.get(`item:${B}`)).toEqual({ available: 3611 });
    expect(av.get(`item:${A}`)?.available).toBe(0);
    expect(av.get(`item:${C}`)?.lock).toBe(NOT_DONE);
    // перерозподілили 2 000 зі статті — доступно 1 611, повторно ті самі кошти не беруться
    const after = [...funding, { kind: 'transfer' as const, amount: -2000, project_id: E, estimate_item_id: B }];
    av = eventAvailability(E, items, ex, directionBalances(after, exB, () => null));
    expect(av.get(`item:${B}`)).toEqual({ available: 1611 });
    expect(av.get(`event:${E}`)).toEqual({ available: 1611 });
    // коштів на захід не надходило — 0 з поясненням
    av = eventAvailability(E, items, ex, directionBalances([], [], () => null));
    expect(av.get(`item:${B}`)?.available).toBe(0);
    expect(av.get(`item:${B}`)?.lock).toMatch(/немає невикористаних/);
  });
});
