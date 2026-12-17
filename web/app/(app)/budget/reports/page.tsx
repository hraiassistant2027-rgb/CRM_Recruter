import type { Metadata } from 'next';
import Link from 'next/link';
import { FileDown } from 'lucide-react';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { Alert, Button, Card, Input, PageHeader } from '@/components/ui';
import { money } from '@/lib/ad-costs';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import {
  addMonths,
  byCategory,
  byMonth,
  documentCoverage,
  estimateRows,
  fundingTotals,
  isOpen,
  MONTHS,
  occurrences,
  PERIOD_LABELS,
  pct,
  shortDate,
  STATUS_LABELS,
  yearlyCost,
  type EstimateItem,
  type Funding,
} from '@/lib/budget';
import { loadBudget } from '../load';
import { PrintButton } from '../client';
import { BudgetNav, Dot, Tile, td, th } from '../ui';

export const metadata: Metadata = { title: 'Звіти бюджету' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const SECTIONS: [string, string][] = [
  ['summary', 'Підсумок'],
  ['cats', 'За статтями'],
  ['months', 'План / факт по місяцях'],
  ['events', 'Заходи'],
  ['recurring', 'Регулярні платежі'],
  ['upcoming', 'Майбутні платежі'],
  ['docs', 'Документи'],
  ['details', 'Усі витрати (деталізація)'],
];
const ALL = SECTIONS.map(([k]) => k);

export default async function BudgetReportsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const year = today.slice(0, 4);
  const from = DATE.test(one(sp, 'from')) ? one(sp, 'from') : `${year}-01-01`;
  const to = DATE.test(one(sp, 'to')) && one(sp, 'to') >= from ? one(sp, 'to') : `${year}-12-31`;
  const picked = Array.isArray(sp.s) ? sp.s : sp.s ? [sp.s] : null;
  const show = new Set(picked ? picked.filter((s) => ALL.includes(s)) : ['summary', 'cats', 'months', 'events', 'recurring', 'docs']);
  const title = one(sp, 'title').slice(0, 120) || 'Звіт про бюджет на підбір';

  const data = await loadBudget(from, to);
  const cats = byCategory(data.categories, data.plans, data.expenses, from, to);
  const catById = new Map(data.categories.map((c) => [c.id, c]));
  const plan = cats.reduce((a, r) => a + r.plan, 0);
  const fact = cats.reduce((a, r) => a + r.fact, 0);
  const open = cats.reduce((a, r) => a + r.open, 0);
  const docs = documentCoverage(data.expenses);

  // Місяці в межах періоду (для таблиці план / факт)
  const monthRows = [...new Set([from.slice(0, 4), to.slice(0, 4)])]
    .flatMap((y) => byMonth(Number(y), data.plans, data.expenses))
    .filter((m) => m.month >= from.slice(0, 8) + '01' && m.month <= to);

  // Заходи з датою в періоді
  const supabase = await createClient();
  const { data: projData } = await supabase.from('growth_projects').select('id, title, starts_on').gte('starts_on', from).lte('starts_on', to).order('starts_on');
  const projects = (projData ?? []) as { id: string; title: string; starts_on: string }[];
  const ids = projects.map((p) => p.id);
  const [{ data: items }, { data: funds }, { data: projExp }] = ids.length
    ? await Promise.all([
        supabase.from('budget_estimate_items').select('id, project_id, parent_id, title, quantity, unit_price, planned, sort_order').in('project_id', ids),
        supabase.from('budget_funding').select('id, project_id, kind, amount, received_on, source, comment').in('project_id', ids),
        supabase.from('budget_expenses').select('project_id, estimate_item_id, amount, status').in('project_id', ids),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const events = projects.map((p) => {
    const est = estimateRows(
      ((items ?? []) as EstimateItem[]).filter((i) => i.project_id === p.id).map((i) => ({ ...i, planned: Number(i.planned) })),
      ((projExp ?? []) as { project_id: string; estimate_item_id: string | null; amount: number; status: 'paid' }[]).filter((e) => e.project_id === p.id).map((e) => ({ ...e, amount: Number(e.amount) })),
    );
    const f = fundingTotals(((funds ?? []) as Funding[]).filter((x) => x.project_id === p.id).map((x) => ({ ...x, amount: Number(x.amount) })));
    return { ...p, plan: est.plan, fact: est.fact, ...f };
  });

  const horizon = addDays(today, 60);
  const upcoming = [
    ...data.expenses.filter((e) => isOpen(e)).map((e) => ({ date: e.expense_date, title: e.title, amount: e.amount, note: STATUS_LABELS[e.status] })),
    ...data.recurring.flatMap((r) => occurrences(r, today, horizon).map((d) => ({ date: d, title: r.name, amount: r.amount, note: 'регулярний' }))),
  ].sort((a, b) => a.date.localeCompare(b.date));

  // Швидкі шаблони звітів
  const m0 = `${today.slice(0, 7)}-01`;
  const q0 = `${year}-${String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  const end = (start: string, months: number) => addDays(addMonths(start, months), -1);
  const tpl = (name: string, f: string, t: string, s: string[]) => {
    const q = new URLSearchParams({ from: f, to: t, title: name });
    s.forEach((x) => q.append('s', x));
    return { name, href: `/budget/reports?${q.toString()}` };
  };
  const templates = [
    tpl(`Місячний звіт · ${MONTHS[Number(today.slice(5, 7)) - 1].toLowerCase()}`, m0, end(m0, 1), ['summary', 'cats', 'upcoming', 'details']),
    tpl('Квартальний звіт', q0, end(q0, 3), ['summary', 'cats', 'months', 'events', 'recurring']),
    tpl(`Річний звіт ${year}`, `${year}-01-01`, `${year}-12-31`, ['summary', 'cats', 'months', 'events', 'recurring', 'docs']),
    tpl('Для бухгалтерії', m0, end(m0, 1), ['summary', 'docs', 'details']),
    tpl('За заходами', `${year}-01-01`, `${year}-12-31`, ['events']),
    tpl('За сервісами', `${year}-01-01`, `${year}-12-31`, ['recurring', 'upcoming']),
  ];
  const exportQs = new URLSearchParams({ from, to });
  const H = ({ children }: { children: React.ReactNode }) => <h2 className="mb-3 text-lg font-bold">{children}</h2>;

  return (
    <>
      <div className="print:hidden">
        <PageHeader
          title="Звіти бюджету"
          description="Оберіть період і розділи — звіт збирається з реєстру витрат, плану, регулярних платежів і кошторисів заходів. Друкуйте або зберігайте в PDF, деталізацію — в Excel."
          actions={
            <div className="flex flex-wrap gap-2">
              <PrintButton />
              <a href={`/api/budget-export?${exportQs.toString()}`} className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2.5 text-sm font-semibold hover:bg-panel">
                <FileDown className="h-4 w-4" aria-hidden /> Excel
              </a>
            </div>
          }
        />
        <BudgetNav active="/budget/reports" />
        <div className="mb-5 flex flex-wrap gap-2">
          {templates.map((t) => (
            <Link key={t.name} href={t.href} className="rounded-xl bg-white px-3 py-2 text-sm font-semibold text-ink shadow-card hover:bg-panel">{t.name}</Link>
          ))}
        </div>
        <form action="/budget/reports" className="mb-6 space-y-3 rounded-2xl bg-white p-4 shadow-card text-sm">
          <div className="flex flex-wrap items-end gap-2">
            <Input name="title" defaultValue={title} aria-label="Назва звіту" className="min-w-64 flex-1" />
            <label className="flex items-center gap-1 text-ink-soft">з <Input type="date" name="from" defaultValue={from} className="w-40" /></label>
            <label className="flex items-center gap-1 text-ink-soft">по <Input type="date" name="to" defaultValue={to} className="w-40" /></label>
            <Button type="submit" variant="secondary">Зібрати звіт</Button>
          </div>
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1">
            <legend className="sr-only">Розділи звіту</legend>
            {SECTIONS.map(([k, l]) => (
              <label key={k} className="inline-flex items-center gap-1.5">
                <input type="checkbox" name="s" value={k} defaultChecked={show.has(k)} className="accent-[var(--color-accent-strong)]" /> {l}
              </label>
            ))}
          </fieldset>
        </form>
      </div>

      {data.error && <Alert>{translateError(data.error)}</Alert>}

      <article className="space-y-5">
        <header className="rounded-3xl bg-accent p-6 text-on-accent">
          <p className="text-sm font-semibold opacity-80">HR-департамент · бюджет на підбір</p>
          <h1 className="mt-1 text-2xl font-bold">{title}</h1>
          <p className="mt-1 text-sm opacity-80">Період: {shortDate(from)} – {shortDate(to)} · сформовано {shortDate(today)}</p>
        </header>

        {show.has('summary') && (
          <section className="break-inside-avoid">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Tile label="План" value={money(plan)} />
              <Tile label="Оплачено" value={money(fact)} note={plan ? `${pct(fact / plan)} плану` : undefined} />
              <Tile label="Заплановано до оплати" value={money(open)} />
              <Tile label="Залишок" value={money(plan - fact - open)} tone={plan - fact - open < 0 ? 'text-danger' : ''} />
            </div>
          </section>
        )}

        {show.has('cats') && (
          <Card className="break-inside-avoid overflow-x-auto">
            <H>За статтями</H>
            <table className="w-full text-sm">
              <thead className="bg-panel text-left text-xs text-ink-soft">
                <tr>
                  <th className={th}>Стаття</th>
                  <th className={`${th} text-right`}>План</th>
                  <th className={`${th} text-right`}>Оплачено</th>
                  <th className={`${th} text-right`}>Частка</th>
                  <th className={`${th} text-right`}>Заплановано</th>
                  <th className={`${th} text-right`}>Відхилення від плану</th>
                </tr>
              </thead>
              <tbody>
                {cats.map((r) => (
                  <tr key={r.category.id} className="border-t border-line">
                    <td className="px-3 py-2"><span className="inline-flex items-center gap-2"><Dot color={r.category.color} /> {r.category.name}</span></td>
                    <td className={`${td} text-right`}>{money(r.plan)}</td>
                    <td className={`${td} text-right font-semibold`}>{money(r.fact)}</td>
                    <td className={`${td} text-right`}>{pct(r.share)}</td>
                    <td className={`${td} text-right`}>{r.open ? money(r.open) : '—'}</td>
                    <td className={`${td} text-right ${r.plan && r.fact > r.plan ? 'text-danger' : ''}`}>{r.plan ? money(r.fact - r.plan) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        {show.has('months') && (
          <Card className="break-inside-avoid overflow-x-auto">
            <H>План / факт по місяцях</H>
            <table className="w-full text-sm">
              <thead className="bg-panel text-left text-xs text-ink-soft">
                <tr>
                  <th className={th}>Місяць</th>
                  <th className={`${th} text-right`}>План</th>
                  <th className={`${th} text-right`}>Оплачено</th>
                  <th className={`${th} text-right`}>Заплановано</th>
                  <th className={`${th} text-right`}>Різниця</th>
                </tr>
              </thead>
              <tbody>
                {monthRows.map((m) => (
                  <tr key={m.month} className="border-t border-line">
                    <td className="px-3 py-2">{MONTHS[Number(m.month.slice(5, 7)) - 1]} {m.month.slice(0, 4)}</td>
                    <td className={`${td} text-right`}>{money(m.plan)}</td>
                    <td className={`${td} text-right font-semibold`}>{money(m.fact)}</td>
                    <td className={`${td} text-right`}>{m.open ? money(m.open) : '—'}</td>
                    <td className={`${td} text-right ${m.plan && m.fact > m.plan ? 'text-danger' : ''}`}>{m.plan ? money(m.fact - m.plan) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}

        {show.has('events') && (
          <Card className="break-inside-avoid overflow-x-auto">
            <H>Заходи</H>
            {events.length ? (
              <table className="w-full text-sm">
                <thead className="bg-panel text-left text-xs text-ink-soft">
                  <tr>
                    <th className={th}>Захід</th>
                    <th className={th}>Дата</th>
                    <th className={`${th} text-right`}>Кошторис</th>
                    <th className={`${th} text-right`}>Оплачено</th>
                    <th className={`${th} text-right`}>Отримано</th>
                    <th className={`${th} text-right`}>Повернено</th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((e) => (
                    <tr key={e.id} className="border-t border-line">
                      <td className="px-3 py-2"><Link href={`/growth-projects/${e.id}#budget`} className="hover:underline">{e.title}</Link></td>
                      <td className={`${td} text-ink-soft`}>{shortDate(e.starts_on)}</td>
                      <td className={`${td} text-right`}>{money(e.plan)}</td>
                      <td className={`${td} text-right font-semibold`}>{money(e.fact)}</td>
                      <td className={`${td} text-right`}>{e.income ? money(e.income) : '—'}</td>
                      <td className={`${td} text-right`}>{e.refund ? money(e.refund) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-sm text-ink-soft">У цьому періоді заходів немає</p>
            )}
          </Card>
        )}

        {show.has('recurring') && (
          <Card className="break-inside-avoid overflow-x-auto">
            <H>Регулярні платежі</H>
            <table className="w-full text-sm">
              <thead className="bg-panel text-left text-xs text-ink-soft">
                <tr>
                  <th className={th}>Сервіс</th>
                  <th className={th}>Як часто</th>
                  <th className={`${th} text-right`}>Сума</th>
                  <th className={`${th} text-right`}>На рік</th>
                  <th className={`${th} text-right`}>Оплачено в періоді</th>
                  <th className={th}>Наступна оплата</th>
                </tr>
              </thead>
              <tbody>
                {data.recurring.map((r) => (
                  <tr key={r.id} className={`border-t border-line ${r.is_active ? '' : 'opacity-60'}`}>
                    <td className="px-3 py-2"><span className="inline-flex items-center gap-2"><Dot color={catById.get(r.category_id)?.color ?? '#999'} /> {r.name}</span></td>
                    <td className="px-3 py-2">{PERIOD_LABELS[r.period]}</td>
                    <td className={`${td} text-right`}>{money(r.amount)}</td>
                    <td className={`${td} text-right`}>{money(yearlyCost(r))}</td>
                    <td className={`${td} text-right font-semibold`}>{money(data.expenses.filter((e) => e.recurring_id === r.id && e.status === 'paid').reduce((a, e) => a + e.amount, 0))}</td>
                    <td className={td}>{r.is_active ? shortDate(r.next_date) : 'вимкнено'}</td>
                  </tr>
                ))}
                {data.recurring.length === 0 && (
                  <tr><td colSpan={6} className="px-3 py-4 text-ink-soft">Регулярних платежів немає</td></tr>
                )}
              </tbody>
            </table>
          </Card>
        )}

        {show.has('upcoming') && (
          <Card className="break-inside-avoid overflow-x-auto">
            <H>Майбутні платежі</H>
            <table className="w-full text-sm">
              <tbody>
                {upcoming.slice(0, 40).map((u, i) => (
                  <tr key={i} className="border-t border-line first:border-0">
                    <td className={`${td} w-28 ${u.date < today ? 'text-danger' : 'text-ink-soft'}`}>{shortDate(u.date)}</td>
                    <td className="px-3 py-2">{u.title}</td>
                    <td className="px-3 py-2 text-xs text-ink-soft">{u.note}</td>
                    <td className={`${td} text-right font-semibold`}>{money(u.amount)}</td>
                  </tr>
                ))}
                {upcoming.length === 0 && (
                  <tr><td className="px-3 py-4 text-ink-soft">Майбутніх платежів немає</td></tr>
                )}
              </tbody>
            </table>
          </Card>
        )}

        {show.has('docs') && (
          <Card className="break-inside-avoid">
            <H>Документальне підтвердження</H>
            <p className="text-sm">
              Оплачено <b>{money(docs.total)}</b> (без реклами вакансій), із них підтверджено чеком чи рахунком <b>{money(docs.withDoc)}</b> —{' '}
              <b className={docs.share < 0.8 ? 'text-warn' : 'text-ok'}>{pct(docs.share)}</b>.
              {docs.missing > 0 && (
                <>
                  {' '}Без документа: {docs.missing}.{' '}
                  <Link href={`/budget/expenses?status=paid&doc=no&from=${from}&to=${to}`} className="text-accent-strong underline print:hidden">Показати</Link>
                </>
              )}
            </p>
          </Card>
        )}

        {show.has('details') && (
          <Card className="overflow-x-auto">
            <H>Усі витрати</H>
            <table className="w-full text-sm">
              <thead className="bg-panel text-left text-xs text-ink-soft">
                <tr>
                  <th className={th}>Дата</th>
                  <th className={th}>Витрата</th>
                  <th className={th}>Стаття</th>
                  <th className={th}>Статус</th>
                  <th className={`${th} text-right`}>Сума</th>
                </tr>
              </thead>
              <tbody>
                {data.expenses.map((e) => (
                  <tr key={e.id} className="border-t border-line">
                    <td className={`${td} text-ink-soft`}>{shortDate(e.expense_date)}</td>
                    <td className="px-3 py-2">{e.title}{e.number ? <span className="text-xs text-ink-soft"> · № {e.number}</span> : null}</td>
                    <td className="px-3 py-2">{catById.get(e.category_id)?.name ?? '—'}</td>
                    <td className="px-3 py-2 text-xs">{STATUS_LABELS[e.status]}{e.file_name ? ' · є документ' : ''}</td>
                    <td className={`${td} text-right font-semibold`}>{money(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        )}
      </article>
    </>
  );
}
