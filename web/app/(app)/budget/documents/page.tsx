import type { Metadata } from 'next';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { kyivToday } from '@/lib/vacancy-report';
import { documentCoverage, pct, uah } from '@/lib/budget';
import { loadHub } from '../load';
import { DocPreview, Metric, Top } from '../kfui';
import { DocFilter, ExpenseHub, OpenExpense } from '../kf';

export const metadata: Metadata = { title: 'Чеки та документи' };

type SP = Record<string, string | string[] | undefined>;

export default async function DocumentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const yRaw = Number(Array.isArray(sp.year) ? sp.year[0] : sp.year);
  const year = Number.isInteger(yRaw) && yRaw >= 2020 && yRaw <= 2100 ? yRaw : Number(today.slice(0, 4));
  const { data, options, names } = await loadHub(`${year}-01-01`, `${year}-12-31`);
  const own = data.expenses.filter((e) => !e.fromAds);
  const docs = own.filter((e) => e.file_name);
  const cov = documentCoverage(own);
  const missing = own.filter((e) => e.status === 'paid' && !e.file_name);

  return (
    <ExpenseHub expenses={own} options={options} names={names} canApprove={can(session.permissions, 'budget.approve')} today={today}>
      <Top title="Чеки та документи" sub={`Єдиний архів · чеки, рахунки й акти витрат · ${year} рік`} />
      <div className="grid">
        <Metric label="Документів" value={docs.length} />
        <Metric label="Підтверджено документами" value={uah(cov.withDoc)} note={`${pct(cov.share)} оплачених витрат`} tone="green" />
        <Metric label="Оплачено без документа" value={missing.length} tone={missing.length ? 'amber' : undefined} note={missing.length ? uah(missing.reduce((a, e) => a + e.amount, 0)) : 'Усе підтверджено'} />
      </div>
      <DocFilter total={docs.length}>
        {docs.map((d) => {
          const where = d.project_id ? names[d.project_id] : names[d.category_id];
          return (
            <div key={d.id} className="card" data-doc={[d.title, d.file_name, d.vendor, d.number, where].filter(Boolean).join(' ')} data-date={d.expense_date}>
              <DocPreview id={d.id} mime={d.mime_type} title={d.title} date={d.expense_date} amount={d.amount} kind={d.number ? `Рахунок № ${d.number}` : 'Документ'} />
              <h3 style={{ marginTop: 14 }}>{d.title}</h3>
              <small>{where} · {d.expense_date}</small>
              <p className="row">
                <OpenExpense id={d.id} label="Перегляд" />
                <a className="kf-btn secondary" href={`/api/budget-file/${d.id}`}>Завантажити</a>
              </p>
            </div>
          );
        })}
        {!docs.length && <div className="card">Документів ще немає. Чек чи рахунок додається у картці витрати («Реєстр витрат» → «Відкрити» → «Редагувати»).</div>}
      </DocFilter>
      {missing.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h2>Оплачено без документа</h2>
          {missing.slice(0, 30).map((e) => (
            <div key={e.id} className="spread" style={{ borderBottom: '1px solid var(--kf-line)', padding: '8px 0' }}>
              <span>{e.expense_date} · {e.title} · <b>{uah(e.amount)}</b></span>
              <OpenExpense id={e.id} />
            </div>
          ))}
        </div>
      )}
    </ExpenseHub>
  );
}
