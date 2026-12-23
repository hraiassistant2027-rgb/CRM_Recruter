import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/lib/workspace-server';
import { kyivToday } from '@/lib/vacancy-report';
import { COMP_SOURCE_LABELS, compStatus, debtOf, DOC_TYPE_LABELS, EVENT_STATUS_LABELS, eventSummary, fileExt, FUNDING_LABELS, fundingSign, shortDate, SOURCE_LABELS, uah, type FundingRow } from '@/lib/budget';
import { loadDebts, loadDirections, loadDocuments, loadEvents, loadHub } from '../../load';
import { CompensationForm } from '../../dir';
import { defaultLabel, DocPreview, Metric, StatusTag, Table, Top } from '../../kfui';
import { AddExpense, DeleteFundingBtn, DeleteItemBtn, Dlg, EstimateForm, ExpenseHub, FundingForm, LabelForm, OpenExpense, type ItemMoney } from '../../kf';
import { AddDocCard, ApprovalButtons, ApprovalSummary, DocActions, FactCell, FundingTable } from '../../kfx';

export const metadata: Metadata = { title: 'Фінансовий кабінет заходу' };

const TABS: [string, string][] = [
  ['overview', 'Огляд'],
  ['estimate', 'Кошторис'],
  ['funding', 'Фінансування'],
  ['docs', 'Документи'],
  ['reports', 'Звіти'],
  ['history', 'Історія'],
];

