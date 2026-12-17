import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { translateError } from '@/lib/errors';
import { Alert, Card, PageHeader } from '@/components/ui';
import { money } from '@/lib/ad-costs';
import { kyivToday } from '@/lib/vacancy-report';
import { addMonths, isOpen, MONTHS, occurrences, shortDate, STATUS_LABELS, type BudgetStatus } from '@/lib/budget';
import { loadBudget } from '../load';
import { BudgetNav, Dot, StatusBadge, Tile, td, th } from '../ui';

export const metadata: Metadata = { title: 'Календар оплат' };

type SP = Record<string, string | string[] | undefined>;
type Item = { key: string; date: string; title: string; amount: number; color: string; status: BudgetStatus | 'recurring'; href: string };

export default async function BudgetCalendarPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const mRaw = Array.isArray(sp.m) ? sp.m[0] : sp.m;
  const month = mRaw && /^\d{4}-(0[1-9]|1[0-2])$/.test(mRaw) ? mRaw : today.slice(0, 7);
  const view = (Array.isArray(sp.view) ? sp.view[0] : sp.view) === 'list' ? 'list' : 'grid';
  const first = `${month}-01`;
  const last = addMonths(first, 1).slice(0, 8) + '01';
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const to = `${month}-${String(lastDay).padStart(2, '0')}`;
  const data = await loadBudget(first, to);
  const color = new Map(data.categories.map((c) => [c.id, c.color]));

  const items: Item[] = [
    ...data.expenses
      .filter((e) => e.status !== 'rejected')
      .map((e) => ({
        key: e.id,
        date: e.expense_date,
        title: e.title,
        amount: e.amount,
        color: color.get(e.category_id) ?? '#999',
        status: e.status,
        href: e.fromAds ? '/ad-costs?tab=invoices' : `/budget/expenses?from=${e.expense_date}&to=${e.expense_date}`,
      })),
    // Майбутні оплати регулярних платежів (ще не записані в реєстр)
    ...data.recurring.flatMap((r) =>
      occurrences(r, first, to).map((d) => ({
        key: `${r.id}-${d}`,
        date: d,
        title: r.name,
        amount: r.amount,
        color: color.get(r.category_id) ?? '#999',
        status: 'recurring' as const,
        href: '/budget/recurring',
      })),
    ),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title, 'uk'));

  const total = (f: (i: Item) => boolean) => items.filter(f).reduce((a, i) => a + i.amount, 0);
  const unpaid = (i: Item) => i.status === 'recurring' || isOpen({ status: i.status });
  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;
  const prev = addMonths(first, -1).slice(0, 7);
  const next = last.slice(0, 7);
  const label = `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
  const pill = (active: boolean) => `rounded-xl px-3 py-1.5 text-sm font-semibold ${active ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`;

  return (
    <>
      <PageHeader title="Календар оплат" description="Що і коли треба оплатити: витрати з реєстру і регулярні платежі. Червоним — прострочені." />
      <BudgetNav active="/budget/calendar" />
      {data.error && <Alert>{translateError(data.error)}</Alert>}
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Усього за місяць" value={money(total(() => true))} />
          <Tile label="Оплачено" value={money(total((i) => i.status === 'paid'))} />
          <Tile label="Залишилось оплатити" value={money(total(unpaid))} />
          <Tile label="Прострочено" value={money(total((i) => unpaid(i) && i.date < today))} tone={total((i) => unpaid(i) && i.date < today) ? 'text-danger' : ''} />
        </div>

        <Card>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <Link href={`/budget/calendar?m=${prev}&view=${view}`} className={pill(false)} aria-label="Попередній місяць">‹</Link>
              <h2 className="min-w-40 text-center text-lg font-bold">{label}</h2>
              <Link href={`/budget/calendar?m=${next}&view=${view}`} className={pill(false)} aria-label="Наступний місяць">›</Link>
              <Link href={`/budget/calendar?view=${view}`} className={pill(false)}>Сьогодні</Link>
            </div>
            <div className="inline-flex rounded-2xl bg-panel p-1">
              <Link href={`/budget/calendar?m=${month}`} className={pill(view === 'grid')}>Календар</Link>
              <Link href={`/budget/calendar?m=${month}&view=list`} className={pill(view === 'list')}>Список</Link>
            </div>
          </div>

          {view === 'grid' ? (
            <div className="overflow-x-auto">
              <div className="grid min-w-[720px] grid-cols-7 gap-1.5">
                {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'].map((d) => (
                  <div key={d} className="pb-1 text-center text-xs font-semibold text-ink-soft">{d}</div>
                ))}
                {Array.from({ length: offset }, (_, i) => <div key={`e${i}`} />)}
                {Array.from({ length: lastDay }, (_, i) => {
                  const d = `${month}-${String(i + 1).padStart(2, '0')}`;
                  const list = items.filter((x) => x.date === d);
                  return (
                    <div key={d} className={`min-h-24 rounded-xl border p-1.5 ${d === today ? 'border-accent-strong bg-accent-soft' : 'border-line bg-panel/50'}`}>
                      <div className="text-xs font-semibold text-ink-soft">{i + 1}</div>
                      <ul className="mt-1 space-y-1">
                        {list.map((x) => (
                          <li key={x.key}>
                            <Link
                              href={x.href}
                              title={`${x.title} — ${money(x.amount)} · ${x.status === 'recurring' ? 'регулярний платіж' : STATUS_LABELS[x.status]}`}
                              className={`block truncate rounded-md px-1.5 py-0.5 text-[11px] leading-tight ${x.status === 'paid' ? 'bg-ok-soft text-ok' : unpaid(x) && x.date < today ? 'bg-danger-soft text-danger' : 'bg-white text-ink shadow-sm'}`}
                              style={{ borderLeft: `3px solid ${x.color}` }}
                            >
                              {x.title}
                              <span className="block font-semibold tabular-nums">{money(x.amount)}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-sm">
                <thead className="bg-panel text-left text-xs text-ink-soft">
                  <tr>
                    <th className={th}>Дата</th>
                    <th className={th}>Платіж</th>
                    <th className={`${th} text-right`}>Сума</th>
                    <th className={th}>Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((x) => (
                    <tr key={x.key} className="border-t border-line">
                      <td className={`${td} ${unpaid(x) && x.date < today ? 'font-semibold text-danger' : 'text-ink-soft'}`}>{shortDate(x.date)}</td>
                      <td className="px-3 py-2.5"><Link href={x.href} className="inline-flex items-center gap-2 hover:underline"><Dot color={x.color} /> {x.title}</Link></td>
                      <td className={`${td} text-right font-semibold`}>{money(x.amount)}</td>
                      <td className="px-3 py-2.5">{x.status === 'recurring' ? <span className="text-xs text-ink-soft">регулярний, ще не оплачено</span> : <StatusBadge status={x.status} />}</td>
                    </tr>
                  ))}
                  {items.length === 0 && (
                    <tr>
                      <td colSpan={4} className="px-3 py-6 text-center text-ink-soft">У цьому місяці платежів немає</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
