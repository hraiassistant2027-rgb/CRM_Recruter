import Link from 'next/link';
import { cookies } from 'next/headers';
import { after } from 'next/server';
import { ExternalLink, Sparkles } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { appUrl } from '@/lib/env';
import { todayKyiv } from '@/lib/time';
import { translateError } from '@/lib/errors';
import { Alert, Badge, Card, PageHeader } from '@/components/ui';
import { FORMAT_LABELS, KIND_INFO, LEARNING_COLUMNS, REGION_LABELS, eventDates, isPast, priceLabel, type LearningEvent, type LearningKind } from '@/lib/learning';
import { learningConfigured } from '@/lib/learning-scan';
import { AddEventForm, DeleteEventButton, EventLinkForm, EventCheck, HideButton, RefreshWhileRunning, ScanButton, SeenMarker } from './client';

export type SP = Record<string, string | string[] | undefined>;
const one = (sp: SP, k: string) => {
  const v = sp[k];
  return (Array.isArray(v) ? v[0] : v) ?? '';
};

const TABS = {
  upcoming: 'Найближчі',
  mine: 'Мій чек-лист',
  past: 'Минулі',
  hidden: 'Приховані',
} as const;
type Tab = keyof typeof TABS;

type Uni = { id: string; name: string; short_name: string | null };
type Mark = { event_id: string; status: 'picked' | 'hidden' };
type ScanStatus = {
  started_at: string | null;
  finished_at: string | null;
  found: number | null;
  error: string | null;
  running: boolean;
};

const WHEN = new Intl.DateTimeFormat('uk-UA', {
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Europe/Kyiv',
});

function href(base: string, sp: { tab: Tab; region: string; format: string }, patch: Partial<{ tab: Tab; region: string; format: string }>) {
  const q = new URLSearchParams();
  const v = { ...sp, ...patch };
  if (v.tab !== 'upcoming') q.set('tab', v.tab);
  if (v.region) q.set('region', v.region);
  if (v.format) q.set('format', v.format);
  const s = q.toString();
  return s ? `${base}?${s}` : base;
}

// Посилання на сторінку заходу; захід вузу без посилання веде на картку вузу
function EventLink({ e, uniName, className = '' }: { e: LearningEvent; uniName: Map<string, string>; className?: string }) {
  const cls = `inline-flex items-center gap-1 whitespace-nowrap font-semibold text-accent-strong hover:underline ${className}`;
  if (e.url)
    return (
      <a href={e.url} target="_blank" rel="noopener noreferrer" className={cls}>
        Відкрити <ExternalLink className="h-3.5 w-3.5" aria-hidden />
      </a>
    );
  if (e.university_id && uniName.has(e.university_id))
    return (
      <Link href={`/universities/${e.university_id}`} className={cls}>
        Картка вузу
      </Link>
    );
  return <span className="text-ink-soft">—</span>;
}

function Chip({ active, href: to, children }: { active: boolean; href: string; children: React.ReactNode }) {
  return (
    <Link
      href={to}
      className={`rounded-xl px-2.5 py-1.5 text-[13px] font-semibold transition md:px-3.5 md:py-2 md:text-sm hover:-translate-y-0.5 ${active ? 'bg-white text-ink shadow-card' : 'text-ink-soft hover:text-ink'}`}
    >
      {children}
    </Link>
  );
}

