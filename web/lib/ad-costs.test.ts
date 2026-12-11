import { describe, expect, it } from 'vitest';
import { invoiceStats, money, sourceComparison, statsMap, vacancyCosts, type AdInvoice, type AdPublication, type AdVacancy } from './ad-costs';

const TODAY = '2026-12-11';
const pack: AdInvoice = {
  id: 'kb', source_id: 'robota', amount: 100000, paid_on: '2026-08-01', kind: 'package', publications: 60,
  valid_until: '2027-07-31', period_from: null, period_to: null,
};
const olx: AdInvoice = {
  id: 'olx', source_id: 'olx', amount: 5000, paid_on: '2026-11-01', kind: 'subscription', publications: null,
  valid_until: null, period_from: '2026-11-01', period_to: '2026-11-30',
};
const vac = (id: string, title: string): AdVacancy => ({ id, title, category: 'office', status: 'open', recruiter_id: null, opened_at: '2026-08-01', closed_at: null });
const pub = (id: string, invoice_id: string, vacancy_id: string, published_on: string, quantity = 1): AdPublication => ({ id, invoice_id, vacancy_id, published_on, quantity });

describe('витрати на пошук', () => {
  it('приклад: рахунок 100 000 за 60 публікацій, бухгалтер — 4 публікації за 4 місяці', () => {
    const pubs = [
      pub('1', 'kb', 'acc', '2026-08-03'),
      pub('2', 'kb', 'acc', '2026-09-03'),
      pub('3', 'kb', 'acc', '2026-10-03'),
      pub('4', 'kb', 'acc', '2026-11-03'),
    ];
    const stats = statsMap([pack], pubs, TODAY);
    expect(money(stats.get('kb')!.unitPrice)).toBe('1 667 грн');
    expect(stats.get('kb')!.remaining).toBe(56);
    const [row] = vacancyCosts([vac('acc', 'Бухгалтер')], pubs, [{ vacancy_id: 'acc', source_id: 'robota', hired_at: '2026-11-20' }], stats);
    expect(money(row.cost)).toBe('6 667 грн');
    expect(money(row.costPerHire)).toBe('6 667 грн');
  });

  it('два найми ділять собівартість навпіл', () => {
    const pubs = [pub('1', 'kb', 'w', '2026-09-01', 6)];
    const stats = statsMap([pack], pubs, TODAY);
    const [row] = vacancyCosts([vac('w', 'Муляр')], pubs, [
      { vacancy_id: 'w', source_id: null, hired_at: '2026-09-10' },
      { vacancy_id: 'w', source_id: null, hired_at: '2026-09-12' },
    ], stats);
    expect(Math.round(row.cost)).toBe(10000);
    expect(Math.round(row.costPerHire!)).toBe(5000);
  });

  it('підписка ділиться між вакансіями за кількістю публікацій', () => {
    const pubs = [pub('1', 'olx', 'a', '2026-11-02', 3), pub('2', 'olx', 'b', '2026-11-05')];
    const stats = statsMap([olx], pubs, TODAY);
    const rows = vacancyCosts([vac('a', 'A'), vac('b', 'B')], pubs, [], stats);
    expect(rows.map((r) => Math.round(r.cost))).toEqual([3750, 1250]);
    expect(rows[0].costPerHire).toBeNull();
  });

  it('невикористані публікації після закінчення пакета згоряють', () => {
    const old = { ...pack, valid_until: '2026-11-30' };
    const st = invoiceStats(old, [pub('1', 'kb', 'acc', '2026-08-03', 40)], TODAY);
    expect(st.expired).toBe(true);
    expect(st.burned).toBe(20);
    expect(Math.round(st.burnedAmount)).toBe(33333);
    expect(Math.round(st.realUnitPrice!)).toBe(2500);
    expect(st.status).toBe('expired');
  });

  it('порівняння джерел: витрати і найми за період', () => {
    const pubs = [pub('1', 'kb', 'acc', '2026-11-03', 4), pub('2', 'olx', 'acc', '2026-11-04', 1)];
    const stats = statsMap([pack, olx], pubs, TODAY);
    const rows = sourceComparison([pack, olx], pubs, [{ vacancy_id: 'acc', source_id: 'robota', hired_at: '2026-11-20' }], stats, '2026-11-01', '2026-11-30');
    const robota = rows.find((r) => r.source_id === 'robota')!;
    const o = rows.find((r) => r.source_id === 'olx')!;
    expect(robota.paid).toBe(0); // рахунок оплачено в серпні — поза періодом
    expect(Math.round(robota.cost)).toBe(6667);
    expect(robota.hires).toBe(1);
    expect(o.paid).toBe(5000);
    expect(o.cost).toBe(5000);
    expect(o.costPerHire).toBeNull();
  });
});
