import type { Metadata } from 'next';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { kyivToday } from '@/lib/vacancy-report';
import { DOC_TYPE_LABELS, documentCoverage, fileExt, pct, shortDate, uah } from '@/lib/budget';
import { loadDocuments, loadHub } from '../load';
import { DocPreview, Metric, Top } from '../kfui';
import { DocFilter, Dlg, ExpenseHub, OpenExpense } from '../kf';
import { DocActions, DocumentForm } from '../kfx';

export const metadata: Metadata = { title: 'Чеки та документи' };

type SP = Record<string, string | string[] | undefined>;

// Єдиний архів документів бюджету: ті самі записи, що й у вкладці «Документи» заходу
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const yRaw = Number(Array.isArray(sp.year) ? sp.year[0] : sp.year);
  const year = Number.isInteger(yRaw) && yRaw >= 2020 && yRaw <= 2100 ? yRaw : Number(today.slice(0, 4));
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const [{ data, options, names }, docs] = await Promise.all([loadHub(from, to), loadDocuments({ from, to })]);
  const own = data.expenses.filter((e) => !e.fromAds);
  const cov = documentCoverage(own);
  const missing = own.filter((e) => e.status === 'paid' && !e.doc_count && !e.file_name);
  const items = options.estimate.map((i) => ({ id: i.id, name: i.name, project_id: i.project_id }));
  const expOpts = own.map((e) => ({ id: e.id, name: `${shortDate(e.expense_date)} · ${e.title} · ${uah(e.amount)}`, item: e.estimate_item_id, project: e.project_id }));
  const itemName = (x: string | null) => (x ? items.find((i) => i.id === x)?.name ?? '' : '');

  return (
    <ExpenseHub expenses={own} options={options} names={names} canApprove={can(session.permissions, 'budget.approve')} today={today}>
      <Top title="Чеки та документи" sub={`Єдиний архів · чеки, рахунки, договори й акти · ${year} рік`}>
        <Dlg label="+ Документ" title="Додавання документа" cls="primary">
          <DocumentForm projects={options.projects} items={items} expenses={expOpts} today={today} />
        </Dlg>
      </Top>
      <div className="grid">
        <Metric label="Документів" value={docs.length} />
        <Metric label="Підтверджено документами" value={uah(cov.withDoc)} note={`${pct(cov.share)} оплачених витрат`} tone="green" />
        <Metric label="Оплачено без документа" value={missing.length} tone={missing.length ? 'amber' : undefined} note={missing.length ? uah(missing.reduce((a, e) => a + e.amount, 0)) : 'Усе підтверджено'} />
      </div>
      <DocFilter total={docs.length}>
        {docs.map((d) => {
          const where = d.project_id ? names[d.project_id] : 'Загальні витрати';
          const exp = d.expense_id ? own.find((e) => e.id === d.expense_id) : undefined;
          const date = d.doc_date ?? d.created_at.slice(0, 10);
          return (
            <div key={d.id} className="card rounded-3xl bg-white shadow-card" data-doc={[d.title, d.file_name, DOC_TYPE_LABELS[d.doc_type], where, exp?.title, exp?.vendor, exp?.number].filter(Boolean).join(' ')} data-date={date}>
              <DocPreview id={d.id} mime={d.mime_type} title={d.title} date={shortDate(date)} kind={DOC_TYPE_LABELS[d.doc_type]} amount={exp?.amount} src={`/api/budget-doc/${d.id}?inline=1`} />
              <h3 style={{ marginTop: 14 }}>{d.title}</h3>
              <div className="doc-meta">
                {DOC_TYPE_LABELS[d.doc_type]} · {fileExt(d.file_name)} · {shortDate(date)}
                <br />{where}{d.project_id ? ` · ${itemName(d.estimate_item_id) || 'Івент загалом'}` : ''}
                {exp && <><br />Витрата: {exp.title} · {uah(exp.amount)}</>}
              </div>
              <DocActions doc={d} projects={options.projects} items={items} expenses={expOpts} today={today} extra={d.expense_id ? <OpenExpense id={d.expense_id} label="До витрати" small /> : null} />
            </div>
          );
        })}
        {!docs.length && <div className="card rounded-3xl bg-white shadow-card">Документів ще немає. Додайте кнопкою «+ Документ», у вкладці «Документи» заходу або в картці витрати.</div>}
      </DocFilter>
      {missing.length > 0 && (
        <div className="card rounded-3xl bg-white shadow-card" style={{ marginTop: 16 }}>
          <h2>Оплачено без документа</h2>
          {missing.slice(0, 30).map((e) => (
            <div key={e.id} className="spread" style={{ borderBottom: '1px solid var(--color-line)', padding: '8px 0' }}>
              <span>{shortDate(e.expense_date)} · {e.title} · <b>{uah(e.amount)}</b></span>
              <OpenExpense id={e.id} />
            </div>
          ))}
        </div>
      )}
    </ExpenseHub>
  );
}
