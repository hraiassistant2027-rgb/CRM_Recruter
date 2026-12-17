import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { translateError } from '@/lib/errors';
import { Alert, PageHeader } from '@/components/ui';
import { kyivToday } from '@/lib/vacancy-report';
import { byCategory } from '@/lib/budget';
import { loadBudget } from '../load';
import { BudgetNav } from '../ui';
import { PlanGrid } from './grid';

export const metadata: Metadata = { title: 'План бюджету' };

type SP = Record<string, string | string[] | undefined>;

export default async function BudgetPlanPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const yRaw = Number(Array.isArray(sp.year) ? sp.year[0] : sp.year);
  const year = Number.isInteger(yRaw) && yRaw >= 2020 && yRaw <= 2100 ? yRaw : Number(today.slice(0, 4));
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const data = await loadBudget(from, to);
  const facts = new Map(byCategory(data.categories, data.plans, data.expenses, from, to).map((r) => [r.category.id, r.fact]));
  const rows = data.categories
    .filter((c) => c.is_active || data.plans.some((p) => p.category_id === c.id))
    .map((c) => ({
      id: c.id,
      name: c.name,
      color: c.color,
      fact: facts.get(c.id) ?? 0,
      months: Array.from({ length: 12 }, (_, i) => data.plans.find((p) => p.category_id === c.id && Number(p.month.slice(5, 7)) === i + 1)?.amount ?? null),
    }));

  return (
    <>
      <PageHeader
        title={`План бюджету на ${year}`}
        description="Скільки плануємо витратити на кожну статтю щомісяця. Порожня клітинка — плану немає. Щоб розкласти річну суму рівно на 12 місяців, впишіть її в останню колонку."
        actions={
          <div className="flex items-center gap-1 rounded-2xl bg-white p-1 shadow-card">
            <Link href={`/budget/plan?year=${year - 1}`} className="rounded-xl px-3 py-1.5 text-sm font-semibold text-ink-soft hover:bg-panel" aria-label="Попередній рік">‹</Link>
            <span className="px-2 text-sm font-bold tabular-nums">{year}</span>
            <Link href={`/budget/plan?year=${year + 1}`} className="rounded-xl px-3 py-1.5 text-sm font-semibold text-ink-soft hover:bg-panel" aria-label="Наступний рік">›</Link>
          </div>
        }
      />
      <BudgetNav active="/budget/plan" />
      {data.error && <Alert>{translateError(data.error)}</Alert>}
      <PlanGrid key={year} year={year} rows={rows} />
      <p className="mt-4 text-xs text-ink-soft">
        Статті бюджету можна додати, змінити колір чи вимкнути в{' '}
        <Link href="/settings/dictionaries#budget" className="underline">Налаштування → Довідники → Статті бюджету</Link>.
      </p>
    </>
  );
}
