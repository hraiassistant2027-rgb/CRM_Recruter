// Будівельні блоки сторінок бюджету у вигляді макета «KAN Finance» (класи з kanfin.css)
import type { ReactNode } from 'react';
import { STATUS_LABELS, uah, type BudgetStatus, type MonthRow } from '@/lib/budget';

export function Top({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="top">
      <div>
        <h1>{title}</h1>
        {sub && <small>{sub}</small>}
      </div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}

export function Metric({ label, value, note, tone }: { label: string; value: ReactNode; note?: ReactNode; tone?: 'green' | 'amber' | 'red' }) {
  return (
    <div className="card rounded-3xl bg-white shadow-card">
      <small>{label}</small>
      <div className={`metric ${tone ?? ''}`}>{value}</div>
      <small>{note}</small>
    </div>
  );
}

const TAG_TONE: Record<BudgetStatus, string> = { planned: '', pending: 'amber', approved: 'dark', rework: 'amber', paid: 'green', rejected: 'red' };

export function Tag({ children, tone = '' }: { children: ReactNode; tone?: string }) {
  return <span className={`tag ${tone}`}>{children}</span>;
}

export function StatusTag({ status }: { status: BudgetStatus }) {
  return <Tag tone={TAG_TONE[status]}>{STATUS_LABELS[status]}</Tag>;
}

export function Table({ head, children, empty }: { head: ReactNode[]; children: ReactNode; empty?: string }) {
  const has = Array.isArray(children) ? children.flat().some(Boolean) : Boolean(children);
  return (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {has ? children : (
            <tr>
              <td colSpan={head.length} className="muted">{empty ?? 'Записів немає'}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Bar({ value, of }: { value: number; of: number }) {
  const share = of > 0 ? value / of : 0;
  return (
    <div className="bar" title={of ? `${Math.round(share * 100)}%` : undefined}>
      <b className={share > 1 ? 'over' : ''} style={{ width: `${Math.min(share, 1) * 100}%` }} />
    </div>
  );
}

// «План / факт за місяцями» — як у макеті: світлий стовпчик план, темний факт
export function MonthChart({ rows }: { rows: (MonthRow & { label: string })[] }) {
  const max = Math.max(1, ...rows.map((r) => Math.max(r.plan, r.fact)));
  const step = Math.min(210, 465 / Math.max(rows.length, 1));
  const bw = Math.min(48, step * 0.4);
  const start = 65 + (465 - step * rows.length) / 2 + (step - (bw * 2 + 7)) / 2;
  return (
    <>
      <svg viewBox="0 0 540 210" width="100%" role="img" aria-label="План та факт">
        <g stroke="var(--color-line)">
          {[30, 70, 110, 150, 190].map((y) => (
            <line key={y} x1="65" y1={y} x2="530" y2={y} />
          ))}
        </g>
        {rows.map((r, i) => {
          const p = (r.plan / max) * 150;
          const f = (r.fact / max) * 150;
          const x = start + i * step;
          return (
            <g key={r.month}>
              <title>{`${r.label}: план ${uah(r.plan)}, факт ${uah(r.fact)}`}</title>
              <rect x={x} y={190 - p} width={bw} height={p} rx="4" fill="var(--color-accent-soft)" />
              <rect x={x + bw + 7} y={190 - f} width={bw} height={f} rx="4" fill="var(--color-accent)" />
              <text x={x + bw + 3} y="207" textAnchor="middle" fontSize={rows.length > 6 ? 10 : 12} fill="var(--color-ink-soft)">{r.label}</text>
            </g>
          );
        })}
      </svg>
      <small><span style={{ color: 'var(--color-accent-soft)' }}>■</span> План &nbsp; <b style={{ color: 'var(--color-accent)' }}>■ Факт</b></small>
    </>
  );
}

// Кільце «Структура фактичних витрат» (conic-gradient, як у макеті)
export function Donut({ parts, total }: { parts: { label: string; value: number; color: string }[]; total: number }) {
  let acc = 0;
  const stops = parts
    .filter((p) => p.value > 0)
    .map((p) => {
      const n = (p.value / Math.max(total, 1)) * 100;
      const s = `${p.color} ${acc}% ${acc + n}%`;
      acc += n;
      return s;
    });
  const bg = stops.length ? `conic-gradient(${stops.join(',')})` : 'var(--color-panel)';
  return (
    <div className="row">
      <div className="donut" style={{ background: bg }}>
        <div>
          {uah(total)}
          <small>Усього</small>
        </div>
      </div>
      <div>
        {parts.map((p) => (
          <div key={p.label} className="legend">
            <i className="dot" style={{ background: p.color }} />
            {p.label} <b>{uah(p.value)}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

// Мініатюра документа: фото чека або «паперовий» рахунок з реальними даними
export function DocPreview({ id, mime, title, date, amount, kind, src }: { id: string; mime: string | null | undefined; title: string; date: string; amount?: number; kind: string; src?: string }) {
  return (
    <div className="preview">
      {mime?.startsWith('image/') ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src ?? `/api/budget-file/${id}?inline=1`} alt={title} loading="lazy" />
      ) : mime === 'application/pdf' ? (
        <div className="file-icon">PDF</div>
      ) : (
        <div className="receipt">
          <b>{kind.toUpperCase()}</b>
          <hr />
          {title}
          <hr />
          {date}
          {amount != null && (
            <>
              <hr />
              <b>{uah(amount)}</b>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Обкладинка фінансового кабінету заходу
const COVERS = ['#174b95,#6ca9e0', '#24385e,#7165b1', '#176c70,#6db9aa', '#7a3b2e,#d9895d', '#3d2f6b,#8f7cd1'];
// photo — фото-обкладинка (object-fit: cover через background-size), текст поверх легкого темного градієнта.
// Без фото — кольоровий градієнт, як раніше. children — кнопка «Змінити обкладинку».
export function Cover({ label, index, photo, children }: { label: string; index: number; photo?: string | null; children?: ReactNode }) {
  const gradient = `linear-gradient(120deg,${COVERS[index % COVERS.length]})`;
  return (
    <div className={`cover${photo ? ' photo' : ''}`} style={{ background: photo ? `center / cover no-repeat url("${photo}"), ${gradient}` : gradient }}>
      <span>{label}</span>
      {children}
    </div>
  );
}

// Підпис обкладинки за замовчуванням: «KAN · CAREER» з перших слів назви
export function defaultLabel(title: string, workspace: string) {
  const word = title
    .replace(/[«»"'’]/g, '')
    .split(/\s+/)
    .find((w) => w.length > 3) ?? title;
  return `${workspace} · ${word}`.toUpperCase().slice(0, 40);
}
