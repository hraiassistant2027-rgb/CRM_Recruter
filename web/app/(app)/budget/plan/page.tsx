import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { translateError } from '@/lib/errors';
import { kyivToday } from '@/lib/vacancy-report';
import { byCategory } from '@/lib/budget';
import { loadBudget } from '../load';
import { Top } from '../kfui';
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
      <Top title={`План бюджету на ${year}`} sub="Скільки плануємо витратити на кожну статтю щомісяця. Порожня клітинка — плану немає. Річну суму в останній колонці розкладемо рівно на 12 місяців.">
        <Link href="/budget/settings" className="kf-btn secondary">← Налаштування</Link>
        <Link href={`/budget/plan?year=${year - 1}`} className="kf-btn secondary" aria-label="Попередній рік">‹ {year - 1}</Link>
        <Link href={`/budget/plan?year=${year + 1}`} className="kf-btn secondary" aria-label="Наступний рік">{year + 1} ›</Link>
      </Top>
      {data.error && <p className="err-note">{translateError(data.error)}</p>}
      <div className="card rounded-3xl bg-white shadow-card">
      <PlanGrid key={year} year={year} rows={rows} />
      </div>
      <p className="muted">
        Статті бюджету можна додати, змінити колір чи вимкнути в{' '}
        <Link href="/settings/dictionaries#budget" className="link">Налаштування → Довідники → Статті бюджету</Link>.
      </p>
    </>
  );
}
