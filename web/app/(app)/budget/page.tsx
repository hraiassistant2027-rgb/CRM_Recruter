import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { Alert, Card, PageHeader } from '@/components/ui';
import { money } from '@/lib/ad-costs';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { byCategory, byMonth, estimateRows, fundingTotals, isOpen, occurrences, pct, shortDate, type BudgetStatus, type EstimateItem, type Funding } from '@/lib/budget';
import { loadBudget } from './load';
import { BudgetNav, Donut, Dot, PlanFactChart, Progress, StatusBadge, Tile, td, th } from './ui';

export const metadata: Metadata = { title: 'Бюджет на підбір' };

type SP = Record<string, string | string[] | undefined>;

export default async function BudgetOverviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const yRaw = Number(Array.isArray(sp.year) ? sp.year[0] : sp.year);
  const year = Number.isInteger(yRaw) && yRaw >= 2020 && yRaw <= 2100 ? yRaw : Number(today.slice(0, 4));
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const data = await loadBudget(from, to);
  const canApprove = can(session.permissions, 'budget.approve');

  const cats = byCategory(data.categories, data.plans, data.expenses, from, to);
  const months = byMonth(year, data.plans, data.expenses);
  const plan = cats.reduce((a, r) => a + r.plan, 0);
  const fact = cats.reduce((a, r) => a + r.fact, 0);
  const open = cats.reduce((a, r) => a + r.open, 0);
  const recurringYear = data.recurring.reduce((a, r) => a + occurrences(r, today > from ? today : from, to).length * r.amount, 0);
  const curMonth = today.slice(0, 7);
  const monthRow = months.find((m) => m.month.startsWith(curMonth));
  const catById = new Map(data.categories.map((c) => [c.id, c]));

  // Найближчі 30 днів: неоплачені витрати і регулярні платежі
  const horizon = addDays(today, 30);
  const upcoming = [
    ...data.expenses
      .filter((e) => isOpen(e) && e.expense_date <= horizon)
      .map((e) => ({ key: e.id, date: e.expense_date, title: e.title, amount: e.amount, cat: e.category_id, kind: 'expense' as const, status: e.status })),
    ...data.recurring.flatMap((r) =>
      occurrences(r, '2000-01-01', horizon, 3).map((d) => ({ key: `${r.id}-${d}`, date: d, title: r.name, amount: r.amount, cat: r.category_id, kind: 'recurring' as const, status: null })),
    ),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const pending = data.expenses.filter((e) => e.status === 'pending');

  // Кошториси заходів цього року
  const supabase = await createClient();
  const { data: projData } = await supabase
    .from('growth_projects')
    .select('id, title, starts_on')
    .gte('starts_on', from)
    .lte('starts_on', to)
    .order('starts_on');
  const projects = (projData ?? []) as { id: string; title: string; starts_on: string }[];
  const ids = projects.map((p) => p.id);
  const [{ data: items }, { data: funds }, { data: projExp }] = ids.length
    ? await Promise.all([
        supabase.from('budget_estimate_items').select('id, project_id, parent_id, title, quantity, unit_price, planned, sort_order').in('project_id', ids),
        supabase.from('budget_funding').select('id, project_id, kind, amount, received_on, source, comment').in('project_id', ids),
        supabase.from('budget_expenses').select('id, project_id, estimate_item_id, amount, status').in('project_id', ids),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const events = projects
    .map((p) => {
      const est = estimateRows(
        ((items ?? []) as EstimateItem[]).filter((i) => i.project_id === p.id).map((i) => ({ ...i, planned: Number(i.planned) })),
        ((projExp ?? []) as { project_id: string; estimate_item_id: string | null; amount: number; status: BudgetStatus }[])
          .filter((e) => e.project_id === p.id)
          .map((e) => ({ ...e, amount: Number(e.amount) })),
      );
      const f = fundingTotals(((funds ?? []) as Funding[]).filter((x) => x.project_id === p.id).map((x) => ({ ...x, amount: Number(x.amount) })));
      return { ...p, plan: est.plan, fact: est.fact, funding: f.net };
    })
    .filter((e) => e.plan || e.fact || e.funding);

  return (
    <>
      <PageHeader
        title="Бюджет на підбір"
        description="План і факт витрат на пошук людей: реклама вакансій, сайти і бази резюме, сервіси, заходи, навчання, агенції"
        actions={
          <div className="flex items-center gap-1 rounded-2xl bg-white p-1 shadow-card">
            <Link href={`/budget?year=${year - 1}`} className="rounded-xl px-3 py-1.5 text-sm font-semibold text-ink-soft hover:bg-panel" aria-label="Попередній рік">‹</Link>
            <span className="px-2 text-sm font-bold tabular-nums">{year}</span>
            <Link href={`/budget?year=${year + 1}`} className="rounded-xl px-3 py-1.5 text-sm font-semibold text-ink-soft hover:bg-panel" aria-label="Наступний рік">›</Link>
          </div>
        }
      />
      <BudgetNav active="/budget" />
      {data.error && <Alert>{translateError(data.error)}</Alert>}

      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Tile label={`План на ${year}`} value={money(plan)} note={plan ? undefined : 'план ще не задано'} />
          <Tile label="Оплачено" value={money(fact)} note={plan ? `${pct(fact / plan)} плану` : 'з усіх статей'} />
          <Tile label="Заплановано до оплати" value={money(open)} note="заплановані, на погодженні, погоджені" tone={open ? 'text-warn' : ''} />
          <Tile label="Залишок бюджету" value={money(plan - fact - open)} note="план − оплачено − заплановано" tone={plan - fact - open < 0 ? 'text-danger' : 'text-ok'} />
          <Tile label="Регулярні платежі до кінця року" value={money(recurringYear)} note={`${data.recurring.filter((r) => r.is_active).length} активних сервісів`} />
        </div>
        {monthRow && (
          <p className="text-sm text-ink-soft">
            Цей місяць: план <b className="text-ink">{money(monthRow.plan)}</b>, оплачено <b className="text-ink">{money(monthRow.fact)}</b>
            {monthRow.open ? <>, ще до оплати <b className="text-ink">{money(monthRow.open)}</b></> : null}.
          </p>
        )}

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">План / факт по місяцях</h2>
              <Link href={`/budget/plan?year=${year}`} className="text-sm text-accent-strong underline print:hidden">Змінити план</Link>
            </div>
            <PlanFactChart rows={months} />
          </Card>
          <Card>
            <h2 className="mb-3 text-lg font-bold">Структура витрат</h2>
            <div className="flex flex-wrap items-center gap-4">
              <Donut total={fact} parts={cats.map((r) => ({ label: r.category.name, value: r.fact, color: r.category.color }))} />
              <ul className="min-w-0 flex-1 space-y-1.5 text-sm">
                {cats.filter((r) => r.fact > 0).map((r) => (
                  <li key={r.category.id} className="flex items-center gap-2">
                    <Dot color={r.category.color} />
                    <span className="min-w-0 flex-1 leading-tight">{r.category.name}</span>
                    <b className="tabular-nums">{money(r.fact)}</b>
                    <span className="w-9 text-right text-xs text-ink-soft">{pct(r.share)}</span>
                  </li>
                ))}
                {fact === 0 && <li className="text-ink-soft">Оплачених витрат цього року ще немає</li>}
              </ul>
            </div>
          </Card>
        </div>

        <Card className="overflow-x-auto p-0">
          <h2 className="px-5 pt-5 text-lg font-bold">Статті бюджету</h2>
          <table className="mt-3 w-full min-w-[720px] text-sm">
            <thead className="bg-panel text-left text-xs text-ink-soft">
              <tr>
                <th className={th}>Стаття</th>
                <th className={`${th} text-right`}>План</th>
                <th className={`${th} text-right`}>Оплачено</th>
                <th className={`${th} text-right`}>Заплановано</th>
                <th className={`${th} text-right`}>Залишок</th>
                <th className={`${th} w-40`}>Виконання</th>
              </tr>
            </thead>
            <tbody>
              {cats.map((r) => (
                <tr key={r.category.id} className="border-t border-line">
                  <td className="px-3 py-2.5">
                    <Link href={`/budget/expenses?category=${r.category.id}&from=${from}&to=${to}`} className="inline-flex items-center gap-2 hover:underline">
                      <Dot color={r.category.color} /> {r.category.name}
                    </Link>
                    {r.category.code === 'ads' && <span className="ml-2 text-xs text-ink-soft">з «Витрат на пошук»</span>}
                  </td>
                  <td className={`${td} text-right`}>{money(r.plan)}</td>
                  <td className={`${td} text-right font-semibold`}>{money(r.fact)}</td>
                  <td className={`${td} text-right`}>{r.open ? money(r.open) : '—'}</td>
                  <td className={`${td} text-right ${r.plan && r.left < 0 ? 'font-semibold text-danger' : ''}`}>{r.plan ? money(r.left) : '—'}</td>
                  <td className="px-3 py-2.5"><Progress fact={r.fact + r.open} plan={r.plan} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Найближчі платежі (30 днів)</h2>
              <Link href="/budget/calendar" className="text-sm text-accent-strong underline">Календар</Link>
            </div>
            <ul className="divide-y divide-line text-sm">
              {upcoming.slice(0, 12).map((u) => (
                <li key={u.key} className="flex items-center gap-3 py-2">
                  <span className={`w-20 shrink-0 tabular-nums ${u.date < today ? 'font-semibold text-danger' : 'text-ink-soft'}`}>{shortDate(u.date).slice(0, 5)}</span>
                  <Dot color={catById.get(u.cat)?.color ?? '#999'} />
                  <span className="min-w-0 flex-1 truncate">{u.title}</span>
                  {u.status ? <StatusBadge status={u.status} /> : <span className="text-xs text-ink-soft">регулярний</span>}
                  <b className="tabular-nums">{money(u.amount)}</b>
                </li>
              ))}
              {upcoming.length === 0 && <li className="py-2 text-ink-soft">Платежів на найближчий місяць немає</li>}
            </ul>
          </Card>
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold">Очікують погодження</h2>
              <Link href="/budget/expenses?status=pending" className="text-sm text-accent-strong underline">Усі</Link>
            </div>
            <ul className="divide-y divide-line text-sm">
              {pending.slice(0, 10).map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2">
                  <span className="w-20 shrink-0 tabular-nums text-ink-soft">{shortDate(e.expense_date)}</span>
                  <span className="min-w-0 flex-1 truncate">{e.title}</span>
                  <b className="tabular-nums">{money(e.amount)}</b>
                </li>
              ))}
              {pending.length === 0 && <li className="py-2 text-ink-soft">Нічого не чекає погодження</li>}
            </ul>
            {pending.length > 0 && (
              <p className="mt-2 text-xs text-ink-soft">{canApprove ? 'Відкрийте витрату в реєстрі, щоб погодити чи відхилити.' : 'Погоджує керівник з правом погодження.'}</p>
            )}
          </Card>
        </div>

        <Card className="overflow-x-auto p-0">
          <div className="flex items-center justify-between gap-2 px-5 pt-5">
            <h2 className="text-lg font-bold">Заходи: кошторис і факт</h2>
            <Link href="/growth-projects" className="text-sm text-accent-strong underline">Проєкти участі</Link>
          </div>
          {events.length ? (
            <table className="mt-3 w-full min-w-[640px] text-sm">
              <thead className="bg-panel text-left text-xs text-ink-soft">
                <tr>
                  <th className={th}>Захід</th>
                  <th className={th}>Дата</th>
                  <th className={`${th} text-right`}>Кошторис</th>
                  <th className={`${th} text-right`}>Оплачено</th>
                  <th className={`${th} text-right`}>Отримано коштів</th>
                  <th className={`${th} text-right`}>Відхилення</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-t border-line">
                    <td className="px-3 py-2.5"><Link href={`/growth-projects/${e.id}#budget`} className="hover:underline">{e.title}</Link></td>
                    <td className={`${td} text-ink-soft`}>{shortDate(e.starts_on)}</td>
                    <td className={`${td} text-right`}>{money(e.plan)}</td>
                    <td className={`${td} text-right font-semibold`}>{money(e.fact)}</td>
                    <td className={`${td} text-right`}>{e.funding ? money(e.funding) : '—'}</td>
                    <td className={`${td} text-right ${e.fact > e.plan && e.plan ? 'text-danger' : ''}`}>{e.plan ? money(e.fact - e.plan) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="px-5 pb-5 pt-2 text-sm text-ink-soft">
              Кошторисів цього року ще немає. Відкрийте захід у «Проєктах участі» — там є блок «Бюджет заходу».
            </p>
          )}
        </Card>
      </div>
    </>
  );
}
