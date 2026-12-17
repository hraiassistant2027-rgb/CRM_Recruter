import Link from 'next/link';
import { Badge } from '@/components/ui';
import { money } from '@/lib/ad-costs';
import { MONTHS_SHORT, STATUS_LABELS, STATUS_TONES, type BudgetStatus, type MonthRow } from '@/lib/budget';

const PAGES: [string, string][] = [
  ['/budget', 'Огляд'],
  ['/budget/expenses', 'Реєстр витрат'],
  ['/budget/recurring', 'Регулярні платежі'],
  ['/budget/calendar', 'Календар оплат'],
  ['/budget/reports', 'Звіти'],
  ['/budget/plan', 'План'],
  ['/ad-costs', 'Витрати на пошук'],
];

// Перемикач між сторінками бюджету
export function BudgetNav({ active }: { active: string }) {
  return (
    <nav className="mb-4 flex flex-wrap gap-1 rounded-2xl bg-white p-1 shadow-card print:hidden" aria-label="Розділи бюджету">
      {PAGES.map(([href, label]) => (
        <Link
          key={href}
          href={href}
          aria-current={active === href ? 'page' : undefined}
          className={`rounded-xl px-3.5 py-2 text-sm font-semibold ${active === href ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-card">
      <p className="text-xs font-semibold text-ink-soft">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? ''}`}>{value}</p>
      {note && <p className="mt-1 text-[11px] text-ink-soft">{note}</p>}
    </div>
  );
}

export function StatusBadge({ status }: { status: BudgetStatus }) {
  return (
    <span className="whitespace-nowrap">
      <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>
    </span>
  );
}

export function Dot({ color }: { color: string }) {
  return <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden />;
}

// Стовпчики план / факт по місяцях (світлий — план, темний — факт, штрих — заплановані платежі)
export function PlanFactChart({ rows }: { rows: MonthRow[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.plan, r.fact + r.open)));
  const H = 160;
  const w = 600 / rows.length;
  const y = (v: number) => (v / max) * H;
  return (
    <figure>
      <svg viewBox={`0 0 600 ${H + 24}`} width="100%" role="img" aria-label="План і факт бюджету по місяцях" className="overflow-visible">
        {[0.25, 0.5, 0.75, 1].map((f) => (
          <line key={f} x1="0" x2="600" y1={H - H * f} y2={H - H * f} stroke="currentColor" className="text-line" strokeWidth="1" />
        ))}
        {rows.map((r, i) => {
          const x = i * w + w * 0.15;
          const bw = w * 0.32;
          return (
            <g key={r.month}>
              <title>{`${MONTHS_SHORT[i]}: план ${money(r.plan)}, факт ${money(r.fact)}${r.open ? `, заплановано ${money(r.open)}` : ''}`}</title>
              <rect x={x} y={H - y(r.plan)} width={bw} height={y(r.plan)} rx="3" className="fill-accent/25" />
              <rect x={x + bw + 2} y={H - y(r.fact)} width={bw} height={y(r.fact)} rx="3" className="fill-accent-strong" />
              {r.open > 0 && (
                <rect x={x + bw + 2} y={H - y(r.fact) - y(r.open)} width={bw} height={y(r.open)} rx="3" className="fill-warn/60" />
              )}
              <text x={i * w + w / 2} y={H + 16} textAnchor="middle" fontSize="11" className="fill-ink-soft">{MONTHS_SHORT[i]}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 flex flex-wrap gap-4 text-xs text-ink-soft">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-accent/25" /> план</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-accent-strong" /> оплачено</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-warn/60" /> заплановано до оплати</span>
      </figcaption>
    </figure>
  );
}

// Кільце структури витрат
export function Donut({ parts, total }: { parts: { label: string; value: number; color: string }[]; total: number }) {
  const R = 52;
  const C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0" role="img" aria-label="Структура витрат за статтями">
      <circle cx="70" cy="70" r={R} fill="none" stroke="currentColor" strokeWidth="18" className="text-panel" />
      {total > 0 &&
        parts
          .filter((p) => p.value > 0)
          .map((p) => {
            const len = (p.value / total) * C;
            const el = (
              <circle key={p.label} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="18" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-acc} transform="rotate(-90 70 70)">
                <title>{`${p.label}: ${money(p.value)}`}</title>
              </circle>
            );
            acc += len;
            return el;
          })}
      <text x="70" y="68" textAnchor="middle" fontSize="13" fontWeight="700" className="fill-ink">{money(total)}</text>
      <text x="70" y="84" textAnchor="middle" fontSize="10" className="fill-ink-soft">оплачено</text>
    </svg>
  );
}

// Смужка виконання плану
export function Progress({ fact, plan }: { fact: number; plan: number }) {
  const share = plan > 0 ? fact / plan : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-panel" title={plan ? `${Math.round(share * 100)}% плану` : 'план не задано'}>
      <div className={`h-full rounded-full ${share > 1 ? 'bg-danger' : share > 0.9 ? 'bg-warn' : 'bg-accent-strong'}`} style={{ width: `${Math.min(share, 1) * 100}%` }} />
    </div>
  );
}

export const th = 'whitespace-nowrap px-3 py-2.5 font-medium';
export const td = 'whitespace-nowrap px-3 py-2.5 tabular-nums';
