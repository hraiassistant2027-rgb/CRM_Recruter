import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { getWorkspaces } from '@/lib/workspace-server';
import { kyivToday } from '@/lib/vacancy-report';
import { EVENT_STATUS_LABELS, eventSummary, FUNDING_LABELS, fundingSign, shortDate, STATUS_LABELS, uah } from '@/lib/budget';
import { loadEvents, loadHub } from '../../load';
import { defaultLabel, DocPreview, Metric, StatusTag, Table, Top } from '../../kfui';
import { AddExpense, DeleteFundingBtn, DeleteItemBtn, Dlg, EstimateForm, ExpenseHub, FundingForm, LabelForm, OpenExpense } from '../../kf';

export const metadata: Metadata = { title: 'Фінансовий кабінет заходу' };

const TABS: [string, string][] = [
  ['overview', 'Огляд'],
  ['estimate', 'Кошторис'],
  ['funding', 'Фінансування'],
  ['docs', 'Документи'],
  ['reports', 'Звіти'],
  ['history', 'Історія'],
];

export default async function EventCabinet({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const session = await requirePermission('budget.manage');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { tab: rawTab } = await searchParams;
  const tab = TABS.some(([k]) => k === rawTab) ? rawTab! : 'overview';
  const today = kyivToday();
  const supabase = await createClient();
  const [[ev], hub, meta, reports, { current }] = await Promise.all([
    loadEvents([id]),
    loadHub(today, today),
    supabase.from('growth_projects').select('created_at, created_by').eq('id', id).maybeSingle<{ created_at: string; created_by: string | null }>(),
    supabase.from('budget_reports').select('id, version, created_at').eq('params->>project', id).order('version', { ascending: false }),
    getWorkspaces(),
  ]);
  if (!ev) notFound();
  const s = eventSummary(ev, today);
  const label = ev.finance_label || defaultLabel(ev.title, current?.code === 'homehub' ? 'HT' : 'KAN');
  const n = (x: string | null) => (x ? hub.names[x] ?? '' : '');
  const top = ev.items.filter((i) => !i.parent_id).sort((a, b) => a.sort_order - b.sort_order);
  const parents = top.map((i) => ({ id: i.id, name: i.title }));
  const itemOpts = ev.items.map((i) => ({ id: i.id, name: i.parent_id ? `${ev.items.find((p) => p.id === i.parent_id)?.title ?? ''} → ${i.title}` : i.title }));
  const number = new Map<string, string>();
  top.forEach((t, i) => {
    number.set(t.id, `${i + 1}.`);
    ev.items.filter((k) => k.parent_id === t.id).sort((a, b) => a.sort_order - b.sort_order).forEach((k, j) => number.set(k.id, `${i + 1}.${j + 1}`));
  });
  const docs = ev.expenses.filter((e) => e.file_name);
  const deviation = s.fact - s.plan;
  const missing = [
    s.open ? `відкриті витрати ${uah(s.open)}` : '',
    s.docs.missing ? `без документів: ${s.docs.missing}` : '',
    Math.abs(s.fund.left) >= 0.01 ? `залишок коштів ${uah(s.fund.left)}` : '',
  ].filter(Boolean);
  const history = [
    ...(meta.data ? [{ at: meta.data.created_at.slice(0, 10), text: `Створено картку заходу${meta.data.created_by ? ` · ${n(meta.data.created_by)}` : ''}` }] : []),
    ...ev.expenses.flatMap((e) => [
      { at: (e.created_at ?? e.expense_date).slice(0, 10), text: `Додано витрату «${e.title}» · ${uah(e.amount)}${e.created_by ? ` · ${n(e.created_by)}` : ''}` },
      ...(e.approved_at ? [{ at: e.approved_at.slice(0, 10), text: `${STATUS_LABELS[e.status === 'paid' ? 'approved' : e.status]} · «${e.title}»${e.approved_by ? ` · ${n(e.approved_by)}` : ''}` }] : []),
      ...(e.status === 'paid' ? [{ at: e.expense_date, text: `Оплачено «${e.title}» · ${uah(e.amount)}` }] : []),
    ]),
    ...ev.funding.map((f) => ({ at: f.received_on, text: `${FUNDING_LABELS[f.kind]} · ${uah(fundingSign(f))}${f.source ? ` · ${f.source}` : ''}` })),
    ...(reports.data ?? []).map((r: { version: number; created_at: string }) => ({ at: r.created_at.slice(0, 10), text: `Звіт заходу збережено в архів · версія ${r.version}` })),
  ].sort((a, b) => b.at.localeCompare(a.at));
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
            <Metric label="Погоджено" value={uah(s.plan)} />
            <Metric label="Факт" value={uah(s.fact)} />
            <Metric label="Відхилення" value={uah(deviation)} tone={deviation > 0 ? 'red' : deviation < 0 ? 'green' : undefined} note={deviation > 0 ? 'перевищено план' : deviation < 0 ? 'економія' : ''} />
            <Metric label="Фінансове закриття" value={s.closed ? 'Закрито' : 'Перевірка'} tone={s.closed ? 'green' : 'amber'} note={s.closed ? 'Усе оплачено й підтверджено' : missing.join(' · ') || 'Захід ще не завершено'} />
          </div>
          <div className="card">
            <h2>Фінансове резюме</h2>
            <Table head={['Показник', 'Сума']}>
              <tr><td>Отримано</td><td className="num">{uah(s.fund.received)}</td></tr>
              <tr><td>Використано з отриманих коштів</td><td className="num">{uah(s.fund.spent)}</td></tr>
              <tr><td>Невикористано</td><td className="num">{uah(s.fund.left)}</td></tr>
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
          <div className="card">
            <div className="spread">
              <h2>Багаторівневий кошторис</h2>
              <Dlg label="+ Стаття" title="Нова стаття">
                <EstimateForm projectId={id} parents={parents} />
              </Dlg>
            </div>
            <Table head={['№ / Стаття', 'План / погоджено', 'Факт', '']} empty="Статей ще немає. Додайте першу кнопкою «+ Стаття».">
              {s.rows.map((r) => (
                <tr key={r.item.id} className={r.level ? 'sub' : ''}>
                  <td>{r.level ? <>{number.get(r.item.id)} {r.item.title}</> : <b>{number.get(r.item.id)} {r.item.title}</b>}{r.item.quantity != null && r.item.unit_price != null && <small> · {r.item.quantity} × {uah(r.item.unit_price)}</small>}</td>
                  <td className="num">{r.level ? (r.plan ? <small>{uah(r.plan)}</small> : '') : uah(r.plan)}</td>
                  <td className={`num ${r.fact > r.plan && r.plan ? 'red' : ''}`}>{uah(r.fact)}</td>
                  <td className="row" style={{ justifyContent: 'flex-end' }}>
                    <Dlg label="✎" title={`Стаття · ${r.item.title}`} hint="Змінити статтю">
                      <EstimateForm projectId={id} parents={parents} item={r.item} />
                    </Dlg>
                    <DeleteItemBtn id={r.item.id} projectId={id} title={r.item.title} hasKids={r.children > 0} />
                  </td>
                </tr>
              ))}
              {s.unassigned > 0 && (
                <tr><td><i>Без статті</i></td><td /><td className="num">{uah(s.unassigned)}</td><td /></tr>
              )}
              {(s.rows.length > 0 || s.unassigned > 0) && (
                <tr><td><b>Разом</b></td><td className="num"><b>{uah(s.plan)}</b></td><td className="num"><b>{uah(s.fact)}</b></td><td /></tr>
              )}
            </Table>
          </div>
          <div className="card" style={{ marginTop: 16 }}>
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
                  <td>{e.funding_source === 'received' ? 'Отримані кошти' : 'Пряма оплата'}</td>
                  <td><OpenExpense id={e.id} /></td>
                </tr>
              ))}
            </Table>
          </div>
        </>
      )}

      {tab === 'funding' && (
        <div className="card">
          <h2>Цільове фінансування та транші</h2>
          {s.fund.rows.length ? (
            <Table head={['Напрям', 'Отримано', 'Використано', 'Залишок']}>
              {s.fund.rows.map((r) => (
                <tr key={r.id ?? 'none'}>
                  <td>{r.title}</td>
                  <td className="num">{uah(r.received)}</td>
                  <td className="num">{uah(r.spent)}</td>
                  <td className={`num ${r.left < 0 ? 'red' : ''}`}>{uah(r.left)}</td>
                </tr>
              ))}
              <tr>
                <td><b>Разом</b></td>
                <td className="num"><b>{uah(s.fund.received)}</b></td>
                <td className="num"><b>{uah(s.fund.spent)}</b></td>
                <td className="num"><b>{uah(s.fund.left)}</b></td>
              </tr>
            </Table>
          ) : (
            <p>Надходжень поки немає</p>
          )}
          <p className="row">
            <Dlg label="+ Транш" title="Транш">
              <FundingForm kind="income" projects={[]} projectId={id} items={itemOpts} today={today} />
            </Dlg>
            <Dlg label="Повернення" title="Повернення">
              <FundingForm kind="refund" projects={[]} projectId={id} items={itemOpts} today={today} />
            </Dlg>
            <Dlg label="Компенсація" title="Компенсація">
              <FundingForm kind="compensation" projects={[]} projectId={id} items={itemOpts} today={today} />
            </Dlg>
          </p>
          <p className="muted">«Використано» — оплачені витрати заходу з джерелом «Отримані кошти».</p>
          {ev.funding.length > 0 && (
            <>
              <h3 style={{ marginTop: 18 }}>Рух коштів</h3>
              <Table head={['Дата', 'Операція', 'Сума', 'Стаття', 'Від кого / коментар', '']}>
                {[...ev.funding].sort((a, b) => a.received_on.localeCompare(b.received_on)).map((f) => (
                  <tr key={f.id}>
                    <td className="num">{f.received_on}</td>
                    <td>{FUNDING_LABELS[f.kind]}</td>
                    <td className={`num ${fundingSign(f) < 0 ? 'red' : ''}`}>{uah(fundingSign(f))}</td>
                    <td>{f.estimate_item_id ? itemOpts.find((o) => o.id === f.estimate_item_id)?.name : '—'}</td>
                    <td>{[f.source, f.comment].filter(Boolean).join(' · ')}</td>
                    <td><DeleteFundingBtn id={f.id} projectId={id} /></td>
                  </tr>
                ))}
              </Table>
            </>
          )}
        </div>
      )}

      {tab === 'docs' && (
        <div className="grid">
          {docs.length ? docs.map((d) => (
            <div key={d.id} className="card">
              <DocPreview id={d.id} mime={d.mime_type} title={d.title} date={d.expense_date} amount={d.amount} kind={d.number ? `Рахунок № ${d.number}` : 'Документ'} />
              <h3 style={{ marginTop: 14 }}>{d.title}</h3>
              <small>{ev.title} · {d.expense_date}</small>
              <p className="row">
                <a className="kf-btn secondary" href={`/api/budget-file/${d.id}`}>Завантажити</a>
                <OpenExpense id={d.id} label="До витрати" />
              </p>
            </div>
          )) : <div className="card">Документів поки немає. Додайте чек або рахунок у картці витрати.</div>}
        </div>
      )}

      {tab === 'reports' && (
        <div className="card">
          <h2>Фінансовий звіт заходу</h2>
          <Link className="kf-btn primary" href={reportHref}>Попередній перегляд</Link>
          <p>Корпоративний шаблон · {reports.data?.length ? `в архіві версій: ${reports.data.length}` : 'ще не збережено в архів'}</p>
        </div>
      )}

      {tab === 'history' && (
        <div className="card">
          <h2>Історія проєкту</h2>
          {history.map((h, i) => (
            <p key={i}>{h.at} · {h.text}</p>
          ))}
        </div>
      )}
    </ExpenseHub>
  );
}