export default async function EventCabinet({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; open?: string }> }) {
  const session = await requirePermission('budget.manage');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { tab: rawTab, open } = await searchParams;
  const tab = TABS.some(([k]) => k === rawTab) ? rawTab! : 'overview';
  const today = kyivToday();
  const supabase = await createClient();
  const [[ev], hub, meta, reports, { current }, docs, log, dirs, debts] = await Promise.all([
    loadEvents([id]),
    loadHub(today, today),
    supabase.from('growth_projects').select('created_at, created_by').eq('id', id).maybeSingle<{ created_at: string; created_by: string | null }>(),
    supabase.from('budget_reports').select('id, version, created_at, created_by').eq('params->>project', id).order('version', { ascending: false }),
    getWorkspaces(),
    loadDocuments({ projectIds: [id] }),
    supabase.rpc('budget_project_history', { p_project: id, p_limit: 300 }),
    tab === 'funding' ? loadDirections() : Promise.resolve([]),
    tab === 'funding' ? loadDebts() : Promise.resolve([]),
  ]);
  if (!ev) notFound();
  const s = eventSummary(ev, today);
  const label = ev.finance_label || defaultLabel(ev.title, current?.code === 'homehub' ? 'HT' : 'KAN');
  const n = (x: string | null) => (x ? hub.names[x] ?? '' : '');
  // Відхилення = План − Факт (позитивне — економія, від’ємне — перевитрата)
  const deviation = Math.round((s.plan - s.fact) * 100) / 100;
  const dev = (plan: number, fact: number) => {
    const d = Math.round((plan - fact) * 100) / 100;
    return d ? <><br /><small className={d > 0 ? 'green' : 'red'} title="Відхилення: план − факт">{d > 0 ? '+' : ''}{uah(d)}</small></> : null;
  };
  const top = ev.items.filter((i) => !i.parent_id).sort((a, b) => a.sort_order - b.sort_order);
  const parents = top.map((i) => ({ id: i.id, name: i.title }));
  const itemOpts = ev.items.map((i) => ({ id: i.id, name: i.parent_id ? `${ev.items.find((p) => p.id === i.parent_id)?.title ?? ''} → ${i.title}` : i.title }));
  const number = new Map<string, string>();
  top.forEach((t, i) => {
    number.set(t.id, `${i + 1}.`);
    ev.items.filter((k) => k.parent_id === t.id).sort((a, b) => a.sort_order - b.sort_order).forEach((k, j) => number.set(k.id, `${i + 1}.${j + 1}`));
  });
  const missing = [
    s.open ? `відкриті витрати ${uah(s.open)}` : '',
    s.docs.missing ? `без документів: ${s.docs.missing}` : '',
    s.fund.left >= 0.01 ? `залишок коштів ${uah(s.fund.left)}` : '',
    s.fund.short <= -0.01 ? `нестача фінансування ${uah(-s.fund.short)}` : '',
    s.owed.length ? `не компенсовано особисті кошти: ${s.owed.length}` : '',
  ].filter(Boolean);
  const history = describeHistory((log.data ?? []) as LogRow[], n, itemOpts, meta.data, reports.data ?? []);
  const expOpts = ev.expenses.map((e) => ({ id: e.id, name: `${shortDate(e.expense_date)} · ${e.title} · ${uah(e.amount)}`, item: e.estimate_item_id, project: e.project_id }));
  const itemName = (x: string | null) => (x ? itemOpts.find((o) => o.id === x)?.name ?? '' : 'Івент загалом');
  // Стан кожного напряму для форми траншу: план, отримано, використано, баланс
  const money: Record<string, ItemMoney> = {};
  for (const r of s.fund.rows) money[r.id ?? 'none'] = { plan: 0, received: r.received, spent: r.spent, balance: r.left + r.short };
  for (const r of s.rows) money[r.item.id] = { ...(money[r.item.id] ?? { received: 0, spent: 0, balance: 0 }), plan: r.plan };
  // Ієрархічний список статей для «+ Транш»: 1. Стаття / 1.1 Підстаття
  const trancheItems = s.rows.map((r) => ({ id: r.item.id, name: `${r.level ? '\u00a0\u00a0\u00a0\u00a0' : ''}${number.get(r.item.id)} ${r.item.title}` }));
  const owed = s.owed.reduce((a, e) => a + debtOf(e), 0);
  // Спершу витрати цього заходу
  const eventDebts = [...debts].sort((a, b) => Number(b.project_id === id) - Number(a.project_id === id));
  const reportHref = `/budget/reports/view?project=${id}&title=${encodeURIComponent(`Фінансовий звіт · ${ev.title}`)}`;

  return (
    <ExpenseHub expenses={ev.expenses} options={hub.options} names={hub.names} canApprove={can(session.permissions, 'budget.approve')} today={today}>
      <Top title={ev.title} sub={`${ev.starts_on ? shortDate(ev.starts_on) : 'дата не вказана'} · ${EVENT_STATUS_LABELS[s.status]}`}>
        <Link className="kf-btn secondary" href="/budget/events">← Усі івенти</Link>
      </Top>
      <nav className="tabs" aria-label="Розділи кабінету">
        {TABS.map(([k, l]) => (
          <Link key={k} href={`/budget/events/${id}${k === 'overview' ? '' : `?tab=${k}`}`} className={tab === k ? 'active' : ''} aria-current={tab === k ? 'page' : undefined}>
            {l}
          </Link>
        ))}
      </nav>

      {tab === 'overview' && (
        <>
          <div className="grid">
            <Metric label="План" value={uah(s.plan)} note={`погоджено статей: ${s.approval.yes} з ${s.approval.total}`} />
            <Metric label="Факт" value={uah(s.fact)} />
            <Metric
              label="Відхилення"
              value={`${deviation > 0 ? '+' : ''}${uah(deviation)}`}
              tone={deviation > 0 ? 'green' : deviation < 0 ? 'red' : undefined}
              note={deviation > 0 ? 'план мінус факт: економія' : deviation < 0 ? 'план мінус факт: перевитрата' : 'план виконано без відхилень'}
            />
            <Metric label="Фінансове закриття" value={s.closed ? 'Закрито' : 'Перевірка'} tone={s.closed ? 'green' : 'amber'} note={s.closed ? 'Усе оплачено й підтверджено' : missing.join(' · ') || 'Захід ще не завершено'} />
          </div>
          <div className="card rounded-3xl bg-white shadow-card">
            <h2>Фінансове резюме</h2>
            <Table head={['Показник', 'Сума']}>
              <tr><td>Отримано</td><td className="num">{uah(s.fund.received)}</td></tr>
              <tr><td>Використано з отриманих коштів</td><td className="num">{uah(s.fund.spent)}</td></tr>
              <tr><td>Невикористано</td><td className="num">{uah(s.fund.left)}</td></tr>
              <tr><td>Нестача фінансування</td><td className={`num ${s.fund.short < 0 ? 'red' : ''}`}>{uah(-s.fund.short)}</td></tr>
              <tr><td>Документально підтверджено</td><td className="num">{uah(s.docs.withDoc)}</td></tr>
              <tr><td>Відкриті витрати (ще не оплачено)</td><td className="num">{uah(s.open)}</td></tr>
            </Table>
          </div>
          <div className="row" style={{ marginTop: 16 }}>
            <Dlg label="Підпис на обкладинці" title="Підпис на обкладинці">
              <LabelForm id={id} label={ev.finance_label ?? label} />
            </Dlg>
            <Link className="kf-btn secondary" href={`/growth-projects/${id}`}>Картка проєкту участі</Link>
          </div>
        </>
      )}

      {tab === 'estimate' && (
        <>
          <div className="card rounded-3xl bg-white shadow-card">
            <div className="spread">
              <h2>Багаторівневий кошторис</h2>
              <Dlg label="+ Стаття" title="Нова стаття">
                <EstimateForm projectId={id} parents={parents} />
              </Dlg>
            </div>
            <Table head={['№ / Стаття', 'План', 'Погоджено', 'Факт', '']} empty="Статей ще немає. Додайте першу кнопкою «+ Стаття».">
              {s.rows.map((r) => {
                const leaf = r.children === 0;
                const over = r.fact > r.plan && r.plan > 0;
                return (
                  <tr key={r.item.id} className={r.level ? 'sub' : ''}>
                    <td>{r.level ? <>{number.get(r.item.id)} {r.item.title}</> : <b>{number.get(r.item.id)} {r.item.title}</b>}{r.item.quantity != null && r.item.unit_price != null && <small> · {r.item.quantity} × {uah(r.item.unit_price)}</small>}</td>
                    <td className="num">{r.level ? <small>{uah(r.plan)}</small> : uah(r.plan)}</td>
                    <td className="center">{leaf ? <ApprovalButtons id={r.item.id} value={r.item.approval ?? 'pending'} canApprove={can(session.permissions, 'budget.approve')} /> : <ApprovalSummary a={r.approval} />}</td>
                    <td className="num">{leaf ? <FactCell itemId={r.item.id} fact={r.fact} today={today} over={over} /> : <span className={over ? 'red' : ''} title="Сума підпунктів">{uah(r.fact)}</span>}{dev(r.plan, r.fact)}</td>
                    <td className="row" style={{ justifyContent: 'flex-end' }}>
                      <Dlg label="✎" title={`Стаття · ${r.item.title}`} hint="Змінити статтю">
                        <EstimateForm projectId={id} parents={parents} item={r.item} />
                      </Dlg>
                      <DeleteItemBtn id={r.item.id} projectId={id} title={r.item.title} hasKids={r.children > 0} />
                    </td>
                  </tr>
                );
              })}
              {s.unassigned > 0 && (
                <tr><td><i>Без статті</i></td><td /><td /><td className="num">{uah(s.unassigned)}</td><td /></tr>
              )}
              {(s.rows.length > 0 || s.unassigned > 0) && (
                <tr><td><b>Разом</b></td><td className="num"><b>{uah(s.plan)}</b></td><td className="center"><ApprovalSummary a={s.approval} total /></td><td className="num"><b>{uah(s.fact)}</b>{dev(s.plan, s.fact)}</td><td /></tr>
              )}
            </Table>
            <p className="muted">«Погоджено» — рішення керівника по кінцевих статтях (✓ / ✕, повторне натискання повертає «Очікує погодження»). План і факт від рішення не змінюються; ✓ означає, що розрахунки за статтею завершено — тоді її невикористані отримані кошти можна перерозподілити. Під фактом — відхилення (план − факт): зелене — економія, червоне — перевитрата. «Факт» кінцевої статті можна змінити клацанням — сума піде у витрату в реєстрі.</p>
          </div>
          <div className="card rounded-3xl bg-white shadow-card" style={{ marginTop: 16 }}>
            <div className="spread">
              <h2>Витрати заходу</h2>
              <AddExpense preset={{ project_id: id }} cls="secondary" />
            </div>
            <Table head={['Дата', 'Витрата / стаття', 'Сума', 'Статус', 'Джерело', '']} empty="Витрат ще немає">
              {ev.expenses.map((e) => (
                <tr key={e.id}>
                  <td className="num">{e.expense_date}</td>
                  <td><b>{e.title}</b><br /><small>{e.estimate_item_id ? itemOpts.find((o) => o.id === e.estimate_item_id)?.name : 'без статті'}</small></td>
                  <td className="num">{uah(e.amount)}</td>
                  <td><StatusTag status={e.status} /></td>
                  <td>{SOURCE_LABELS[e.funding_source]}{e.funding_source === 'personal' && e.status === 'paid' && <><br /><small className={debtOf(e) > 0 ? 'red' : ''}>{compStatus(e)}{debtOf(e) > 0 ? ` · борг ${uah(debtOf(e))}` : ''}</small></>}</td>
                  <td><OpenExpense id={e.id} /></td>
                </tr>
              ))}
            </Table>
          </div>
        </>
      )}

      {tab === 'funding' && (
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>Цільове фінансування та транші</h2>
          {s.fund.rows.length ? (
            <FundingTable rows={s.fund.rows as FundingRow[]} totals={s.fund} open={open} />
          ) : (
            <p>Надходжень поки немає</p>
          )}
          {s.owed.length > 0 && (
            <div className="info-box" style={{ margin: '12px 0' }}>
              <b>Борг співробітникам: {uah(owed)}</b> · {s.owed.length} витрат з особистих коштів. Компенсація з отриманих коштів входить у «Використано»; компенсація напряму від компанії зменшує лише борг.
            </div>
          )}
          <p className="row">
            <Dlg label="+ Транш" title="Транш">
              <FundingForm kind="income" projectId={id} items={trancheItems} today={today} info={money} />
            </Dlg>
            <Dlg label="Повернення" title="Повернення">
              <FundingForm kind="refund" projectId={id} items={trancheItems} today={today} info={money} />
            </Dlg>
            <Dlg label="Компенсація" title="Компенсація співробітнику">
              <CompensationForm dirs={dirs} debts={eventDebts} people={hub.options.people ?? []} today={today} presetDir={`event:${id}`} />
            </Dlg>
          </p>
          <p className="muted">Баланс = отримано − використано − повернено ± перерозподіл. Залишок — додатний баланс, нестача — від’ємний. «Використано» — оплачені витрати з джерелом «Отримані кошти» та компенсації співробітникам з отриманих коштів; рахується по конкретній статті чи підстатті.</p>
          {ev.funding.length > 0 && (
            <>
              <h3 style={{ marginTop: 18 }}>Рух коштів</h3>
              <Table head={['Дата', 'Операція', 'Сума', 'Стаття', 'Від кого / кому / коментар', '']}>
                {[...ev.funding].sort((a, b) => a.received_on.localeCompare(b.received_on)).map((f) => (
                  <tr key={f.id}>
                    <td className="num">{shortDate(f.received_on)}</td>
                    <td>
                      {FUNDING_LABELS[f.kind]}
                      {f.kind === 'transfer' && <><br /><small>внутрішній рух коштів</small></>}
                      {f.kind === 'compensation' && f.comp_source && <><br /><small>{COMP_SOURCE_LABELS[f.comp_source]}</small></>}
                    </td>
                    <td className={`num ${fundingSign(f) < 0 || (f.kind === 'compensation' && f.comp_source === 'received') ? 'red' : ''}`}>
                      {f.kind === 'compensation' ? (f.comp_source === 'received' ? uah(-f.amount) : <>{uah(f.amount)}<br /><small>не з балансу</small></>) : uah(fundingSign(f))}
                    </td>
                    <td>{f.estimate_item_id ? itemOpts.find((o) => o.id === f.estimate_item_id)?.name : '—'}</td>
                    <td>
                      {f.kind === 'compensation' && (
                        <>
                          Кому: <b>{f.recipient || '—'}</b>
                          {f.expense_id && <> · за «{ev.expenses.find((e) => e.id === f.expense_id)?.title ?? 'витрату'}»</>}
                          <br />
                        </>
                      )}
                      {[f.source && (f.kind === 'compensation' ? `від: ${f.source}` : f.source), f.comment].filter(Boolean).join(' · ')}
                    </td>
                    <td><DeleteFundingBtn id={f.id} projectId={id} /></td>
                  </tr>
                ))}
              </Table>
            </>
          )}
        </div>
      )}

      {tab === 'docs' && (
        <>
          {!docs.length && <p className="muted">Документів поки немає. Додайте чек, рахунок, договір або інший документ заходу.</p>}
          <div className="grid">
            {docs.map((d) => (
              <div key={d.id} className="card rounded-3xl bg-white shadow-card">
                <DocPreview id={d.id} mime={d.mime_type} title={d.title} date={shortDate(d.doc_date)} kind={DOC_TYPE_LABELS[d.doc_type]} src={`/api/budget-doc/${d.id}?inline=1`} />
                <h3 style={{ marginTop: 14 }}>{d.title}</h3>
                <div className="doc-meta">
                  {DOC_TYPE_LABELS[d.doc_type]} · {fileExt(d.file_name)} · {d.doc_date ? shortDate(d.doc_date) : shortDate(d.created_at.slice(0, 10))}
                  <br />Стаття: {itemName(d.estimate_item_id)}
                  {d.expense_id && <><br />Витрата: {ev.expenses.find((e) => e.id === d.expense_id)?.title ?? '—'}</>}
                </div>
                <DocActions doc={d} items={itemOpts} expenses={expOpts} today={today} extra={d.expense_id ? <OpenExpense id={d.expense_id} label="До витрати" small /> : null} />
              </div>
            ))}
            <AddDocCard projectId={id} items={itemOpts} expenses={expOpts} today={today} />
          </div>
        </>
      )}

      {tab === 'reports' && (
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>Фінансовий звіт заходу</h2>
          <Link className="kf-btn primary bg-accent text-on-accent" href={reportHref}>Попередній перегляд</Link>
          <p>Корпоративний шаблон · {reports.data?.length ? `в архіві версій: ${reports.data.length}` : 'ще не збережено в архів'}</p>
        </div>
      )}

      {tab === 'history' && (
        <div className="card rounded-3xl bg-white shadow-card">
          <h2>Історія проєкту</h2>
          {history.length ? (
            <Table head={['Коли', 'Хто', 'Що змінилося']}>
              {history.map((h, i) => (
                <tr key={i}>
                  <td className="num">{h.at}</td>
                  <td>{h.who}</td>
                  <td>{h.text}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="muted">Змін ще не було.</p>
          )}
        </div>
      )}
    </ExpenseHub>
  );
}

// ---------------------------------------------------------------------
// Історія з журналу дій: хто, коли і що змінив у бюджеті заходу
// ---------------------------------------------------------------------
type LogRow = { at: string; actor_id: string | null; action: string; entity: string; entity_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null };
const ENTITY: Record<string, string> = { budget_expenses: 'Витрата', budget_funding: 'Фінансування', budget_estimate_items: 'Стаття кошторису', budget_documents: 'Документ', growth_projects: 'Картка заходу' };
const FIELD: Record<string, string> = {
  title: 'назва', amount: 'сума', planned: 'план', status: 'статус', approval: 'погодження', expense_date: 'дата', funding_source: 'джерело',
  estimate_item_id: 'стаття', compensated_at: 'компенсація', recipient: 'кому компенсовано', comp_source: 'джерело компенсації', paid_by: 'хто оплатив', transfer_id: 'операція перерозподілу', doc_type: 'тип', doc_date: 'дата документа', expense_id: 'витрата', comment: 'коментар',
  approved_amount: 'погоджена сума', cover_path: 'обкладинка', finance_label: 'підпис обкладинки', received_on: 'дата', quantity: 'кількість', unit_price: 'ціна', kind: 'операція',
};
const APPROVAL: Record<string, string> = { pending: 'очікує', approved: 'погоджено', rejected: 'не погоджено' };
const STATUS: Record<string, string> = { planned: 'заплановано', pending: 'на погодженні', approved: 'погоджено', rework: 'на доопрацюванні', paid: 'оплачено', rejected: 'відхилено' };

function describeHistory(
  log: LogRow[],
  n: (x: string | null) => string,
  items: { id: string; name: string }[],
  meta: { created_at: string; created_by: string | null } | null,
  reports: { version: number; created_at: string; created_by?: string | null }[],
) {
  const fmt = (k: string, v: unknown) => {
    if (v == null || v === '') return '—';
    if (k === 'amount' || k === 'planned' || k === 'approved_amount' || k === 'unit_price') return uah(Number(v));
    if (k === 'approval') return APPROVAL[String(v)] ?? String(v);
    if (k === 'status') return STATUS[String(v)] ?? String(v);
    if (k === 'funding_source') return SOURCE_LABELS[v as keyof typeof SOURCE_LABELS] ?? String(v);
    if (k === 'doc_type') return DOC_TYPE_LABELS[v as keyof typeof DOC_TYPE_LABELS] ?? String(v);
    if (k === 'kind') return FUNDING_LABELS[v as keyof typeof FUNDING_LABELS] ?? String(v);
    if (k === 'estimate_item_id') return items.find((i) => i.id === v)?.name ?? 'інша стаття';
    if (k === 'cover_path') return 'фото';
    if (k === 'expense_id') return 'прив’язано';
    if (/^\d{4}-\d{2}-\d{2}/.test(String(v))) return shortDate(String(v).slice(0, 10));
    return String(v).slice(0, 80);
  };
  const time = (at: string) => {
    const d = new Date(at);
    const k = new Intl.DateTimeFormat('uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
    return k.replace(',', '');
  };
  const rows: { sort: string; at: string; who: string; text: string }[] = [];
  for (const l of log) {
    const label = ENTITY[l.entity] ?? l.entity;
    const name = String((l.after ?? l.before)?.title ?? (l.after ?? l.before)?.source ?? '');
    let text = '';
    if (l.action === 'insert') {
      const amt = l.after?.amount ?? l.after?.planned;
      text = `Додано: ${label.toLowerCase()}${name ? ` «${name}»` : ''}${amt != null ? ` · ${fmt('amount', amt)}` : ''}`;
      if (l.entity === 'growth_projects') text = 'Створено картку заходу';
    } else if (l.action === 'delete') {
      text = `Видалено: ${label.toLowerCase()}${name ? ` «${name}»` : ''}`;
    } else {
      const changes = Object.keys(FIELD)
        .filter((k) => JSON.stringify(l.before?.[k] ?? null) !== JSON.stringify(l.after?.[k] ?? null))
        .map((k) => (k === 'cover_path' ? (l.after?.[k] ? (l.before?.[k] ? 'обкладинку замінено' : 'додано обкладинку') : 'обкладинку видалено') : `${FIELD[k]}: ${fmt(k, l.before?.[k])} → ${fmt(k, l.after?.[k])}`));
      if (!changes.length) continue;
      text = `${label}${name ? ` «${name}»` : ''} · ${changes.join('; ')}`;
    }
    rows.push({ sort: l.at, at: time(l.at), who: n(l.actor_id) || '—', text });
  }
  // Записи до підключення журналу: створення заходу і архів звітів
  if (meta && !log.some((l) => l.entity === 'growth_projects' && l.action === 'insert')) rows.push({ sort: meta.created_at, at: time(meta.created_at), who: n(meta.created_by) || '—', text: 'Створено картку заходу' });
  for (const r of reports) rows.push({ sort: r.created_at, at: time(r.created_at), who: n(r.created_by ?? null) || '—', text: `Звіт заходу збережено в архів · версія ${r.version}` });
  return rows.sort((a, b) => b.sort.localeCompare(a.sort));
}
