import type { Metadata } from 'next';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { Alert, Badge, Card, PageHeader } from '@/components/ui';
import { money } from '@/lib/ad-costs';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { PERIOD_LABELS, shortDate, yearlyCost, type BudgetCategory, type BudgetRecurring } from '@/lib/budget';
import { RECURRING_COLUMNS } from '../load';
import { AddPanel, RecurringActions, RecurringForm } from '../client';
import { BudgetNav, Dot, Tile } from '../ui';

export const metadata: Metadata = { title: 'Регулярні платежі' };

export default async function RecurringPage() {
  await requirePermission('budget.manage');
  const today = kyivToday();
  const supabase = await createClient();
  const [rec, cats, ent, paid] = await Promise.all([
    supabase.from('budget_recurring').select(RECURRING_COLUMNS).order('next_date'),
    supabase.from('budget_categories').select('id, name, code, color, sort_order, is_active').order('sort_order'),
    supabase.from('legal_entities').select('id, name, is_active').order('sort_order').order('name'),
    supabase.from('budget_expenses').select('recurring_id, amount, expense_date').not('recurring_id', 'is', null).eq('status', 'paid').order('expense_date', { ascending: false }).limit(2000),
  ]);
  const items = ((rec.data ?? []) as BudgetRecurring[]).map((r) => ({ ...r, amount: Number(r.amount) }));
  const categories = (cats.data ?? []) as BudgetCategory[];
  const catById = new Map(categories.map((c) => [c.id, c]));
  const catOpts = categories.filter((c) => c.is_active && c.code !== 'ads').map((c) => ({ id: c.id, name: c.name }));
  const entities = ((ent.data ?? []) as { id: string; name: string; is_active: boolean }[]).filter((e) => e.is_active);
  const history = (paid.data ?? []) as { recurring_id: string; amount: number; expense_date: string }[];
  const active = items.filter((i) => i.is_active);
  const monthly = active.reduce((a, r) => a + yearlyCost(r) / 12, 0);
  const soon = active.filter((r) => r.next_date <= addDays(today, 7));

  // Групуємо за статтями, як у демо: «Сайти і бази резюме», «AI-сервіси»…
  const groups = categories
    .map((c) => ({ c, list: items.filter((i) => i.category_id === c.id) }))
    .filter((g) => g.list.length);

  return (
    <>
      <PageHeader title="Регулярні платежі" description="Підписки на сайти вакансій і бази резюме, AI-сервіси, програми. CRM нагадує про оплату в «Моїх задачах», а «Оплачено» записує витрату в реєстр." />
      <BudgetNav active="/budget/recurring" />
      {rec.error && <Alert>{translateError(rec.error)}</Alert>}
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-3">
          <Tile label="Активних сервісів" value={String(active.length)} />
          <Tile label="У середньому на місяць" value={money(monthly)} />
          <Tile label="Прогноз на рік" value={money(monthly * 12)} note={soon.length ? `${soon.length} оплат протягом 7 днів` : 'найближчий тиждень без оплат'} />
        </div>

        <AddPanel label="Додати регулярний платіж">
          <RecurringForm categories={catOpts} entities={entities} today={today} />
        </AddPanel>

        {groups.map((g) => (
          <section key={g.c.id} className="space-y-3">
            <h2 className="flex items-center gap-2 text-lg font-bold"><Dot color={g.c.color} /> {g.c.name}</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {g.list.map((r) => {
                const hist = history.filter((h) => h.recurring_id === r.id).slice(0, 4);
                const late = r.is_active && r.next_date < today;
                return (
                  <Card key={r.id} className={r.is_active ? '' : 'opacity-70'}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-base font-bold leading-snug">{r.name}</h3>
                        <p className="text-xs text-ink-soft">{[PERIOD_LABELS[r.period], r.vendor].filter(Boolean).join(' · ')}</p>
                      </div>
                      {r.is_active ? late ? <Badge tone="danger">прострочено</Badge> : <Badge tone="ok">активний</Badge> : <Badge>вимкнено</Badge>}
                    </div>
                    <p className="mt-3 text-2xl font-bold tabular-nums">{money(r.amount)}</p>
                    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                      <dt className="text-ink-soft">Наступна оплата</dt>
                      <dd className={`text-right font-semibold tabular-nums ${late ? 'text-danger' : ''}`}>{shortDate(r.next_date)}</dd>
                      <dt className="text-ink-soft">Нагадування</dt>
                      <dd className="text-right">{r.is_active ? `за ${r.remind_days} дн.` : '—'}</dd>
                      <dt className="text-ink-soft">На рік</dt>
                      <dd className="text-right tabular-nums">{money(yearlyCost(r))}</dd>
                    </dl>
                    {r.comment && <p className="mt-2 text-xs text-ink-soft">{r.comment}</p>}
                    {hist.length > 0 && (
                      <p className="mt-2 text-xs text-ink-soft">
                        Останні оплати: {hist.map((h) => `${shortDate(h.expense_date).slice(0, 5)} — ${money(Number(h.amount))}`).join(', ')}
                      </p>
                    )}
                    <RecurringActions item={r} categories={catOpts} entities={entities} today={today} />
                    {catById.get(r.category_id)?.is_active === false && <p className="mt-2 text-xs text-warn">Статтю бюджету вимкнено в довідниках</p>}
                  </Card>
                );
              })}
            </div>
          </section>
        ))}
        {items.length === 0 && <Card><p className="text-sm text-ink-soft">Регулярних платежів ще немає. Додайте, наприклад, доступ до бази резюме Work.ua чи підписку на AI-сервіс.</p></Card>}
      </div>
    </>
  );
}
