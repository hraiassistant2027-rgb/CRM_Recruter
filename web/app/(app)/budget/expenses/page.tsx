import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { kyivToday } from '@/lib/vacancy-report';
import { isOpen, isStatus, uah } from '@/lib/budget';
import { loadHub } from '../load';
import { Metric, Top } from '../kfui';
import { AddExpense, ExpenseHub, Register } from '../kf';

export const metadata: Metadata = { title: 'Реєстр витрат' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export default async function ExpensesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const from = DATE.test(one(sp, 'from')) ? one(sp, 'from') : `${today.slice(0, 4)}-01-01`;
  const to = DATE.test(one(sp, 'to')) && one(sp, 'to') >= from ? one(sp, 'to') : `${today.slice(0, 4)}-12-31`;
  const project = one(sp, 'project');
  const vacancy = one(sp, 'vacancy');
  const { data, options, names } = await loadHub(from, to);
  const expenses = data.expenses.filter((e) => (!project || e.project_id === project) && (!vacancy || e.vacancy_id === vacancy));
  const paid = expenses.filter((e) => e.status === 'paid').reduce((a, e) => a + e.amount, 0);
  const planned = expenses.filter(isOpen).reduce((a, e) => a + e.amount, 0);
  const year = Number(from.slice(0, 4));
  const fullYear = from.endsWith('-01-01') && to === `${year}-12-31`;
  const exportQs = new URLSearchParams({ from, to, ...(project && { project }), ...(vacancy && { vacancy }) });
  const status = one(sp, 'status');

  return (
    <ExpenseHub expenses={expenses} options={options} names={names} canApprove={can(session.permissions, 'budget.approve')} today={today} initial={one(sp, 'open')}>
      <Top
        title="Реєстр витрат"
        sub={
          <>
            Єдиний реєстр · {fullYear ? `${year} рік` : `${from} — ${to}`}
            {(project || vacancy) && <> · {names[project || vacancy] ?? 'відбір'} · <Link className="link" href="/budget/expenses">усі витрати</Link></>}
            {fullYear && (
              <>
                {' · '}
                <Link href={`/budget/expenses?from=${year - 1}-01-01&to=${year - 1}-12-31`} className="link">‹ {year - 1}</Link>{' '}
                <Link href={`/budget/expenses?from=${year + 1}-01-01&to=${year + 1}-12-31`} className="link">{year + 1} ›</Link>
              </>
            )}
          </>
        }
      >
        <a className="kf-btn secondary" href={`/api/budget-export?${exportQs}`}>Excel</a>
        <AddExpense preset={{ project_id: project || undefined, vacancy_id: vacancy || undefined }} />
      </Top>
      {data.error && <p className="err-note">Не вдалося завантажити частину даних. Оновіть сторінку.</p>}
      <div className="grid">
        <Metric label="Факт" value={uah(paid)} />
        <Metric label="Заплановано" value={uah(planned)} />
        <Metric label="Записів" value={expenses.length} />
      </div>
      <div className="card rounded-3xl bg-white shadow-card">
        <Register initialQuery={one(sp, 'q')} initialCategory={one(sp, 'category')} initialStatus={isStatus(status) ? status : ''} />
      </div>
    </ExpenseHub>
  );
}
