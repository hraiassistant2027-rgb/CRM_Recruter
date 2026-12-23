import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can, canOn } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { Alert, Badge, Card, PageHeader } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import { addDays, kyivToday } from '@/lib/vacancy-report';
import { CATEGORY_LABELS, CATEGORY_SHORT, VACANCY_CATEGORIES, VACANCY_STATUS_LABELS, isCategory } from '@/lib/vacancies';
import { KIND_LABELS, money, publicationCost, sourceComparison, statsMap, vacancyCosts, type AdVacancy, type InvoiceStat } from '@/lib/ad-costs';
import { DeletePublication, EditInvoice, InvoiceForm, PublicationForm, type InvoiceOption } from './client';
import { loadAdData, type AdVacancyRow } from './load';

export const metadata: Metadata = { title: 'Витрати на пошук' };

type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const PRESETS: Record<string, string> = { year: 'Цей рік', '90': 'Квартал', '30': '30 днів', all: 'Увесь час' };

function period(sp: SP, today: string) {
  const from = one(sp, 'from');
  const to = one(sp, 'to');
  if (DATE.test(from) && DATE.test(to) && from <= to) return { preset: 'custom', from, to };
  const p = one(sp, 'preset') in PRESETS ? one(sp, 'preset') : 'year';
  if (p === '90' || p === '30') return { preset: p, from: addDays(today, -(Number(p) - 1)), to: today };
  if (p === 'all') return { preset: p, from: '2000-01-01', to: '2100-12-31' };
  return { preset: 'year', from: `${today.slice(0, 4)}-01-01`, to: today };
}

