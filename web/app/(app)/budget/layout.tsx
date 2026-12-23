import type { ReactNode } from 'react';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { FUNDING_LABELS, occurrences, STATUS_LABELS, uah, type BudgetRecurring, type BudgetStatus, type FundingKind } from '@/lib/budget';
import { Dlg, KfNav } from './kf';
import './kanfin.css';

// Рамка розділу «Бюджет на підбір» усередині CRM: вісім вкладок у рядок, історія операцій і сповіщення про платежі
export default async function BudgetLayout({ children }: { children: ReactNode }) {
  await requirePermission('budget.manage');
  const supabase = await createClient();
  const today = kyivToday();
  const soon = addDays(today, 14);
  const [exp, fund, rec, open] = await Promise.all([
    supabase.from('budget_expenses').select('id, title, amount, status, created_at, approved_at').order('created_at', { ascending: false }).limit(12),
    supabase.from('budget_funding').select('id, kind, amount, created_at').order('created_at', { ascending: false }).limit(6),
    supabase.from('budget_recurring').select('id, name, amount, next_date, period, is_active').eq('is_active', true).lte('next_date', soon).limit(50),
    supabase.from('budget_expenses').select('id, title, amount, status, expense_date').in('status', ['planned', 'pending', 'approved', 'rework']).lte('expense_date', soon).order('expense_date').limit(50),
  ]);

  type H = { at: string; text: string };
  const history: H[] = [
    ...((exp.data ?? []) as { title: string; amount: number; status: BudgetStatus; created_at: string; approved_at: string | null }[]).flatMap((e) => [
      { at: e.created_at, text: `Додано витрату «${e.title}» · ${uah(Number(e.amount))}` },
      ...(e.approved_at ? [{ at: e.approved_at, text: `${STATUS_LABELS[e.status]} · «${e.title}»` }] : []),
    ]),
    ...((fund.data ?? []) as { kind: FundingKind; amount: number; created_at: string }[]).map((f) => ({ at: f.created_at, text: `${FUNDING_LABELS[f.kind]} · ${uah(Number(f.amount))}` })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 15);

  type A = { date: string; text: string; late: boolean };
  const alerts: A[] = [
    ...((open.data ?? []) as { title: string; amount: number; status: BudgetStatus; expense_date: string }[]).map((e) => ({
      date: e.expense_date,
      text: `${e.title} · ${uah(Number(e.amount))} · ${STATUS_LABELS[e.status]}`,
      late: e.expense_date < today,
    })),
    ...((rec.data ?? []) as Pick<BudgetRecurring, 'name' | 'amount' | 'next_date' | 'period' | 'is_active'>[]).flatMap((r) =>
      occurrences(r, '2000-01-01', soon, 3).map((d) => ({ date: d, text: `${r.name} · ${uah(Number(r.amount))} · регулярний платіж`, late: d < today })),
    ),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const late = alerts.filter((a) => a.late).length;

  const fmt = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
  return (
    <div className="kf">
      <div className="kf-head mb-2 flex flex-wrap items-center justify-between gap-2">
        <Link href="/sections/budget" className="text-sm font-semibold text-ink-soft hover:text-ink">Бюджет на підбір</Link>
        <div className="row">
          <Dlg label="◷ Історія" title="Історія операцій" cls="secondary small" hint="Історія операцій">
            {history.length ? history.map((h, i) => (
              <div key={i} className="card rounded-3xl bg-white shadow-card" style={{ marginBottom: 8 }}>◷ {fmt(h.at)} · {h.text}</div>
            )) : <p>Операцій ще немає.</p>}
          </Dlg>
          <Dlg label={late ? `Сповіщення · ${late}` : 'Сповіщення'} title="Центр сповіщень" cls={late ? 'danger small' : 'secondary small'} hint="Найближчі та прострочені платежі">
            {alerts.length ? alerts.map((a, i) => (
              <p key={i} className={a.late ? 'red' : ''}>{a.date} · {a.text}{a.late ? ' · прострочено' : ''}</p>
            )) : <p>На найближчі два тижні платежів немає.</p>}
            <p><Link className="kf-btn secondary" href="/budget/calendar">Календар оплат</Link></p>
          </Dlg>
        </div>
      </div>
      <KfNav />
      {children}
    </div>
  );
}
