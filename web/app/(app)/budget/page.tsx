import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { byCategory, byMonth, compUsesReceived, eventSummary, fundingTotals, isOpen, MONTHS, MONTHS_SHORT, occurrences, uah, type Funding } from '@/lib/budget';
import { loadDebts, loadDirections, loadEvents, loadHub } from './load';
import { Donut, Metric, MonthChart, Table, Top } from './kfui';
import { AddExpense, BudgetModeToggle, Dlg, ExpenseHub, OpenExpense } from './kf';
import { CompensationForm, DirFundingForm, TransferForm } from './dir';

export const metadata: Metadata = { title: 'Огляд фінансів' };

type SP = Record<string, string | string[] | undefined>;

export default async function BudgetOverviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const yRaw = Number(Array.isArray(sp.year) ? sp.year[0] : sp.year);
  const year = Number.isInteger(yRaw) && yRaw >= 2020 && yRaw <= 2100 ? yRaw : Number(today.slice(0, 4));
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const supabase = await createClient();
  const [{ data, options, names }, events, fundRes, dirs, debts] = await Promise.all([
    loadHub(from, to),
    loadEvents(),
    supabase.from('budget_funding').select('kind, amount, received_on, comp_source').gte('received_on', from).lte('received_on', to).limit(10000),
    loadDirections(),
    loadDebts(),
  ]);
  const compensate = typeof sp.compensate === 'string' && /^[0-9a-f-]{36}$/i.test(sp.compensate) ? sp.compensate : undefined;
  const canApprove = can(session.permissions, 'budget.approve');

  const cats = byCategory(data.categories, data.plans, data.expenses, from, to);
  const fact = cats.reduce((a, r) => a + r.fact, 0);
  const openSum = cats.reduce((a, r) => a + r.open, 0);
  const budget = cats.reduce((a, r) => a + r.plan, 0);
  const recurringLeft = data.recurring.reduce((a, r) => a + occurrences(r, today > from ? today : from, to).length * r.amount, 0);
  const fundRows = ((fundRes.data ?? []) as Pick<Funding, 'kind' | 'amount' | 'comp_source'>[]).map((f) => ({ ...f, amount: Number(f.amount) }));
  const funding = fundingTotals(fundRows);
  // Використано з отриманих коштів: оплачені витрати з джерелом «Отримані кошти» + компенсації співробітникам з отриманих коштів
  const usedReceived =
    data.expenses.filter((e) => e.status === 'paid' && e.funding_source === 'received').reduce((a, e) => a + e.amount, 0) +
    fundRows.filter(compUsesReceived).reduce((a, f) => a + f.amount, 0);
  const owed = debts.reduce((a, d) => a + d.debt, 0);
  const topCats = data.categories.filter((c) => c.is_active && !c.parent_id && c.code !== 'ads').map((c) => ({ id: c.id, name: c.name }));

  const months = byMonth(year, data.plans, data.expenses)
    .map((m, i) => ({ ...m, label: MONTHS[i], short: MONTHS_SHORT[i] }))
    .filter((m) => m.plan || m.fact || m.open || m.month.startsWith(today.slice(0, 7)));
  const chartRows = months.map((m) => ({ ...m, label: months.length > 4 ? m.short : m.label }));

  const parts = cats.filter((r) => r.fact > 0).sort((a, b) => b.fact - a.fact).map((r) => ({ label: r.category.name, value: r.fact, color: r.category.color }));

  const ev = events
    .map((e) => ({ e, s: eventSummary(e, today) }))
    .filter(({ e, s }) => (e.starts_on ?? '').startsWith(String(year)) || s.plan || s.fact);

  const horizon = addDays(today, 45);
  const upcoming = [
    ...data.expenses.filter((e) => isOpen(e) && e.expense_date <= horizon).map((e) => ({ key: e.id, date: e.expense_date, title: e.title, amount: e.amount })),
    ...data.recurring.flatMap((r) => occurrences(r, '2000-01-01', horizon, 3).map((d) => ({ key: `${r.id}-${d}`, date: d, title: r.name, amount: r.amount }))),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 8);
  const pending = data.expenses.filter((e) => e.status === 'pending' || e.status === 'rework');

  return (
    <ExpenseHub expenses={pending} options={options} names={names} canApprove={canApprove} today={today}>
      <Top
        title="Огляд фінансів"
        sub={
          <>
            Фінансовий стан HR-департаменту · {year} рік ·{' '}
            <Link href={`/budget?year=${year - 1}`} className="link">‹ {year - 1}</Link>{' '}
            <Link href={`/budget?year=${year + 1}`} className="link">{year + 1} ›</Link>
          </>
        }
      >
        <BudgetModeToggle />
        <AddExpense />
      </Top>
      {data.error && <p className="err-note">Не вдалося завантажити частину даних. Оновіть сторінку.</p>}
      <div className="grid">
        <Metric label="Фактичні витрати" value={uah(fact)} note="Підтверджені оплати" />
        <Metric label="План витрат" value={uah(fact + openSum + recurringLeft)} note="Факт + майбутні платежі" />
        <Metric label="Отримане фінансування" value={uah(funding.net)} note="Надходження мінус повернення" />
        <Metric label="Залишок отриманих коштів" value={uah(funding.net - usedReceived)} note="Невикористані кошти" tone="green" />
        <Metric label="Борг співробітникам" value={uah(owed)} note={debts.length ? `не компенсовано особистих витрат: ${debts.length}` : 'Усі особисті витрати компенсовано'} tone={owed > 0 ? 'amber' : undefined} />
        <div className="budget-only">
          <Metric label={`Бюджет на ${year}`} value={uah(budget)} note={<Link className="link" href={`/budget/plan?year=${year}`}>План бюджету</Link>} />
        </div>
        <div className="budget-only">
          <Metric label="Залишок бюджету" value={uah(budget - fact)} note={budget ? `${Math.round((fact / budget) * 100)}% використано` : 'План не задано'} tone={budget - fact < 0 ? 'red' : undefined} />
        </div>
      </div>
      <div className="row" style={{ marginBottom: 16 }}>
        <Dlg label="＋ Надходження" title="Надходження">
          <DirFundingForm kind="income" dirs={dirs} today={today} />
        </Dlg>
        <Dlg label="Повернення" title="Повернення">
          <DirFundingForm kind="refund" dirs={dirs} today={today} />
        </Dlg>
        <Dlg label="Перерозподіл" title="Перерозподіл">
          <TransferForm dirs={dirs} categories={topCats} today={today} />
        </Dlg>
        <Dlg label="Компенсація" title="Компенсація співробітнику" initialOpen={!!compensate}>
          <CompensationForm dirs={dirs} debts={debts} people={options.people ?? []} today={today} presetExpense={compensate} />
        </Dlg>
        <Link className="kf-btn secondary" href="/budget/reports">Звіт</Link>
      </div>
      <div className="two">
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>План / факт за місяцями</h2>
          <MonthChart rows={chartRows} />
        </div>
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>Структура фактичних витрат</h2>
          <Donut parts={parts} total={fact} />
        </div>
      </div>
      <div className="two">
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>Фінансування за напрямами</h2>
          <Table head={['Напрям', 'План', 'Факт', 'Залишок плану']} empty="Заходів з кошторисом цього року немає">
            {ev.map(({ e, s }) => (
              <tr key={e.id}>
                <td><Link href={`/budget/events/${e.id}`}>{e.title}</Link></td>
                <td className="num">{uah(s.plan)}</td>
                <td className="num">{uah(s.fact)}</td>
                <td className={`num ${s.plan - s.fact < 0 ? 'red' : ''}`}>{uah(s.plan - s.fact)}</td>
              </tr>
            ))}
          </Table>
        </div>
        <div className="card rounded-3xl bg-white shadow-card">
          <div className="spread">
            <h2>Найближчі платежі</h2>
            <Link className="kf-btn secondary" href="/budget/calendar">Календар</Link>
          </div>
          <Table head={['Дата', 'Платіж', 'Сума']} empty="Найближчим часом платежів немає">
            {upcoming.map((u) => (
              <tr key={u.key}>
                <td className={`num ${u.date < today ? 'red' : ''}`}>{u.date.slice(5)}</td>
                <td>{u.title}</td>
                <td className="num">{uah(u.amount)}</td>
              </tr>
            ))}
          </Table>
        </div>
      </div>
      <div className="card rounded-3xl bg-white shadow-card">
        <h2>Очікують погодження</h2>
        <Table head={['Витрата', 'Сума', '']} empty="Немає витрат, що чекають рішення">
          {pending.map((e) => (
            <tr key={e.id}>
              <td>{e.title}{e.status === 'rework' && <small className="amber"> · на доопрацюванні</small>}</td>
              <td className="num">{uah(e.amount)}</td>
              <td><OpenExpense id={e.id} label="Переглянути" /></td>
            </tr>
          ))}
        </Table>
      </div>
    </ExpenseHub>
  );
}
