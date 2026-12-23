import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { kyivToday } from '@/lib/vacancy-report';
import { addMonths, isOpen, MONTHS, occurrences, uah } from '@/lib/budget';
import { loadHub } from '../load';
import { Metric, StatusTag, Table, Tag, Top } from '../kfui';
import { DayCell, ExpenseHub, OpenExpense, type DayItem } from '../kf';

export const metadata: Metadata = { title: 'Календар оплат' };

type SP = Record<string, string | string[] | undefined>;

export default async function BudgetCalendarPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const mRaw = Array.isArray(sp.m) ? sp.m[0] : sp.m;
  const month = mRaw && /^\d{4}-(0[1-9]|1[0-2])$/.test(mRaw) ? mRaw : today.slice(0, 7);
  const view = (Array.isArray(sp.view) ? sp.view[0] : sp.view) === 'list' ? 'list' : 'calendar';
  const first = `${month}-01`;
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const to = `${month}-${String(lastDay).padStart(2, '0')}`;
  const { data, options, names } = await loadHub(first, to);

  type Row = DayItem & { date: string };
  const items: Row[] = [
    ...data.expenses
      .filter((e) => e.status !== 'rejected')
      .map((e) => ({ key: e.id, date: e.expense_date, title: e.title, amount: e.amount, status: e.status, expenseId: e.id, late: isOpen(e) && e.expense_date < today })),
    // Майбутні оплати регулярних платежів (ще не записані в реєстр)
    ...data.recurring.flatMap((r) =>
      occurrences(r, first, to).map((d) => ({ key: `${r.id}-${d}`, date: d, title: r.name, amount: r.amount, status: 'recurring' as const, late: d < today })),
    ),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'uk'));

  const sum = (f: (i: Row) => boolean) => items.filter(f).reduce((a, i) => a + i.amount, 0);
  const unpaid = (i: Row) => i.status !== 'paid';
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const prev = addMonths(first, -1).slice(0, 7);
  const next = addMonths(first, 1).slice(0, 7);
  const q = (m: string, v = view) => `/budget/calendar?m=${m}${v === 'list' ? '&view=list' : ''}`;
  const title = `${MONTHS[Number(month.slice(5, 7)) - 1].toLowerCase()} ${month.slice(0, 4)} р.`;

  return (
    <ExpenseHub expenses={data.expenses} options={options} names={names} canApprove={can(session.permissions, 'budget.approve')} today={today}>
      <Top title="Календар оплат" sub="Контроль фінансових зобов’язань">
        <Link className={`kf-btn ${view === 'calendar' ? 'primary bg-accent text-on-accent' : 'secondary'}`} href={q(month, 'calendar')}>Календар</Link>
        <Link className={`kf-btn ${view === 'list' ? 'primary bg-accent text-on-accent' : 'secondary'}`} href={q(month, 'list')}>Список</Link>
      </Top>
      <div className="grid">
        <Metric label="Заплановано" value={uah(sum(() => true))} />
        <Metric label="Оплачено" value={uah(sum((i) => i.status === 'paid'))} tone="green" />
        <Metric label="Залишилося" value={uah(sum(unpaid))} />
        <Metric label="Прострочено" value={uah(sum((i) => unpaid(i) && !!i.late))} tone={items.some((i) => unpaid(i) && i.late) ? 'red' : undefined} />
      </div>
      <div className="card rounded-3xl bg-white shadow-card">
        <div className="spread" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>{title}</h2>
          <div className="row">
            <Link className="kf-btn secondary" href={q(prev)} aria-label="Попередній місяць">‹</Link>
            <Link className="kf-btn secondary" href={q(today.slice(0, 7))}>Сьогодні</Link>
            <Link className="kf-btn secondary" href={q(next)} aria-label="Наступний місяць">›</Link>
          </div>
        </div>
        {view === 'list' ? (
          <Table head={['Дата', 'Платіж', 'Сума', 'Статус', '']} empty="Цього місяця платежів немає">
            {items.map((i) => (
              <tr key={i.key}>
                <td className={`num ${unpaid(i) && i.late ? 'red' : ''}`}>{i.date}</td>
                <td>{i.title}</td>
                <td className="num">{uah(i.amount)}</td>
                <td>{i.status === 'recurring' ? <Tag>Регулярний платіж</Tag> : <StatusTag status={i.status} />}</td>
                <td>{i.expenseId ? <OpenExpense id={i.expenseId} /> : <Link className="kf-btn secondary" href="/budget/recurring">Відкрити</Link>}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <div className="calendar">
            {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map((d) => (
              <small key={d} style={{ textAlign: 'center' }}>{d}</small>
            ))}
            {Array.from({ length: offset }, (_, i) => (
              <div key={`e${i}`} />
            ))}
            {Array.from({ length: lastDay }, (_, i) => {
              const d = `${month}-${String(i + 1).padStart(2, '0')}`;
              return <DayCell key={d} date={d} day={i + 1} items={items.filter((x) => x.date === d)} today={d === today} />;
            })}
          </div>
        )}
      </div>
    </ExpenseHub>
  );
}
