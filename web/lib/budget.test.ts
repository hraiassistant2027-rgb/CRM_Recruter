import { describe, expect, it } from 'vitest';
import {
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
    expect(res.rows.map((r) => [r.title, r.received, r.spent, r.left, r.short])).toEqual([
      ['Поліграфія', 15655, 3130, 12525, 0],
      ['Поліграфія → Комікси', 0, 10720, 0, -10720],
      ['Брендування', 3611, 0, 3611, 0],
    ]);
    // «Разом» не гасить нестачу одного напряму залишком іншого
    expect(res.left).toBe(16136);
    expect(res.short).toBe(-10720);
  });

  it('транші статті: початковий і додаткові, особисті кошти — лише після компенсації', () => {
    const items = [{ id: 'a', parent_id: null, title: 'Друк', sort_order: 1 }];
    const res = fundingByItem(
      items,
      [
        { id: 'f2', kind: 'income', amount: 2000, estimate_item_id: 'a', received_on: '2026-03-10' },
        { id: 'f1', kind: 'income', amount: 5000, estimate_item_id: 'a', received_on: '2026-03-01' },
        { id: 'f3', kind: 'refund', amount: 500, estimate_item_id: 'a', received_on: '2026-03-20' },
      ],
      [
        { status: 'paid', estimate_item_id: 'a', amount: 4000, funding_source: 'personal', compensated_at: null },
        { status: 'paid', estimate_item_id: 'a', amount: 3000, funding_source: 'personal', compensated_at: '2026-03-21' },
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
});