// Сторінка підрозділу заходів: «Навчання HR/Рекрутмент» або «Кар’єрні заходи / Ярмарки вакансій»
export async function EventsPage({ kind, searchParams }: { kind: LearningKind; searchParams: Promise<SP> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const info = KIND_INFO[kind];
  const tab: Tab = one(sp, 'tab') in TABS ? (one(sp, 'tab') as Tab) : 'upcoming';
  const region = ['ua', 'intl'].includes(one(sp, 'region')) ? one(sp, 'region') : '';
  const format = ['online', 'offline'].includes(one(sp, 'format')) ? one(sp, 'format') : '';
  const today = todayKyiv();
  const seenCookie = kind === 'career' ? 'kt_career_seen' : 'kt_learn_seen';
  const seenAt = (await cookies()).get(seenCookie)?.value ?? '';

  const supabase = await createClient();
  const [{ data: evData, error }, { data: markData }, { data: statusData }, { data: uniData }] = await Promise.all([
    supabase
      .from('learning_events')
      .select(LEARNING_COLUMNS)
      .eq('kind', kind)
      .order('starts_on', { ascending: true, nullsFirst: false })
      .order('found_at', { ascending: false })
      .limit(1000),
    supabase.from('learning_marks').select('event_id, status').eq('user_id', session.userId),
    supabase.rpc('learning_scan_status'),
    kind === 'career' ? supabase.from('universities').select('id, name, short_name').order('name') : Promise.resolve({ data: [] }),
  ]);
  // Адреса сайту для виклику автопошуку з бази за розкладом
  after(async () => {
    const { error: e } = await createAdminClient().rpc('push_register_url', {
      p_url: appUrl(),
    });
    if (e) console.error('push_register_url', e.message);
  });

  const events = (evData ?? []) as LearningEvent[];
  const marks = new Map(((markData ?? []) as Mark[]).map((m) => [m.event_id, m.status]));
  const scan = ((statusData ?? []) as ScanStatus[])[0] ?? null;
  const unis = (uniData ?? []) as Uni[];
  const uniName = new Map(unis.map((u) => [u.id, u.short_name || u.name]));
  const isNew = (e: LearningEvent) => !seenAt || e.found_at > seenAt;

  const byFilters = events.filter((e) => (!region || e.region === region) && (!format || e.format === format || e.format === 'hybrid'));
  const groups: Record<Tab, LearningEvent[]> = {
    upcoming: byFilters.filter((e) => marks.get(e.id) !== 'hidden' && !isPast(e, today)),
    mine: byFilters.filter((e) => marks.get(e.id) === 'picked'),
    past: byFilters.filter((e) => marks.get(e.id) !== 'hidden' && isPast(e, today)).reverse(),
    hidden: byFilters.filter((e) => marks.get(e.id) === 'hidden'),
  };
  const list = groups[tab];
  const newCount = groups.upcoming.filter(isNew).length;
  const state = { tab, region, format };

  const th = 'px-3 py-3 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft';
  const td = 'px-3 py-3 align-top';

  return (
    <div className="page-in space-y-5">
      <SeenMarker name={seenCookie} now={new Date().toISOString()} />
      <RefreshWhileRunning running={!!scan?.running} />
      <PageHeader title={info.title} description={info.description} actions={<ScanButton running={!!scan?.running} />} />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
        <span className="inline-flex items-center gap-1.5">
          <Sparkles className="h-4 w-4 text-accent-strong" aria-hidden />
          Автопошук нових заходів: щопонеділка і щочетверга зранку.
        </span>
        {scan?.running ? (
          <span className="font-semibold text-ink">Зараз іде пошук… (кілька хвилин)</span>
        ) : scan?.finished_at ? (
          <span>
            Остання перевірка: {WHEN.format(new Date(scan.finished_at))}
            {scan.error ? '' : ` — нових: ${scan.found ?? 0}`}
          </span>
        ) : (
          <span>Ще не запускався.</span>
        )}
      </div>
      {!learningConfigured() && <Alert kind="info">Автопошук вимкнено: на сервері не задано ключ ANTHROPIC_API_KEY. Заходи можна додавати вручну.</Alert>}
      {scan?.error && !scan.running && <Alert>Останній автопошук не вдався: {scan.error}.</Alert>}
      {error && <Alert>{translateError(error)}</Alert>}

      <div className="flex flex-wrap items-center gap-3">
        <nav className="inline-flex flex-wrap rounded-2xl bg-panel p-1" aria-label="Список">
          {(Object.keys(TABS) as Tab[]).map((t) => (
            <Chip key={t} active={tab === t} href={href(info.path, state, { tab: t })}>
              {TABS[t]} <span className="tabular-nums opacity-60">{groups[t].length}</span>
            </Chip>
          ))}
        </nav>
        <nav className="inline-flex rounded-2xl bg-panel p-1" aria-label="Україна чи світ">
          <Chip active={!region} href={href(info.path, state, { region: '' })}>
            Усі
          </Chip>
          <Chip active={region === 'ua'} href={href(info.path, state, { region: 'ua' })}>
            Україна
          </Chip>
          <Chip active={region === 'intl'} href={href(info.path, state, { region: 'intl' })}>
            Світ
          </Chip>
        </nav>
        <nav className="inline-flex rounded-2xl bg-panel p-1" aria-label="Форма">
          <Chip active={!format} href={href(info.path, state, { format: '' })}>
            Будь-яка форма
          </Chip>
          <Chip active={format === 'online'} href={href(info.path, state, { format: 'online' })}>
            Онлайн
          </Chip>
          <Chip active={format === 'offline'} href={href(info.path, state, { format: 'offline' })}>
            Офлайн
          </Chip>
        </nav>
        {tab === 'upcoming' && newCount > 0 && <Badge tone="ok">Нових з минулого перегляду: {newCount}</Badge>}
      </div>

      <Card className="overflow-hidden p-0 md:p-0">
        {list.length === 0 ? (
          <p className="p-6 text-sm text-ink-soft">
            {tab === 'mine'
              ? 'Ви ще не відмітили жодного заходу. Поставте галочку біля цікавого — він з’явиться тут і в календарі.'
              : tab === 'upcoming'
                ? 'Поки немає заходів. Натисніть «Шукати зараз» або додайте захід вручну нижче.'
                : 'Тут порожньо.'}
          </p>
        ) : (
          <>
            {/* Телефон: картки замість широкої таблиці */}
            <ul className="divide-y divide-line md:hidden">
              {list.map((e) => {
                const picked = marks.get(e.id) === 'picked';
                return (
                  <li key={e.id} className={`flex gap-3 p-4 ${picked ? 'bg-accent/5' : ''}`}>
                    <EventCheck id={e.id} picked={picked} title={e.title} />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-ink">{e.title}</span>
                        {tab === 'upcoming' && isNew(e) && <Badge tone="ok">Нове</Badge>}
                      </div>
                      {e.provider && <p className="text-sm text-ink-soft">{e.provider}</p>}
                      {e.university_id && uniName.has(e.university_id) && <Badge tone="dark">{uniName.get(e.university_id)}</Badge>}
                      <p className="text-sm">
                        {eventDates(e)} · {FORMAT_LABELS[e.format]}
                        {e.city && e.format !== 'online' ? `, ${e.city}` : ''} · <span className="whitespace-nowrap">{priceLabel(e)}</span>
                      </p>
                      <div className="flex items-center justify-between gap-2">
                        <EventLink e={e} uniName={uniName} className="text-sm" />
                        <span>
                          <HideButton id={e.id} hidden={marks.get(e.id) === 'hidden'} />
                          {e.origin === 'manual' && e.created_by === session.userId && <DeleteEventButton id={e.id} />}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="relative overflow-x-auto max-md:hidden">
              <table className="w-full min-w-[880px] text-sm">
                <thead className="border-b border-line">
                  <tr>
                    <th className={`${th} w-12`}>
                      <span className="sr-only">У календарі</span>✓
                    </th>
                    <th className={th}>Назва заходу</th>
                    <th className={th}>{info.provider}</th>
                    <th className={th}>Дати</th>
                    <th className={th}>Форма</th>
                    <th className={th}>Вартість</th>
                    <th className={th}>Посилання</th>
                    <th className={`${th} w-20`}>
                      <span className="sr-only">Дії</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list.map((e) => {
                    const picked = marks.get(e.id) === 'picked';
                    const mineManual = e.origin === 'manual' && e.created_by === session.userId;
                    return (
                      <tr key={e.id} className={`transition-colors hover:bg-surface/60 ${picked ? 'bg-accent/5' : ''}`}>
                        <td className={td}>
                          <EventCheck id={e.id} picked={picked} title={e.title} />
                        </td>
                        <td className={`${td} min-w-[240px]`}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-ink">{e.title}</span>
                            {tab === 'upcoming' && isNew(e) && <Badge tone="ok">Нове</Badge>}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            <Badge>{REGION_LABELS[e.region]}</Badge>
                            {e.topic && <Badge>{e.topic}</Badge>}
                            {e.university_id && uniName.has(e.university_id) && (
                              <Link href={`/universities/${e.university_id}`} className="transition hover:-translate-y-0.5">
                                <Badge tone="dark">{uniName.get(e.university_id)}</Badge>
                              </Link>
                            )}
                            {e.origin === 'manual' && <Badge tone="neutral">додано вручну</Badge>}
                          </div>
                          {e.summary && <p className="mt-1.5 max-w-md text-xs leading-relaxed text-ink-soft">{e.summary}</p>}
                        </td>
                        <td className={td}>{e.provider ?? '—'}</td>
                        <td className={`${td} whitespace-nowrap`}>
                          {eventDates(e)}
                          {e.starts_on && e.dates_text && <p className="mt-0.5 whitespace-normal text-xs text-ink-soft">{e.dates_text}</p>}
                        </td>
                        <td className={`${td} whitespace-nowrap`}>
                          {FORMAT_LABELS[e.format]}
                          {e.city && e.format !== 'online' && <p className="text-xs text-ink-soft">{e.city}</p>}
                        </td>
                        <td className={td}>
                          {e.is_free && (!e.price || /безкошт|free/i.test(e.price)) ? <Badge tone="ok">{e.price ?? 'Безкоштовно'}</Badge> : priceLabel(e)}
                        </td>
                        <td className={td}>
                          <EventLink e={e} uniName={uniName} />
                        </td>
                        <td className={`${td} whitespace-nowrap text-right`}>
                          <HideButton id={e.id} hidden={marks.get(e.id) === 'hidden'} />
                          {mineManual && <DeleteEventButton id={e.id} />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>

      <details className="group rounded-3xl bg-white p-5 shadow-card">
        <summary className="cursor-pointer select-none text-base font-semibold text-ink">Додати захід</summary>
        <p className="mt-1 text-sm text-ink-soft">Знайшли цікавий захід самі? Додайте — його побачить уся команда.</p>
        <div className="mt-4">
          <EventLinkForm kind={kind} />
          <details className="mt-4">
            <summary className="cursor-pointer select-none text-sm font-semibold text-ink-soft">Або заповнити вручну</summary>
            <div className="mt-3">
              <AddEventForm kind={kind} universities={unis} />
            </div>
          </details>
        </div>
      </details>
    </div>
  );
}
