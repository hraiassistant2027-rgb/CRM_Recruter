import type { Metadata } from 'next';
import Link from 'next/link';
import { FileDown, Paperclip } from 'lucide-react';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { translateError } from '@/lib/errors';
import { Alert, Button, Card, Input, PageHeader, Select } from '@/components/ui';
import { money } from '@/lib/ad-costs';
import { kyivToday } from '@/lib/vacancy-report';
import { BUDGET_STATUSES, isOpen, isStatus, shortDate, STATUS_LABELS } from '@/lib/budget';
import { loadBudget, loadExpenseOptions } from '../load';
import { AddPanel, ExpandRow, ExpenseForm, ExpensePanel, type ExpenseOptions } from '../client';
import { BudgetNav, Dot, StatusBadge, Tile, td, th } from '../ui';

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
  const q = one(sp, 'q').trim().toLowerCase().slice(0, 100);
  const category = one(sp, 'category');
  const status = isStatus(one(sp, 'status')) ? one(sp, 'status') : one(sp, 'status') === 'open' ? 'open' : '';
  const project = one(sp, 'project');
  const vacancy = one(sp, 'vacancy');
  const doc = ['yes', 'no'].includes(one(sp, 'doc')) ? one(sp, 'doc') : '';
  const canApprove = can(session.permissions, 'budget.approve');

  const [data, opts] = await Promise.all([loadBudget(from, to), loadExpenseOptions()]);
  const catById = new Map(data.categories.map((c) => [c.id, c]));
  const vacName = new Map(opts.vacancies.map((v) => [v.id, v.name]));
  const projName = new Map(opts.projects.map((v) => [v.id, v.name]));
  const options: ExpenseOptions = {
    categories: data.categories.filter((c) => c.is_active && c.code !== 'ads').map((c) => ({ id: c.id, name: c.name })),
    entities: data.entities.filter((e) => e.is_active),
    vacancies: opts.vacancies,
    projects: opts.projects,
    estimate: opts.estimate,
  };

  const rows = data.expenses.filter(
    (e) =>
      (!category || e.category_id === category) &&
      (!status || (status === 'open' ? isOpen(e) : e.status === status)) &&
      (!project || e.project_id === project) &&
      (!vacancy || e.vacancy_id === vacancy) &&
      (!doc || (doc === 'yes' ? !!e.file_name : !e.file_name && !e.fromAds)) &&
      (!q || [e.title, e.vendor, e.number, e.comment].some((x) => x?.toLowerCase().includes(q))),
  );
  const sum = (f: (e: (typeof rows)[number]) => boolean) => rows.filter(f).reduce((a, e) => a + e.amount, 0);
  const exportQs = new URLSearchParams({ from, to, ...(category && { category }), ...(status && { status }), ...(project && { project }), ...(vacancy && { vacancy }), ...(q && { q }) });

  return (
    <>
      <PageHeader
        title="Реєстр витрат"
        description="Усі витрати бюджету на підбір: заплановані, на погодженні, оплачені. Рахунки за рекламу вакансій підтягуються з «Витрат на пошук»."
        actions={
          <a href={`/api/budget-export?${exportQs.toString()}`} className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold hover:bg-panel">
            <FileDown className="h-4 w-4" aria-hidden /> Excel
          </a>
        }
      />
      <BudgetNav active="/budget/expenses" />
      {data.error && <Alert>{translateError(data.error)}</Alert>}

      <div className="space-y-5">
        <AddPanel label="Додати витрату">
          <ExpenseForm options={options} today={today} canApprove={canApprove} preset={{ project_id: project || undefined, vacancy_id: vacancy || undefined }} />
        </AddPanel>

        <form action="/budget/expenses" className="space-y-2 rounded-2xl bg-white p-3 shadow-card text-sm">
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
            <Input name="q" defaultValue={one(sp, 'q')} placeholder="Пошук: назва, постачальник, № рахунку" aria-label="Пошук" />
            <Select name="category" defaultValue={category} aria-label="Стаття">
              <option value="">Усі статті</option>
              {data.categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Select name="status" defaultValue={status} aria-label="Статус">
              <option value="">Усі статуси</option>
              <option value="open">Ще не оплачені</option>
              {BUDGET_STATUSES.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s]}</option>
              ))}
            </Select>
            <Select name="project" defaultValue={project} aria-label="Захід">
              <option value="">Усі заходи</option>
              {opts.projects.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
            <Select name="doc" defaultValue={doc} aria-label="Документ">
              <option value="">З документом і без</option>
              <option value="yes">Є чек / рахунок</option>
              <option value="no">Без документа</option>
            </Select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-ink-soft">з <Input type="date" name="from" defaultValue={from} className="w-44" /></label>
            <label className="flex items-center gap-1.5 text-ink-soft">по <Input type="date" name="to" defaultValue={to} className="w-44" /></label>
            {vacancy && <input type="hidden" name="vacancy" value={vacancy} />}
            <Button type="submit" variant="secondary">Показати</Button>
            <Link href="/budget/expenses" className="px-2 py-2 text-ink-soft underline">Скинути</Link>
          </div>
        </form>

        {vacancy && (
          <p className="text-sm">
            Лише витрати на вакансію <b>{vacName.get(vacancy) ?? '—'}</b>.{' '}
            <Link href={`/budget/expenses?from=${from}&to=${to}`} className="text-accent-strong underline">Показати всі</Link>
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Знайдено витрат" value={String(rows.length)} note={`${shortDate(from)} – ${shortDate(to)}`} />
          <Tile label="Оплачено" value={money(sum((e) => e.status === 'paid'))} />
          <Tile label="Ще до оплати" value={money(sum(isOpen))} tone={sum(isOpen) ? 'text-warn' : ''} />
          <Tile label="Відхилено" value={money(sum((e) => e.status === 'rejected'))} />
        </div>

        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-panel text-left text-xs text-ink-soft">
              <tr>
                <th className={th}>Дата</th>
                <th className={th}>Витрата</th>
                <th className={th}>Стаття</th>
                <th className={`${th} text-right`}>Сума</th>
                <th className={th}>Статус</th>
                <th className={th}><span className="sr-only">Документ</span></th>
                <th className={th}><span className="sr-only">Дії</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const cat = catById.get(e.category_id);
                const overdue = isOpen(e) && e.expense_date < today;
                const cells = (
                  <>
                    <td className={`${td} whitespace-nowrap ${overdue ? 'font-semibold text-danger' : 'text-ink-soft'}`} title={overdue ? 'Термін оплати минув' : undefined}>{shortDate(e.expense_date)}</td>
                    <td className="px-3 py-2.5">
                      <span className="font-semibold">{e.title}</span>
                      <span className="block text-xs text-ink-soft">
                        {[
                          e.vendor && !e.fromAds ? e.vendor : null,
                          e.number ? `№ ${e.number}` : null,
                          e.vacancy_id ? `вакансія: ${vacName.get(e.vacancy_id) ?? '—'}` : null,
                          e.project_id ? `захід: ${projName.get(e.project_id) ?? '—'}` : null,
                          e.recurring_id ? 'регулярний платіж' : null,
                        ].filter(Boolean).join(' · ')}
                      </span>
                      {e.approval_note && <span className="block text-xs italic text-ink-soft">Керівник: {e.approval_note}</span>}
                    </td>
                    <td className="px-3 py-2.5"><span className="inline-flex items-center gap-1.5"><Dot color={cat?.color ?? '#999'} /> {cat?.name ?? '—'}</span></td>
                    <td className={`${td} text-right font-semibold`}>{money(e.amount)}</td>
                    <td className="px-3 py-2.5"><StatusBadge status={e.status} /></td>
                    <td className="px-3 py-2.5">
                      {e.file_name && (
                        <a href={`/api/budget-file/${e.id}`} title={e.file_name} aria-label={`Документ: ${e.file_name}`} className="text-accent-strong">
                          <Paperclip className="h-4 w-4" />
                        </a>
                      )}
                    </td>
                  </>
                );
                if (e.fromAds) {
                  return (
                    <tr key={e.id} className="border-t border-line">
                      {cells}
                      <td className="px-3 py-2.5 text-right"><Link href="/ad-costs?tab=invoices" className="whitespace-nowrap text-xs text-accent-strong underline">у «Витратах на пошук»</Link></td>
                    </tr>
                  );
                }
                return <ExpandRow key={e.id} cols={7} cells={cells} panel={<ExpensePanel expense={e} options={options} today={today} canApprove={canApprove} />} />;
              })}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-3 py-6 text-center text-ink-soft">Витрат за цими умовами немає</td>
                </tr>
              )}
            </tbody>
          </table>
        </Card>
      </div>
    </>
  );
}
