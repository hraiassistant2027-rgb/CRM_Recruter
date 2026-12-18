import { describe, expect, it } from 'vitest';
import {
  addMonths,
  adExpenses,
  byCategory,
  byMonth,
  documentCoverage,
  estimateRows,
  fundingByItem,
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

  it('перерозподіл не змінює загальну суму, компенсація додає', () => {
    expect(fundingTotals([
      { kind: 'income', amount: 1000 },
      { kind: 'transfer', amount: -300 },
      { kind: 'transfer', amount: 300 },
      { kind: 'compensation', amount: 200 },
    ]).net).toBe(1200);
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
    expect(res.rows.map((r) => [r.title, r.received, r.spent, r.left])).toEqual([
      ['Поліграфія', 15655, 13850, 1805],
      ['Брендування', 3611, 0, 3611],
    ]);
    expect(res.left).toBe(5416);
  });

  it('гроші у форматі макета', () => {
    expect(uah(152107).replace(/\s/g, ' ')).toBe('152 107 ₴');
  });
});
