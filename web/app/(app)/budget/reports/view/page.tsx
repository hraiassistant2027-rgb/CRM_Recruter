import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import {
  byCategory,
  DOC_TYPE_LABELS,
  byMonth,
  documentCoverage,
  eventSummary,
  compUsesReceived,
  FUNDING_LABELS,
  fundingSign,
  isOpen,
  MONTHS,
  occurrences,
  PERIOD_LABELS,
  pct,
  shortDate,
  SOURCE_LABELS,
  STATUS_LABELS,
  uah,
  yearlyCost,
  type Funding,
} from '@/lib/budget';
import { loadDocuments, loadEvents, loadHub } from '../../load';
import { Top } from '../../kfui';
import { PaperActions } from '../../kf';
import { REPORT_SECTIONS } from '../shared';

export const metadata: Metadata = { title: 'Попередній перегляд звіту' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ALL = REPORT_SECTIONS.map(([k]) => k);

function T({ head, rows, empty = 'Даних немає' }: { head: string[]; rows: (string | number)[][]; empty?: string }) {
  return (
    <table>
      <thead>
        <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
      </thead>
      <tbody>
        {rows.length ? rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
        )) : (
          <tr><td colSpan={head.length}>{empty}</td></tr>
        )}
      </tbody>
    </table>
  );
}

