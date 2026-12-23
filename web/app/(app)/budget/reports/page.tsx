import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { addMonths, byMonth, documentCoverage, isOpen, MONTHS, MONTHS_SHORT, occurrences, shortDate, uah } from '@/lib/budget';
import { loadBudget } from '../load';
import { Metric, MonthChart, Table, Top } from '../kfui';
import { Constructor, DeleteReportBtn, Dlg } from '../kf';
import { READY, viewHref } from './shared';


export const metadata: Metadata = { title: 'Фінансові звіти' };

export default async function BudgetReportsPage() {
  await requirePermission('budget.manage');
  const today = kyivToday();
  const year = today.slice(0, 4);
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const supabase = await createClient();
  const [data, archive] = await Promise.all([
    loadBudget(from, to),
    supabase.from('budget_reports').select('id, title, kind, params, version, created_at').order('created_at', { ascending: false }).limit(100),
  ]);
  const fact = data.expenses.filter((e) => e.status === 'paid').reduce((a, e) => a + e.amount, 0);
  const future = data.expenses.filter(isOpen).reduce((a, e) => a + e.amount, 0) + data.recurring.reduce((a, r) => a + occurrences(r, today, to).length * r.amount, 0);
  const docs = documentCoverage(data.expenses);
  const rows = byMonth(Number(year), data.plans, data.expenses)
    .map((m, i) => ({ ...m, label: MONTHS_SHORT[i] }))
    .filter((m) => m.plan || m.fact || m.month.startsWith(today.slice(0, 7)));

  const m0 = `${today.slice(0, 7)}-01`;
  const q0 = `${year}-${String(Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  const end = (start: string, months: number) => addDays(addMonths(start, months), -1);
  const templates: [string, string][] = [
    ['Місячний', viewHref(`Місячний звіт · ${MONTHS[Number(today.slice(5, 7)) - 1].toLowerCase()} ${year}`, m0, end(m0, 1), ['summary', 'cats', 'upcoming', 'details'])],
    ['Квартальний', viewHref('Квартальний звіт', q0, end(q0, 3), ['summary', 'cats', 'months', 'events', 'recurring'])],
    ['Річний', viewHref(`Річний звіт ${year}`, from, to, ['summary', 'cats', 'months', 'funding', 'events', 'recurring', 'docs'])],
    ['Для бухгалтерії', viewHref('Звіт для бухгалтерії', m0, end(m0, 1), ['summary', 'details', 'docs', 'attachments'])],
    ['За івентами', viewHref('Звіт за івентами', from, to, ['events', 'funding'])],
    ['За сервісами', viewHref('Звіт за сервісами', from, to, ['recurring', 'upcoming'])],
  ];
  type Arch = { id: string; title: string; kind: string; params: Record<string, unknown>; version: number; created_at: string };
  const archHref = (a: Arch) => {
    const p = a.params as { from?: string; to?: string; s?: string[]; project?: string };
    return viewHref(a.title, p.from ?? from, p.to ?? to, p.s ?? [], { ...(p.project ? { project: p.project } : {}), archive: a.id });
  };

  return (
    <>
      <Top title="Фінансові звіти" sub="Управлінська аналітика та корпоративна звітність">
        <Dlg label="+ Конструктор" title="Конструктор звіту" cls="primary">
          <Constructor from={from} to={to} />
        </Dlg>
      </Top>
      <div className="grid">
        <Metric label="Факт" value={uah(fact)} note={`${year} рік`} />
        <Metric label="Майбутні витрати" value={uah(future)} note="Відкриті витрати й регулярні платежі до кінця року" />
        <Metric label="Документи" value={`${(docs.share * 100).toFixed(1).replace('.', ',')}%`} note={`${uah(docs.withDoc)} з ${uah(docs.total)}`} />
      </div>
      <div className="two">
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>Аналітичний огляд</h2>
          <MonthChart rows={rows} />
        </div>
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>Бібліотека шаблонів</h2>
          {templates.map(([n, href]) => (
            <p key={n}><Link className="kf-btn secondary" href={href}>{n}</Link></p>
          ))}
        </div>
      </div>
      <h2>Готові звіти</h2>
      <div className="grid">
        {READY.map(([n, s]) => (
          <div key={n} className="card rounded-3xl bg-white shadow-card">
            <div className="mark">▤</div>
            <h3 style={{ marginTop: 14 }}>{n}</h3>
            <p>
              {s.length ? (
                <Link className="kf-btn secondary" href={viewHref(n, from, to, s)}>Перегляд</Link>
              ) : (
                <Dlg label="Перегляд" title="Індивідуальний звіт">
                  <Constructor from={from} to={to} title="Індивідуальний звіт" />
                </Dlg>
              )}
            </p>
          </div>
        ))}
      </div>
      <div className="card rounded-3xl bg-white shadow-card">
        <h2>Архів звітів</h2>
        <Table head={['Назва', 'Версія', 'Дата', '']} empty="Архів порожній. Відкрийте звіт і натисніть «Зберегти в архів».">
          {((archive.data ?? []) as Arch[]).map((a) => (
            <tr key={a.id}>
              <td>{a.title}</td>
              <td>{a.version}</td>
              <td className="num">{shortDate(a.created_at.slice(0, 10))}</td>
              <td className="row" style={{ justifyContent: 'flex-end' }}>
                <Link className="kf-btn secondary" href={archHref(a)}>Відкрити</Link>
                <DeleteReportBtn id={a.id} />
              </td>
            </tr>
          ))}
        </Table>
      </div>
    </>
  );
}
