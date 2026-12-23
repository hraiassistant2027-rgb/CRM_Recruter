import Link from '@/components/link';
import { Paperclip, PiggyBank } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { money } from '@/lib/ad-costs';
import { estimateRows, fundingTotals, shortDate, type BudgetExpense, type EstimateItem, type Funding } from '@/lib/budget';
import { EXPENSE_COLUMNS } from '@/app/(app)/budget/load';
import { DeleteFunding, EstimateItemActions, EstimateItemForm, FundingForm } from '@/app/(app)/budget/client';
import { StatusBadge } from '@/app/(app)/budget/ui';

const th = 'px-3 py-2 font-medium';
const td = 'px-3 py-2 tabular-nums';

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-surface/70 p-3">
      <p className="text-xs text-ink-soft">{label}</p>
      <p className={`text-xl font-bold tabular-nums ${tone ?? ''}`}>{value}</p>
    </div>
  );
}

// Бюджет заходу в картці проєкту участі: кошторис (статті й підстатті), оплачені витрати, транші і повернення
export async function ProjectBudget({ projectId, today }: { projectId: string; today: string }) {
  const supabase = await createClient();
  const [{ data: itemData }, { data: fundData }, { data: expData }] = await Promise.all([
    supabase.from('budget_estimate_items').select('id, project_id, parent_id, title, quantity, unit_price, planned, sort_order').eq('project_id', projectId),
    supabase.from('budget_funding').select('id, project_id, kind, amount, received_on, source, comment').eq('project_id', projectId).order('received_on'),
    supabase.from('budget_expenses').select(EXPENSE_COLUMNS).eq('project_id', projectId).order('expense_date'),
  ]);
  const items = ((itemData ?? []) as EstimateItem[]).map((i) => ({
    ...i,
    planned: Number(i.planned),
    quantity: i.quantity == null ? null : Number(i.quantity),
    unit_price: i.unit_price == null ? null : Number(i.unit_price),
  }));
  const funding = ((fundData ?? []) as Funding[]).map((f) => ({ ...f, amount: Number(f.amount) }));
  const expenses = ((expData ?? []) as BudgetExpense[]).map((e) => ({ ...e, amount: Number(e.amount) }));
  const est = estimateRows(items, expenses);
  const f = fundingTotals(funding);
  const open = expenses.filter((e) => e.status !== 'paid' && e.status !== 'rejected').reduce((a, e) => a + e.amount, 0);
  const withDoc = expenses.filter((e) => e.status === 'paid' && e.file_name).reduce((a, e) => a + e.amount, 0);
  const parents = items.filter((i) => !i.parent_id).map((i) => ({ id: i.id, name: i.title }));
  const itemName = new Map(items.map((i) => [i.id, i.title]));

  return (
    <section id="budget" className="scroll-mt-20 space-y-4 rounded-3xl bg-white p-5 shadow-card md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-lg font-bold"><PiggyBank className="h-5 w-5 text-accent-strong" aria-hidden /> Бюджет заходу</h2>
        <span className="flex flex-wrap gap-3 print:hidden">
          <Link href={`/budget/events/${projectId}`} className="text-sm font-semibold text-accent-strong underline">
            Фінансовий кабінет заходу
          </Link>
          <Link href={`/budget/expenses?project=${projectId}&from=2000-01-01&to=2100-12-31`} className="text-sm font-semibold text-accent-strong underline">
            Витрати заходу
          </Link>
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Кошторис" value={money(est.plan)} />
        <Stat label="Оплачено" value={money(est.fact)} />
        <Stat label="Відхилення" value={est.plan ? money(est.fact - est.plan) : '—'} tone={est.plan && est.fact > est.plan ? 'text-danger' : ''} />
        <Stat label="Отримано коштів" value={money(f.net)} />
        <Stat label="Підтверджено документами" value={money(withDoc)} />
      </div>
      {open > 0 && <p className="text-sm text-ink-soft">Ще не оплачено за заходом: <b className="text-ink">{money(open)}</b></p>}

      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-panel text-left text-xs text-ink-soft">
            <tr>
              <th className={th}>Стаття кошторису</th>
              <th className={`${th} text-right`}>Кількість × ціна</th>
              <th className={`${th} text-right`}>План</th>
              <th className={`${th} text-right`}>Оплачено</th>
              <th className={th}><span className="sr-only">Дії</span></th>
            </tr>
          </thead>
          <tbody>
            {est.rows.map((r, i) => (
              <tr key={r.item.id} className={`border-t border-line ${r.level === 0 ? 'font-semibold' : ''}`}>
                <td className={`px-3 py-2 ${r.level ? 'pl-8 text-ink-soft' : ''}`}>
                  {r.level === 0 ? `${est.rows.slice(0, i + 1).filter((x) => x.level === 0).length}. ` : '— '}
                  {r.item.title}
                </td>
                <td className={`${td} text-right text-xs text-ink-soft`}>{r.item.quantity != null && r.item.unit_price != null ? `${r.item.quantity} × ${money(r.item.unit_price)}` : ''}</td>
                <td className={`${td} text-right`}>{money(r.plan)}</td>
                <td className={`${td} text-right ${r.plan && r.fact > r.plan ? 'text-danger' : ''}`}>{r.fact ? money(r.fact) : '—'}</td>
                <td className="px-3 py-2 text-right"><EstimateItemActions projectId={projectId} parents={parents} item={r.item} /></td>
              </tr>
            ))}
            {est.unassigned > 0 && (
              <tr className="border-t border-line text-ink-soft">
                <td className="px-3 py-2" colSpan={3}>Оплачено без статті кошторису</td>
                <td className={`${td} text-right`}>{money(est.unassigned)}</td>
                <td />
              </tr>
            )}
            {est.rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-4 text-ink-soft">Кошторису ще немає. Додайте статті: призи, поліграфія, локація, брендування…</td>
              </tr>
            )}
          </tbody>
          {est.rows.length > 0 && (
            <tfoot className="border-t-2 border-line font-bold">
              <tr>
                <td className="px-3 py-2">Разом</td>
                <td />
                <td className={`${td} text-right`}>{money(est.plan)}</td>
                <td className={`${td} text-right`}>{money(est.fact)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <details className="rounded-2xl bg-panel p-4 print:hidden">
        <summary className="cursor-pointer text-sm font-semibold">+ Стаття кошторису</summary>
        <div className="mt-3"><EstimateItemForm projectId={projectId} parents={parents} /></div>
      </details>

      {expenses.length > 0 && (
        <div>
          <h3 className="mb-2 text-base font-semibold">Витрати за заходом</h3>
          <ul className="divide-y divide-line text-sm">
            {expenses.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-24 tabular-nums text-ink-soft">{shortDate(e.expense_date)}</span>
                <span className="min-w-0 flex-1">
                  {e.title}
                  {e.estimate_item_id && <span className="text-xs text-ink-soft"> · {itemName.get(e.estimate_item_id)}</span>}
                </span>
                {e.file_name && (
                  <a href={`/api/budget-file/${e.id}`} title={e.file_name} aria-label={`Документ: ${e.file_name}`} className="text-accent-strong"><Paperclip className="h-4 w-4" /></a>
                )}
                <StatusBadge status={e.status} />
                <b className="w-28 text-right tabular-nums">{money(e.amount)}</b>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="mb-2 text-base font-semibold">Отримані кошти і повернення</h3>
        {funding.length > 0 ? (
          <ul className="mb-3 divide-y divide-line text-sm">
            {funding.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-3 py-2">
                <span className="w-24 tabular-nums text-ink-soft">{shortDate(x.received_on)}</span>
                <span className="min-w-0 flex-1">{x.kind === 'income' ? 'Надходження' : 'Повернення'}{x.source ? ` · ${x.source}` : ''}{x.comment ? <span className="text-xs text-ink-soft"> · {x.comment}</span> : null}</span>
                <b className={`tabular-nums ${x.kind === 'refund' ? 'text-danger' : 'text-ok'}`}>{x.kind === 'refund' ? '−' : '+'}{money(x.amount)}</b>
                <DeleteFunding id={x.id} projectId={projectId} />
              </li>
            ))}
            <li className="flex items-center gap-3 py-2 font-semibold">
              <span className="flex-1">Отримано всього (мінус повернення)</span>
              <span className="tabular-nums">{money(f.net)}</span>
            </li>
          </ul>
        ) : (
          <p className="mb-3 text-sm text-ink-soft">Якщо на захід виділили окремі кошти (від партнера, фінвідділу), запишіть їх тут — побачите, скільки використано і скільки треба повернути.</p>
        )}
        <details className="rounded-2xl bg-panel p-4 print:hidden">
          <summary className="cursor-pointer text-sm font-semibold">+ Надходження або повернення</summary>
          <div className="mt-3"><FundingForm projectId={projectId} today={today} /></div>
        </details>
      </div>
    </section>
  );
}