export default async function ReportView({ searchParams }: { searchParams: Promise<SP> }) {
  await requirePermission('budget.manage');
  const sp = await searchParams;
  const today = kyivToday();
  const year = today.slice(0, 4);
  const from = DATE.test(one(sp, 'from')) ? one(sp, 'from') : `${year}-01-01`;
  const to = DATE.test(one(sp, 'to')) && one(sp, 'to') >= from ? one(sp, 'to') : `${year}-12-31`;
  const project = /^[0-9a-f-]{36}$/i.test(one(sp, 'project')) ? one(sp, 'project') : '';
  const picked = Array.isArray(sp.s) ? sp.s : sp.s ? [sp.s] : [];
  const show = new Set(picked.filter((s) => ALL.includes(s)));
  if (!show.size) ALL.forEach((k) => show.add(k));
  const title = one(sp, 'title').slice(0, 200) || 'Фінансовий звіт HR';
  const format = one(sp, 'format');
  const params = JSON.stringify(project ? { project } : { from, to, s: [...show] });
  const H = ({ children }: { children: React.ReactNode }) => <h3 style={{ marginTop: 22 }}>{children}</h3>;

  // Архівна версія: показуємо знімок, збережений у момент архівування (без нових даних)
  const archiveId = /^[0-9a-f-]{36}$/i.test(one(sp, 'archive')) ? one(sp, 'archive') : '';
  if (archiveId) {
    const supabase = await createClient();
    const { data: arch } = await supabase.from('budget_reports').select('title, version, created_at, snapshot').eq('id', archiveId).maybeSingle<{ title: string; version: number; created_at: string; snapshot: string | null }>();
    if (arch?.snapshot) {
      return (
        <>
          <Top title="Архів звітів" sub={`${arch.title} · версія ${arch.version} · збережено ${shortDate(arch.created_at.slice(0, 10))}`}>
            <Link className="kf-btn secondary" href="/budget/reports">← До звітів</Link>
          </Top>
          <PaperActions word={format === 'doc'} />
          <div dangerouslySetInnerHTML={{ __html: arch.snapshot }} />
        </>
      );
    }
  }

  // Звіт заходу: кошторис, фінансування, витрати, документи
  if (project) {
    const [[ev], evDocs] = await Promise.all([loadEvents([project]), loadDocuments({ projectIds: [project] })]);
    if (!ev) return <p className="err-note" style={{ marginTop: 20 }}>Захід не знайдено.</p>;
    const s = eventSummary(ev, today);
    return (
      <>
        <Top title="Попередній перегляд" sub={ev.title}>
          <Link className="kf-btn secondary" href={`/budget/events/${project}?tab=reports`}>← До кабінету</Link>
        </Top>
        <PaperActions word={format === 'doc'} archive={{ title, kind: 'event', params }} />
        <div className="paper" id="printpaper">
          <div className="paper-head">
            <b>◇ KAN Development</b>
            <h2>{title}</h2>
            HR-департамент · {ev.starts_on ? shortDate(ev.starts_on) : ''} · сформовано {shortDate(today)}
          </div>
          <H>Фінансове резюме</H>
          <T
            head={['Показник', 'Сума']}
            rows={[
              ['План', uah(s.plan)],
              ['Факт', uah(s.fact)],
              ['Відхилення (план − факт)', `${s.plan - s.fact > 0 ? '+' : ''}${uah(s.plan - s.fact)}`],
              ['Отримано', uah(s.fund.received)],
              ['Використано з отриманих коштів', uah(s.fund.spent)],
              ['Невикористано', uah(s.fund.left)],
              ['Документально підтверджено', uah(s.docs.withDoc)],
            ]}
          />
          <H>Кошторис</H>
          <T
            head={['№ / Стаття', 'План', 'Факт']}
            rows={[
              ...s.rows.map((r) => [r.level ? `　${r.item.title}` : r.item.title, r.level ? '' : uah(r.plan), uah(r.fact)]),
              ...(s.unassigned ? [['Без статті', '', uah(s.unassigned)]] : []),
              ['Разом', uah(s.plan), uah(s.fact)],
            ]}
          />
          {s.fund.rows.length > 0 && (
            <>
              <H>Цільове фінансування</H>
              <T head={['Напрям', 'Отримано', 'Використано', 'Залишок', 'Нестача фінансування']} rows={[...s.fund.rows.map((r) => [r.title, uah(r.received), uah(r.spent), uah(r.left), uah(-r.short)]), ['Разом', uah(s.fund.received), uah(s.fund.spent), uah(s.fund.left), uah(-s.fund.short)]]} />
            </>
          )}
          <H>Витрати</H>
          <T head={['Дата', 'Витрата', 'Статус', 'Джерело', 'Сума']} rows={ev.expenses.map((e) => [shortDate(e.expense_date), e.title, STATUS_LABELS[e.status], SOURCE_LABELS[e.funding_source], uah(e.amount)])} />
          <H>Документи</H>
          <T head={['Документ', 'Тип', 'Дата', 'Витрата']} rows={evDocs.map((d) => [d.title, DOC_TYPE_LABELS[d.doc_type], shortDate(d.doc_date), d.expense_id ? (ev.expenses.find((e) => e.id === d.expense_id)?.title ?? '') : '—'])} empty="Документів немає" />
          <p className="muted">Підготовлено в CRM KAN Talent з кошторису, фінансування й реєстру витрат заходу.</p>
        </div>
      </>
    );
  }

  const supabase = await createClient();
  const [{ data, names }, events, fundRes] = await Promise.all([
    loadHub(from, to),
    show.has('events') ? loadEvents() : Promise.resolve([]),
    show.has('funding') || show.has('summary')
      ? supabase.from('budget_funding').select('id, project_id, estimate_item_id, kind, amount, received_on, source, comment, recurring_id, category_id, recipient, comp_source').gte('received_on', from).lte('received_on', to).order('received_on').limit(5000)
      : Promise.resolve({ data: [] }),
  ]);
  const cats = byCategory(data.categories, data.plans, data.expenses, from, to);
  const plan = cats.reduce((a, r) => a + r.plan, 0);
  const fact = cats.reduce((a, r) => a + r.fact, 0);
  const open = cats.reduce((a, r) => a + r.open, 0);
  const docs = documentCoverage(data.expenses);
  const funding = ((fundRes.data ?? []) as Funding[]).map((f) => ({ ...f, amount: Number(f.amount) }));
  const fundNet = funding.reduce((a, f) => a + fundingSign(f), 0);
  const usedReceived =
    data.expenses.filter((e) => e.status === 'paid' && e.funding_source === 'received').reduce((a, e) => a + e.amount, 0) +
    funding.filter(compUsesReceived).reduce((a, f) => a + f.amount, 0);
  const recName = new Map(data.recurring.map((r) => [r.id, r.name]));
  const fundDir = (f: Funding) => (f.recurring_id ? recName.get(f.recurring_id) ?? 'Регулярний платіж' : f.category_id ? n(f.category_id) : f.project_id ? n(f.project_id) : 'Загальні витрати');
  const fundOp = (f: Funding) => (f.kind === 'transfer' ? 'Перерозподіл (внутрішній рух)' : f.kind === 'compensation' ? `${FUNDING_LABELS.compensation}${f.recipient ? `: ${f.recipient}` : ''}` : FUNDING_LABELS[f.kind]);
  const fundSum = (f: Funding) => (f.kind === 'compensation' ? (f.comp_source === 'received' ? uah(-f.amount) : `${uah(f.amount)} (напряму, не з балансу)`) : uah(fundingSign(f)));
  const months = [...new Set([from.slice(0, 4), to.slice(0, 4)])]
    .flatMap((y) => byMonth(Number(y), data.plans, data.expenses))
    .filter((m) => m.month >= from.slice(0, 8) + '01' && m.month <= to);
  const evs = events.map((e) => ({ e, s: eventSummary(e, today) })).filter(({ e }) => !e.starts_on || (e.starts_on >= from && e.starts_on <= to));
  const horizon = addDays(today, 60);
  const upcoming = [
    ...data.expenses.filter(isOpen).map((e) => ({ date: e.expense_date, title: e.title, amount: e.amount, note: STATUS_LABELS[e.status] })),
    ...data.recurring.flatMap((r) => occurrences(r, today, horizon).map((d) => ({ date: d, title: r.name, amount: r.amount, note: 'регулярний' }))),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const n = (id: string | null) => (id ? names[id] ?? '' : 'Загальні витрати');

  return (
    <>
      <Top title="Попередній перегляд" sub={`${shortDate(from)} — ${shortDate(to)}`}>
        <Link className="kf-btn secondary" href="/budget/reports">← Усі звіти</Link>
      </Top>
      <PaperActions word={format === 'doc'} archive={{ title, kind: 'period', params }} />
      <div className="paper" id="printpaper">
        <div className="paper-head">
          <b>◇ KAN Development</b>
          <h2>{title}</h2>
          HR-департамент · {shortDate(from)} – {shortDate(to)} · сформовано {shortDate(today)}
        </div>
        {show.has('summary') && (
          <>
            <H>Фінансове резюме</H>
            <T
              head={['Показник', 'Сума']}
              rows={[
                ['План (бюджет)', uah(plan)],
                ['Фактичні витрати', `${uah(fact)}${plan ? ` · ${pct(fact / plan)} плану` : ''}`],
                ['Заплановано до оплати', uah(open)],
                ['Залишок бюджету', uah(plan - fact - open)],
                ['Отримане фінансування', uah(fundNet)],
                ['Залишок отриманих коштів', uah(fundNet - usedReceived)],
              ]}
            />
          </>
        )}
        {show.has('cats') && (
          <>
            <H>Категорії</H>
            <T head={['Категорія', 'План', 'Факт', 'Частка', 'Заплановано']} rows={cats.map((r) => [r.category.name, uah(r.plan), uah(r.fact), pct(r.share), r.open ? uah(r.open) : '—'])} />
          </>
        )}
        {show.has('months') && (
          <>
            <H>План / факт</H>
            <T head={['Місяць', 'План', 'Факт', 'Заплановано', 'Різниця']} rows={months.map((m) => [`${MONTHS[Number(m.month.slice(5, 7)) - 1]} ${m.month.slice(0, 4)}`, uah(m.plan), uah(m.fact), m.open ? uah(m.open) : '—', m.plan ? uah(m.fact - m.plan) : '—'])} />
          </>
        )}
        {show.has('funding') && (
          <>
            <H>Рух отриманих коштів</H>
            <T head={['Дата', 'Операція', 'Напрям', 'Сума', 'Від кого / коментар']} rows={funding.map((f) => [shortDate(f.received_on), fundOp(f), fundDir(f), fundSum(f), [f.source, f.comment].filter(Boolean).join(' · ')])} empty="Надходжень у періоді немає" />
            <p>Отримано разом: <b>{uah(fundNet)}</b> · використано з отриманих коштів: <b>{uah(usedReceived)}</b> · залишок: <b>{uah(fundNet - usedReceived)}</b></p>
          </>
        )}
        {show.has('recurring') && (
          <>
            <H>Регулярні платежі</H>
            <T head={['Сервіс', 'Періодичність', 'Тариф', 'Річний прогноз', 'Наступна оплата']} rows={data.recurring.map((r) => [r.name, PERIOD_LABELS[r.period], uah(r.amount), uah(yearlyCost(r)), r.is_active ? shortDate(r.next_date) : 'вимкнено'])} />
          </>
        )}
        {show.has('events') && (
          <>
            <H>Івенти та проєкти</H>
            <T head={['Захід', 'Дата', 'План', 'Факт', 'Отримано']} rows={evs.map(({ e, s }) => [e.title, e.starts_on ? shortDate(e.starts_on) : '', uah(s.plan), uah(s.fact), uah(s.fund.received)])} empty="У періоді заходів немає" />
          </>
        )}
        {show.has('upcoming') && (
          <>
            <H>Майбутні платежі</H>
            <T head={['Дата', 'Платіж', 'Статус', 'Сума']} rows={upcoming.slice(0, 40).map((u) => [shortDate(u.date), u.title, u.note, uah(u.amount)])} empty="Майбутніх платежів немає" />
          </>
        )}
        {show.has('docs') && (
          <>
            <H>Документальне підтвердження</H>
            <p>Оплачено <b>{uah(docs.total)}</b> (без реклами вакансій), із них підтверджено чеком чи рахунком <b>{uah(docs.withDoc)}</b> — <b>{pct(docs.share)}</b>.{docs.missing ? ` Без документа: ${docs.missing}.` : ''}</p>
          </>
        )}
        {show.has('details') && (
          <>
            <H>Деталізація</H>
            <T head={['Дата', 'Витрата', 'Категорія', 'Статус', 'Сума']} rows={data.expenses.map((e) => [shortDate(e.expense_date), `${e.title}${e.number ? ` · № ${e.number}` : ''}`, n(e.category_id), STATUS_LABELS[e.status], uah(e.amount)])} />
          </>
        )}
        {show.has('comments') && (
          <>
            <H>Коментарі</H>
            <T head={['Витрата', 'Коментар', 'Коментар керівника']} rows={data.expenses.filter((e) => e.comment || e.approval_note).map((e) => [e.title, e.comment ?? '', e.approval_note ?? ''])} empty="Коментарів немає" />
          </>
        )}
        {show.has('attachments') && (
          <>
            <H>Додатки</H>
            <T head={['№', 'Витрата', 'Документ', 'Сума']} rows={data.expenses.filter((e) => e.file_name).map((e, i) => [i + 1, e.title, e.file_name ?? '', uah(e.amount)])} empty="Документів немає" />
          </>
        )}
        <p className="muted" style={{ marginTop: 20 }}>Підготовлено в CRM KAN Talent з реєстру витрат, плану, регулярних платежів і кошторисів заходів.</p>
      </div>
    </>
  );
}
