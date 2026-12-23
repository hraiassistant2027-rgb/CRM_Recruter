import Link from '@/components/link';
import { cookies } from 'next/headers';
import { after } from 'next/server';
import { CalendarRange, ExternalLink, Paperclip, Pencil, Sparkles } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { appUrl } from '@/lib/env';
import { todayKyiv } from '@/lib/time';
import { translateError } from '@/lib/errors';
import { Alert, Badge, Card, PageHeader } from '@/components/ui';
import { FORMAT_LABELS, ITEM_TYPE_LABELS, priceKind, KIND_INFO, isMaterial, LEARNING_COLUMNS, REGION_LABELS, eventDates, isPast, priceLabel, type LearningEvent, type LearningKind } from '@/lib/learning';
import { learningConfigured } from '@/lib/learning-scan';
import { UNI_BRIEF_COLUMNS, UniTag, type UniBrief } from '@/components/uni-tag';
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

type Uni = UniBrief;
type Digest = { id: string; body: string; items: number; created_at: string };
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

type ListState = { tab: Tab; region: string; format: string; type: string; price: string };
function href(base: string, sp: ListState, patch: Partial<ListState>) {
  const q = new URLSearchParams();
  const v = { ...sp, ...patch };
  if (v.tab !== 'upcoming') q.set('tab', v.tab);
  if (v.region) q.set('region', v.region);
  if (v.format) q.set('format', v.format);
  if (v.type) q.set('type', v.type);
  if (v.price) q.set('price', v.price);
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

function EditLink({ id }: { id: string }) {
  return (
    <Link
      href={`/learning/item/${id}`}
      title="Редагувати і додати матеріали"
      aria-label="Редагувати і додати матеріали"
      className="inline-grid rounded-lg p-1.5 align-middle text-ink-soft transition hover:bg-panel hover:text-ink"
    >
      <Pencil className="h-4 w-4" aria-hidden />
    </Link>
  );
}

function MatBadge({ n }: { n: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-xs font-semibold text-ink-soft" title="Матеріали до курсу">
      <Paperclip className="h-3 w-3" aria-hidden /> {n}
    </span>
  );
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
  const type = kind === 'training' && ['events', 'materials'].includes(one(sp, 'type')) ? one(sp, 'type') : '';
  const price = ['free', 'paid'].includes(one(sp, 'price')) ? one(sp, 'price') : '';
  const today = todayKyiv();
  const seenCookie = kind === 'career' ? 'kt_career_seen' : 'kt_learn_seen';
  const seenAt = (await cookies()).get(seenCookie)?.value ?? '';

  const supabase = await createClient();
  const [{ data: evData, error }, { data: markData }, { data: statusData }, { data: uniData }, { data: digestData }, { data: matData }] = await Promise.all([
    supabase
      .from('learning_events')
      .select(LEARNING_COLUMNS)
      .eq('kind', kind)
      .order('starts_on', { ascending: true, nullsFirst: false })
      .order('found_at', { ascending: false })
      .limit(1000),
    supabase.from('learning_marks').select('event_id, status').eq('user_id', session.userId),
    supabase.rpc('learning_scan_status'),
    kind === 'career' ? supabase.from('universities').select(UNI_BRIEF_COLUMNS).order('name') : Promise.resolve({ data: [] }),
    supabase.from('learning_digests').select('id, body, items, created_at').eq('kind', kind).order('created_at', { ascending: false }).limit(6),
    supabase.from('learning_materials').select('event_id').limit(5000),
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
  const uniById = new Map(unis.map((u) => [u.id, u]));
  const isNew = (e: LearningEvent) => !seenAt || e.found_at > seenAt;

  const digests = (digestData ?? []) as Digest[];
  const matCount = new Map<string, number>();
  for (const m of (matData ?? []) as { event_id: string }[]) matCount.set(m.event_id, (matCount.get(m.event_id) ?? 0) + 1);
  const byFilters = events.filter(
    (e) =>
      (!region || e.region === region) &&
      (!format || isMaterial(e.item_type) || e.format === format || e.format === 'hybrid') &&
      (!type || (type === 'materials') === isMaterial(e.item_type)) &&
      (!price || priceKind(e) === price),
  );
  const groups: Record<Tab, LearningEvent[]> = {
    upcoming: byFilters.filter((e) => marks.get(e.id) !== 'hidden' && !isPast(e, today)),
    mine: byFilters.filter((e) => marks.get(e.id) === 'picked'),
    past: byFilters.filter((e) => marks.get(e.id) !== 'hidden' && isPast(e, today)).reverse(),
    hidden: byFilters.filter((e) => marks.get(e.id) === 'hidden'),
  };
  const list = groups[tab];
  const newCount = groups.upcoming.filter(isNew).length;
  const state = { tab, region, format, type, price };

  const th = 'px-3 py-3 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft';
  const td = 'px-3 py-3 align-top';

  return (
    <div className="page-in space-y-5">
      <SeenMarker name={seenCookie} now={new Date().toISOString()} />
      <RefreshWhileRunning running={!!scan?.running} />
      <PageHeader title={info.title} description={info.description} actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={kind === 'career' ? '/learning/plan?kind=career' : '/learning/plan'}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent shadow-sm transition hover:-translate-y-0.5"
            >
              <CalendarRange className="h-4 w-4" aria-hidden /> План на пів року
            </Link>
            <ScanButton running={!!scan?.running} />
          </div>
        }
      />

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

      {digests.length > 0 && (
        <Card className="space-y-2 md:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold text-ink">Дайджест: найцікавіше та ідеї для впровадження</h2>
            <span className="text-xs text-ink-soft">{WHEN.format(new Date(digests[0].created_at))}</span>
          </div>
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink">{digests[0].body}</p>
          {digests.length > 1 && (
            <details className="pt-1">
              <summary className="cursor-pointer select-none text-sm font-semibold text-ink-soft">Попередні дайджести ({digests.length - 1})</summary>
              <div className="mt-3 space-y-4">
                {digests.slice(1).map((d) => (
                  <div key={d.id} className="border-t border-line pt-3">
                    <p className="text-xs font-semibold text-ink-soft">{WHEN.format(new Date(d.created_at))}</p>
                    <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-ink">{d.body}</p>
                  </div>
                ))}
              </div>
            </details>
          )}
        </Card>
      )}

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
        {kind === 'training' && (
          <nav className="inline-flex rounded-2xl bg-panel p-1" aria-label="Тип">
            <Chip active={!type} href={href(info.path, state, { type: '' })}>
              Усе
            </Chip>
            <Chip active={type === 'events'} href={href(info.path, state, { type: 'events' })}>
              Заходи і курси
            </Chip>
            <Chip active={type === 'materials'} href={href(info.path, state, { type: 'materials' })}>
              Матеріали
            </Chip>
          </nav>
        )}
        <nav className="inline-flex rounded-2xl bg-panel p-1" aria-label="Вартість">
          <Chip active={!price} href={href(info.path, state, { price: '' })}>
            Будь-яка ціна
          </Chip>
          <Chip active={price === 'free'} href={href(info.path, state, { price: 'free' })}>
            Безкоштовно
          </Chip>
          <Chip active={price === 'paid'} href={href(info.path, state, { price: 'paid' })}>
            Платно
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
                        <Link href={`/learning/item/${e.id}`} className="font-semibold text-ink hover:text-accent-strong hover:underline">
                          {e.title}
                        </Link>
                        {tab === 'upcoming' && isNew(e) && <Badge tone="ok">Нове</Badge>}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {matCount.get(e.id) && <MatBadge n={matCount.get(e.id)!} />}
                        {kind === 'training' && <Badge tone={isMaterial(e.item_type) ? 'warn' : 'neutral'}>{ITEM_TYPE_LABELS[e.item_type]}</Badge>}
                        {e.topic && <Badge>{e.topic}</Badge>}
                      </div>
                      {e.provider && <p className="text-sm text-ink-soft">{e.provider}</p>}
                      {e.university_id && uniById.has(e.university_id) && <UniTag uni={uniById.get(e.university_id)!} />}
                      <p className="text-sm">
                        {eventDates(e)}
                        {isMaterial(e.item_type) ? '' : ` · ${FORMAT_LABELS[e.format]}${e.city && e.format !== 'online' ? `, ${e.city}` : ''}`} ·{' '}
                        <span className="whitespace-nowrap">{priceLabel(e)}</span>
                      </p>
                      {e.summary && <p className="text-sm leading-relaxed text-ink-soft">{e.summary}</p>}
                      {e.value && (
                        <p className="text-sm leading-relaxed text-ink">
                          <span className="font-semibold">Для нас: </span>
                          {e.value}
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <EventLink e={e} uniName={uniName} className="text-sm" />
                        <span>
                          <EditLink id={e.id} />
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
              <table className="w-full min-w-[1040px] text-sm">
                <thead className="border-b border-line">
                  <tr>
                    <th className={`${th} w-12`}>
                      <span className="sr-only">У календарі</span>✓
                    </th>
                    <th className={th}>{kind === 'training' ? 'Назва і напрям' : 'Назва заходу'}</th>
                    <th className={th}>{info.provider}</th>
                    <th className={th}>{kind === 'training' ? 'Дата' : 'Дати і форма'}</th>
                    <th className={th}>{kind === 'training' ? 'Зміст і практична цінність' : 'Опис'}</th>
                    <th className={th}>Вартість</th>
                    <th className={th}>Посилання</th>
                    <th className={`${th} w-28`}>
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
                            <Link href={`/learning/item/${e.id}`} className="font-semibold text-ink hover:text-accent-strong hover:underline" title="Відкрити картку: редагування і матеріали">
                              {e.title}
                            </Link>
                            {matCount.get(e.id) && <MatBadge n={matCount.get(e.id)!} />}
                            {tab === 'upcoming' && isNew(e) && <Badge tone="ok">Нове</Badge>}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {kind === 'training' && <Badge tone={isMaterial(e.item_type) ? 'warn' : 'neutral'}>{ITEM_TYPE_LABELS[e.item_type]}</Badge>}
                            <Badge>{REGION_LABELS[e.region]}</Badge>
                            {e.topic && <Badge>{e.topic}</Badge>}
                            {e.university_id && uniById.has(e.university_id) && <UniTag uni={uniById.get(e.university_id)!} />}
                            {e.origin === 'manual' && <Badge tone="neutral">додано вручну</Badge>}
                          </div>
                        </td>
                        <td className={td}>{e.provider ?? '—'}</td>
                        <td className={`${td} whitespace-nowrap`}>
                          {eventDates(e)}
                          {e.starts_on && e.dates_text && <p className="mt-0.5 whitespace-normal text-xs text-ink-soft">{e.dates_text}</p>}
                          {!isMaterial(e.item_type) && (
                            <p className="mt-0.5 text-xs text-ink-soft">
                              {FORMAT_LABELS[e.format]}
                              {e.city && e.format !== 'online' ? `, ${e.city}` : ''}
                            </p>
                          )}
                        </td>
                        <td className={`${td} min-w-[260px] max-w-md`}>
                          {e.summary && <p className="text-xs leading-relaxed text-ink-soft">{e.summary}</p>}
                          {e.value && (
                            <p className="mt-1.5 text-xs leading-relaxed text-ink">
                              <span className="font-semibold">Для нас: </span>
                              {e.value}
                            </p>
                          )}
                          {!e.summary && !e.value && <span className="text-ink-soft">—</span>}
                        </td>
                        <td className={td}>
                          {e.is_free && (!e.price || /безкошт|free/i.test(e.price)) ? <Badge tone="ok">{e.price ?? 'Безкоштовно'}</Badge> : priceLabel(e)}
                        </td>
                        <td className={td}>
                          <EventLink e={e} uniName={uniName} />
                        </td>
                        <td className={`${td} whitespace-nowrap text-right`}>
                          <EditLink id={e.id} />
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