function Tile({ label, value, note, tone }: { label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-card">
      <p className="text-xs font-semibold text-ink-soft">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone ?? ''}`}>{value}</p>
      {note && <p className="mt-1 text-[11px] text-ink-soft">{note}</p>}
    </div>
  );
}

const th = 'px-3 py-2.5 font-medium';
const td = 'px-3 py-2.5 tabular-nums';
const short = (d: string | null) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');

function statusBadge(st: InvoiceStat) {
  switch (st.status) {
    case 'used_up':
      return <Badge tone="neutral">використано</Badge>;
    case 'expired':
      return st.burned ? <Badge tone="danger">згоріло {st.burned}</Badge> : <Badge tone="neutral">завершено</Badge>;
    case 'unused_subscription':
      return <Badge tone={st.expired ? 'danger' : 'warn'}>{st.expired ? 'не використано' : 'ще без публікацій'}</Badge>;
    default:
      return <Badge tone="ok">діє</Badge>;
  }
}

export default async function AdCostsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const session = await requirePermission('ad_costs.read');
  const sp = await searchParams;
  const tab = ['report', 'invoices', 'publications'].includes(one(sp, 'tab')) ? one(sp, 'tab') : 'report';
  const category = isCategory(one(sp, 'category')) ? one(sp, 'category') : '';
  const today = kyivToday();
  const per = period(sp, today);
  const canManage = can(session.permissions, 'ad_costs.manage');

  const supabase = await createClient();
  const [data, { data: vacData }, { data: people }, { data: entData }] = await Promise.all([
    loadAdData(),
    supabase
      .from('vacancies')
      .select('id, title, category, status, recruiter_id, hiring_manager_id, opened_at, closed_at')
      .neq('status', 'draft')
      .order('opened_at', { ascending: false })
      .limit(3000),
    supabase.from('profiles').select('id, full_name'),
    supabase.from('legal_entities').select('id, name, is_active').order('sort_order').order('name'),
  ]);
  const vacancies = (vacData ?? []) as AdVacancyRow[];
  const vacById = new Map(vacancies.map((v) => [v.id, v]));
  const names = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const srcById = new Map(data.sources.map((s) => [s.id, s]));
  const srcName = (id: string | null) => (id ? (srcById.get(id)?.name ?? '—') : 'Без джерела');
  const entities = ((entData ?? []) as { id: string; name: string; is_active: boolean }[]).filter((e) => e.is_active);
  const sourceOpts = data.sources.filter((s) => s.is_active).map((s) => ({ id: s.id, name: s.name }));

  const stats = statsMap(data.invoices, data.publications, today);
  const inCat = (vid: string) => !category || vacById.get(vid)?.category === category;
  const pubsCat = data.publications.filter((p) => inCat(p.vacancy_id));
  const hiresCat = data.hires.filter((h) => inCat(h.vacancy_id));
  const inPer = (d: string) => d.slice(0, 10) >= per.from && d.slice(0, 10) <= per.to;

  // Для звіту: вакансії, що мали публікації в періоді; собівартість — за весь час пошуку
  const activeIds = new Set(pubsCat.filter((p) => inPer(p.published_on)).map((p) => p.vacancy_id));
  const vacRows = vacancyCosts(
    vacancies.filter((v) => activeIds.has(v.id)) as AdVacancy[],
    pubsCat,
    hiresCat,
    stats,
  );
  const srcRows = sourceComparison(data.invoices, pubsCat, hiresCat, stats, per.from, per.to);
  const paid = data.invoices.filter((i) => inPer(i.paid_on)).reduce((a, i) => a + i.amount, 0);
  const pubCostPeriod = pubsCat.filter((p) => inPer(p.published_on)).reduce((a, p) => a + publicationCost(p, stats), 0);
  const pubCountPeriod = pubsCat.filter((p) => inPer(p.published_on)).reduce((a, p) => a + p.quantity, 0);
  const totalCost = vacRows.reduce((a, r) => a + r.cost, 0);
  const totalHires = vacRows.reduce((a, r) => a + r.hires, 0);
  const burned = [...stats.values()].reduce((a, s) => {
    const d = s.invoice.kind === 'package' ? s.invoice.valid_until : s.invoice.period_to;
    return a + (s.burnedAmount && d && inPer(d) ? s.burnedAmount : 0);
  }, 0);
  const remainingValue = [...stats.values()].filter((s) => s.status === 'active' && s.invoice.kind === 'package').reduce((a, s) => a + (s.remaining ?? 0) * (s.unitPrice ?? 0), 0);

  // Варіанти для форми публікації
  const mineVacancy = (v: AdVacancyRow) => v.recruiter_id === session.userId || v.hiring_manager_id === session.userId;
  const postable = vacancies
    .filter((v) => v.status !== 'cancelled' && (canManage || canOn(session.permissions, 'vacancies.manage', mineVacancy(v))))
    .sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open') || a.title.localeCompare(b.title, 'uk'))
    .map((v) => ({ id: v.id, name: `${v.title}${v.status !== 'open' ? ` (${(VACANCY_STATUS_LABELS[v.status] ?? v.status).toLowerCase()})` : ''}` }));
  const invoiceOptions: InvoiceOption[] = [...stats.values()]
    .filter((s) => s.status === 'active' || s.status === 'unused_subscription')
    .map((s) => {
      const i = s.invoice;
      const head = `${srcName(i.source_id)}${i.number ? ` · №${i.number}` : ''}`;
      return i.kind === 'package'
        ? { id: i.id, kind: i.kind, unit: s.unitPrice, from: i.paid_on, to: i.valid_until, remaining: s.remaining,
            label: `${head} · залишилось ${s.remaining} з ${i.publications} · ${money(s.unitPrice)} за 1${i.valid_until ? ` · до ${short(i.valid_until)}` : ''}` }
        : { id: i.id, kind: i.kind, unit: s.unitPrice, from: i.period_from!, to: i.period_to, remaining: null,
            label: `${head} · підписка ${short(i.period_from)}–${short(i.period_to)} · ${money(i.amount)}` };
    });

  const base = new URLSearchParams();
  if (per.preset === 'custom') {
    base.set('from', per.from);
    base.set('to', per.to);
  } else base.set('preset', per.preset);
  if (category) base.set('category', category);
  const link = (patch: Record<string, string | null>) => {
    const q = new URLSearchParams(base);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) q.delete(k);
      else q.set(k, v);
    }
    return `/ad-costs?${q.toString()}`;
  };
  const tabs: [string, string][] = [
    ['report', 'Звіт'],
    ['invoices', 'Рахунки'],
    ['publications', 'Публікації'],
  ];
  const pill = (active: boolean) => `rounded-xl px-3 py-1.5 text-sm font-semibold ${active ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`;

  return (
    <>
      <PageHeader
        title="Витрати на пошук"
        description="Скільки коштують публікації вакансій на сайтах і в газетах: ціна однієї публікації, собівартість кожної вакансії, вартість одного найму і порівняння джерел."
      />
      {data.error && <Alert>{translateError(data.error)}</Alert>}

      <nav className="mb-4 inline-flex flex-wrap rounded-2xl bg-white p-1 shadow-card">
        {tabs.map(([k, l]) => (
          <Link key={k} href={link({ tab: k === 'report' ? null : k })} className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`}>
            {l}
          </Link>
        ))}
      </nav>

      {tab === 'report' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex flex-wrap rounded-2xl bg-white p-1 shadow-card">
              {Object.entries(PRESETS).map(([k, l]) => (
                <Link key={k} href={link({ preset: k, from: null, to: null })} className={pill(per.preset === k)}>{l}</Link>
              ))}
            </div>
            <form action="/ad-costs" className="inline-flex flex-wrap items-center gap-2 rounded-2xl bg-white p-1.5 shadow-card text-sm">
              {category && <input type="hidden" name="category" value={category} />}
              <label className="text-ink-soft" htmlFor="f-from">з</label>
              <input id="f-from" type="date" name="from" defaultValue={per.preset === 'custom' ? per.from : ''} className="rounded-lg border border-line px-2 py-1" />
              <label className="text-ink-soft" htmlFor="f-to">по</label>
              <input id="f-to" type="date" name="to" defaultValue={per.preset === 'custom' ? per.to : ''} className="rounded-lg border border-line px-2 py-1" />
              <button type="submit" className={pill(per.preset === 'custom')}>Показати</button>
            </form>
            <div className="inline-flex flex-wrap rounded-2xl bg-white p-1 shadow-card">
              <Link href={link({ category: null })} className={pill(!category)}>Усі категорії</Link>
              {VACANCY_CATEGORIES.map((c) => (
                <Link key={c} href={link({ category: c })} className={pill(category === c)}>{CATEGORY_SHORT[c]}</Link>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Tile label="Оплачено рахунків" value={money(paid)} note={category ? 'усі рахунки, без поділу на категорії' : 'за датою оплати в періоді'} />
            <Tile label="Використано публікацій" value={money(pubCostPeriod)} note={`${pubCountPeriod} публікацій у періоді`} />
            <Tile label="Середня ціна найму" value={money(totalHires ? totalCost / totalHires : null)} note={`${totalHires} найнятих на ${vacRows.length} вакансій`} />
            <Tile label="Згоріло (не використано)" value={money(burned)} tone={burned ? 'text-danger' : ''} note="пакети, термін яких минув у періоді" />
            <Tile label="Залишок у діючих пакетах" value={money(remainingValue)} note="ще можна використати" />
          </div>

          <Card className="overflow-x-auto p-0">
            <div className="px-4 pt-4">
              <h2 className="text-lg font-bold">Собівартість вакансій</h2>
              <p className="text-xs text-ink-soft">Вакансії, які публікували в цьому періоді. Сума — за весь час пошуку: ціна однієї публікації × кількість публікацій з усіх сайтів. Ціна найму — собівартість ÷ кількість найнятих.</p>
            </div>
            <table className="mt-3 w-full min-w-[900px] text-sm">
              <thead className="border-y border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th className={`${th} pl-4`}>Вакансія</th>
                  <th className={th}>Рекрутер</th>
                  <th className={th}>Публікації по сайтах</th>
                  <th className={`${th} text-right`}>Публікацій</th>
                  <th className={`${th} text-right`}>Собівартість</th>
                  <th className={`${th} text-right`}>Найнято</th>
                  <th className={`${th} pr-4 text-right`}>Ціна найму</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {vacRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-ink-soft">У цьому періоді публікацій немає. Записуйте їх у вкладці «Публікації».</td>
                  </tr>
                )}
                {vacRows.map((r) => (
                  <tr key={r.vacancy.id} className="align-top">
                    <td className="px-3 py-2.5 pl-4">
                      <Link href={`/vacancies/${r.vacancy.id}`} className="font-medium hover:underline">{r.vacancy.title}</Link>
                      <span className="block text-[11px] text-ink-soft">
                        {isCategory(r.vacancy.category) ? CATEGORY_SHORT[r.vacancy.category] : ''} · {VACANCY_STATUS_LABELS[r.vacancy.status] ?? r.vacancy.status} · публікації {short(r.firstPublished)}–{short(r.lastPublished)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs">{(r.vacancy.recruiter_id && names.get(r.vacancy.recruiter_id)) || '—'}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {[...r.bySource.entries()].map(([sid, s]) => (
                          <span key={sid} className="rounded-full bg-panel px-2 py-0.5 text-[11px]" title={money(s.cost)}>
                            <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ background: srcById.get(sid)?.color ?? '#9CA3AF' }} aria-hidden />
                            {srcName(sid)} {s.publications}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className={`${td} text-right`}>{r.publications}</td>
                    <td className={`${td} text-right font-semibold`}>{money(r.cost)}</td>
                    <td className={`${td} text-right`}>{r.hires || '—'}</td>
                    <td className={`${td} pr-4 text-right font-semibold`}>{r.costPerHire == null ? <span className="font-normal text-ink-soft">ще немає найму</span> : money(r.costPerHire)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card className="overflow-x-auto p-0">
            <div className="px-4 pt-4">
              <h2 className="text-lg font-bold">Порівняння сайтів і джерел</h2>
              <p className="text-xs text-ink-soft">Скільки коштували публікації на кожному сайті в цьому періоді і скільки людей, найнятих у цьому періоді, прийшли саме звідти (джерело з картки кандидата або відгуку).</p>
            </div>
            <table className="mt-3 w-full min-w-[760px] text-sm">
              <thead className="border-y border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th className={`${th} pl-4`}>Сайт / джерело</th>
                  <th className={`${th} text-right`}>Оплачено</th>
                  <th className={`${th} text-right`}>Публікацій</th>
                  <th className={`${th} text-right`}>Вартість публікацій</th>
                  <th className={`${th} text-right`}>Найнято звідти</th>
                  <th className={`${th} text-right`}>Ціна найму</th>
                  <th className={`${th} pr-4 text-right`}>Згоріло</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {srcRows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-ink-soft">Даних за цей період немає.</td>
                  </tr>
                )}
                {srcRows.map((r) => (
                  <tr key={r.source_id}>
                    <td className="px-3 py-2.5 pl-4 font-medium">
                      <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: srcById.get(r.source_id)?.color ?? '#9CA3AF' }} aria-hidden />
                      {srcName(r.source_id)}
                    </td>
                    <td className={`${td} text-right`}>{r.paid ? money(r.paid) : '—'}</td>
                    <td className={`${td} text-right`}>{r.publications || '—'}</td>
                    <td className={`${td} text-right font-semibold`}>{money(r.cost)}</td>
                    <td className={`${td} text-right`}>{r.hires || '—'}</td>
                    <td className={`${td} text-right font-semibold`}>{r.costPerHire == null ? '—' : money(r.costPerHire)}</td>
                    <td className={`${td} pr-4 text-right ${r.burnedAmount ? 'text-danger' : ''}`}>{r.burnedAmount ? money(r.burnedAmount) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <details className="rounded-2xl bg-white p-4 text-sm shadow-card">
            <summary className="cursor-pointer font-semibold">Як рахуються цифри</summary>
            <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-ink-soft">
              <li><b className="text-ink">Ціна однієї публікації з пакета</b> = сума рахунку ÷ кількість публікацій у пакеті. Напр. 100 000 грн ÷ 60 = 1 667 грн.</li>
              <li><b className="text-ink">Підписка</b> (оплата за місяць, а не за публікацію) ділиться між усіма публікаціями, зробленими за нею: 5 000 грн і 4 публікації — по 1 250 грн.</li>
              <li><b className="text-ink">Собівартість вакансії</b> = сума цін усіх її публікацій з усіх сайтів. Бухгалтер, 4 публікації по 1 667 грн = 6 667 грн, скільки б не тривав пошук.</li>
              <li><b className="text-ink">Ціна найму</b> = собівартість вакансії ÷ скільки людей на неї найняли (етап «Працевлаштований»).</li>
              <li><b className="text-ink">Згоріло</b> — публікації, які лишились у пакеті після дати «діє до». Вони не додаються до вакансій, але показані окремо, бо реально піднімають ціну кожної використаної публікації.</li>
            </ol>
          </details>
        </div>
      )}

      {tab === 'invoices' && (
        <div className="space-y-5">
          {canManage && (
            <Card>
              <h2 className="mb-3 text-lg font-bold">Новий рахунок</h2>
              <InvoiceForm sources={sourceOpts} entities={entities} today={today} />
            </Card>
          )}
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[960px] text-sm">
              <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th className={`${th} pl-4`}>Сайт / рахунок</th>
                  <th className={th}>Оплачено</th>
                  <th className={`${th} text-right`}>Сума</th>
                  <th className={th}>Використання</th>
                  <th className={`${th} text-right`}>Ціна 1 публікації</th>
                  <th className={`${th} pr-4`}>Стан</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.invoices.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-ink-soft">Рахунків ще немає.</td>
                  </tr>
                )}
                {data.invoices.map((i) => {
                  const st = stats.get(i.id)!;
                  const pct = i.kind === 'package' && i.publications ? Math.round((st.used / i.publications) * 100) : null;
                  const entity = entities.find((e) => e.id === i.legal_entity_id)?.name;
                  return (
                    <tr key={i.id} className="align-top">
                      <td className="px-3 py-3 pl-4">
                        <span className="font-medium">{srcName(i.source_id)}</span>
                        <span className="block text-[11px] text-ink-soft">
                          {KIND_LABELS[i.kind]}
                          {i.number ? ` · №${i.number}` : ''}
                          {entity ? ` · ${entity}` : ''}
                        </span>
                        {i.comment && <span className="block text-[11px] text-ink-soft">{i.comment}</span>}
                        {canManage && <EditInvoice invoice={i} sources={sourceOpts} entities={entities} today={today} />}
                      </td>
                      <td className="px-3 py-3 text-xs">{formatDate(i.paid_on)}</td>
                      <td className={`${td} text-right font-semibold`}>{money(i.amount)}</td>
                      <td className="px-3 py-3">
                        {i.kind === 'package' ? (
                          <div className="min-w-44">
                            <div className="text-xs">
                              використано <b>{st.used}</b> з {i.publications} · залишилось <b>{st.remaining}</b>
                            </div>
                            <div className="mt-1 h-2 overflow-hidden rounded-full bg-panel" role="img" aria-label={`Використано ${pct}%`}>
                              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--chart-1)' }} />
                            </div>
                            <div className="mt-1 text-[11px] text-ink-soft">{i.valid_until ? `діє до ${formatDate(i.valid_until)}` : 'без терміну'}</div>
                          </div>
                        ) : (
                          <div className="text-xs">
                            {formatDate(i.period_from)} – {formatDate(i.period_to)}
                            <span className="block text-ink-soft">публікацій за підпискою: {st.used}</span>
                          </div>
                        )}
                      </td>
                      <td className={`${td} text-right`}>
                        {money(st.unitPrice)}
                        {st.expired && st.burned > 0 && <span className="block text-[11px] text-danger">реально {money(st.realUnitPrice)}</span>}
                      </td>
                      <td className="px-3 py-3 pr-4">
                        {statusBadge(st)}
                        {st.burnedAmount > 0 && <span className="mt-1 block text-[11px] text-danger">{money(st.burnedAmount)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === 'publications' && (
        <div className="space-y-5">
          <Card>
            <h2 className="mb-1 text-lg font-bold">Записати публікацію</h2>
            <p className="mb-3 text-xs text-ink-soft">
              Опублікували вакансію на сайті чи в газеті — запишіть тут. Ціна підтягнеться з рахунку сама. {canManage ? '' : 'Рекрутер записує публікації лише своїх вакансій.'}
            </p>
            <PublicationForm vacancies={postable} invoices={invoiceOptions} today={today} />
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th className={`${th} pl-4`}>Дата</th>
                  <th className={th}>Вакансія</th>
                  <th className={th}>Сайт / рахунок</th>
                  <th className={`${th} text-right`}>Кількість</th>
                  <th className={`${th} text-right`}>Вартість</th>
                  <th className={th}>Записав(ла)</th>
                  <th className={`${th} pr-4`} />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {data.publications.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-ink-soft">Публікацій ще немає.</td>
                  </tr>
                )}
                {data.publications.slice(0, 500).map((p) => {
                  const v = vacById.get(p.vacancy_id);
                  const inv = stats.get(p.invoice_id)?.invoice;
                  const canDel = canManage || (!!v && canOn(session.permissions, 'vacancies.manage', mineVacancy(v)));
                  return (
                    <tr key={p.id}>
                      <td className="px-3 py-2.5 pl-4 text-xs">{formatDate(p.published_on)}</td>
                      <td className="px-3 py-2.5">
                        {v ? <Link href={`/vacancies/${v.id}`} className="font-medium hover:underline">{v.title}</Link> : '—'}
                        {p.note && <span className="block text-[11px] text-ink-soft">{p.note}</span>}
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        {inv ? srcName(inv.source_id) : '—'}
                        {inv?.number ? <span className="text-ink-soft"> · №{inv.number}</span> : null}
                      </td>
                      <td className={`${td} text-right`}>{p.quantity}</td>
                      <td className={`${td} text-right font-semibold`}>{money(publicationCost(p, stats))}</td>
                      <td className="px-3 py-2.5 text-xs">{(p.created_by && names.get(p.created_by)) || '—'}</td>
                      <td className="px-3 py-2.5 pr-4 text-right">{canDel && <DeletePublication id={p.id} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}
      {category && tab === 'report' && <p className="mt-3 text-xs text-ink-soft">Показано: {CATEGORY_LABELS[category as keyof typeof CATEGORY_LABELS]}.</p>}
    </>
  );
}
