// Блок показників простору на дашборді: кандидати за джерелами, відкриті вакансії за юрособами, активні відгуки.
// Використовується для поточного простору і (у KAN) для дашборду HomeHub під основним.
import { createClient } from '@/lib/supabase/server';
import { can, type Permissions } from '@/lib/permissions';
import { switchHref, type WorkspaceCode } from '@/lib/workspace';
import { NavLink } from '@/components/nav-link';
import { kyivToDate, todayKyiv } from '@/lib/time';
import { BarChart3, Briefcase, Users, Workflow } from 'lucide-react';

type Supa = Awaited<ReturnType<typeof createClient>>;

async function countOf(sb: Supa, table: string, filter?: (q: any) => any): Promise<number | null> {
  let query = sb.from(table).select('id', { count: 'exact', head: true });
  if (filter) query = filter(query);
  const { count, error } = await query;
  return error ? null : (count ?? 0);
}

export async function WorkspaceStats({
  ws,
  current,
  permissions,
  title = 'Рекрутинг сьогодні',
  compact = false,
  banner,
}: {
  ws: WorkspaceCode;
  current: WorkspaceCode;
  permissions: Permissions;
  title?: string;
  compact?: boolean;
  // Шапка простору — стає верхньою частиною цього модуля
  banner?: { src: string; alt: string; w: number; h: number; attached?: boolean };
}) {
  const sb = await createClient({ workspace: ws });
  const p = permissions;
  // Нові кандидати: з 1-го числа місяця і сьогодні (за київським часом)
  const today = todayKyiv();
  const dayStart = kyivToDate(today, '00:00')!.toISOString();
  const monthStart = kyivToDate(`${today.slice(0, 8)}01`, '00:00')!.toISOString();
  const readC = can(p, 'candidates.read');
  const [candidates, openVacancies, activeApplications, newMonth, newToday] = await Promise.all([
    readC ? countOf(sb, 'candidates', (q) => q.is('deleted_at', null)) : Promise.resolve(null),
    can(p, 'vacancies.read') ? countOf(sb, 'vacancies', (q) => q.eq('status', 'open')) : Promise.resolve(null),
    can(p, 'applications.read') ? countOf(sb, 'applications', (q) => q.is('closed_at', null)) : Promise.resolve(null),
    readC ? countOf(sb, 'candidates', (q) => q.is('deleted_at', null).gte('created_at', monthStart)) : Promise.resolve(null),
    readC ? countOf(sb, 'candidates', (q) => q.is('deleted_at', null).gte('created_at', dayStart)) : Promise.resolve(null),
  ]);

  // Кандидати за джерелами
  let sourceStats: { name: string; color: string; count: number }[] = [];
  if (candidates !== null) {
    const [{ data: counts }, { data: sources }] = await Promise.all([
      sb.rpc('candidate_source_counts'),
      sb.from('sources').select('id, name, color, sort_order').order('sort_order'),
    ]);
    const byId = new Map(((counts ?? []) as { source_id: string | null; cnt: number }[]).map((c) => [c.source_id ?? 'none', Number(c.cnt)]));
    sourceStats = ((sources ?? []) as { id: string; name: string; color: string }[])
      .map((s) => ({ name: s.name, color: s.color, count: byId.get(s.id) ?? 0 }))
      .filter((s) => s.count > 0)
      .sort((a, b) => b.count - a.count);
    const none = byId.get('none') ?? 0;
    if (none) sourceStats.push({ name: 'Без джерела', color: '#D1D5DB', count: none });
  }

  // Відкриті вакансії з кольором юрособи, згруповані по кольорах
  let vacancyList: { id: string; title: string; color: string }[] = [];
  if (openVacancies !== null) {
    const [{ data: vacs }, { data: entities }] = await Promise.all([
      sb.from('vacancies').select('id, title, legal_entity_id').eq('status', 'open').limit(500),
      sb.from('legal_entities').select('id, color, sort_order, name').order('sort_order').order('name'),
    ]);
    const order = new Map(((entities ?? []) as { id: string; color: string }[]).map((e, i) => [e.id, { i, color: e.color }]));
    vacancyList = ((vacs ?? []) as { id: string; title: string; legal_entity_id: string | null }[])
      .map((v) => {
        const e = v.legal_entity_id ? order.get(v.legal_entity_id) : undefined;
        return { id: v.id, title: v.title, color: e?.color ?? '#D1D5DB', rank: e?.i ?? Number.MAX_SAFE_INTEGER };
      })
      .sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title, 'uk'))
      .map(({ id, title, color }) => ({ id, title, color }));
  }

  const href = (path: string) => (ws === current ? path : switchHref(ws, path));
  const stats = [
    { label: 'Кандидатів у базі', value: candidates, path: '/candidates', Icon: Users },
    { label: 'Відкритих вакансій', value: openVacancies, path: '/vacancies', Icon: Briefcase },
    { label: 'Активних відгуків у воронці', value: activeApplications, path: '/pipeline', Icon: Workflow },
  ].filter((s) => s.value !== null);
  if (stats.length === 0) return null;

  const CAPTION: Record<string, string> = {
    '/candidates': 'у базі простору',
    '/vacancies': 'відкрито зараз',
    '/pipeline': 'кандидатів у воронках',
  };
  return (
    <div className="flex flex-col">
      {banner && (
        <div className={banner.attached ? 'overflow-hidden rounded-t-[28px] border border-b-0 border-[#d0ac85]' : 'mb-3'}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={banner.src} alt={banner.alt} width={banner.w} height={banner.h} className="block h-auto w-full select-none" draggable={false} />
        </div>
      )}
      <section
        className={
          banner?.attached
            ? 'flex-1 rounded-b-[28px] border border-t-0 border-[#d0ac85] bg-panel p-2 shadow-[0_14px_30px_-22px_rgb(110_80_40/0.45)]'
            : 'flex-1 rounded-[28px] bg-panel p-2 shadow-card'
        }
      >
        <h2 className={`stats-title flex items-center justify-center gap-2 font-semibold tracking-tight text-ink-soft ${compact ? 'py-2 text-base' : 'py-3 text-lg'}`}>
          <BarChart3 className="h-5 w-5 text-accent-strong" aria-hidden /> {title}
        </h2>
        <div className={`grid gap-2 ${compact ? 'sm:grid-cols-3' : 'sm:grid-cols-2 xl:grid-cols-3'}`}>
          {stats.map((s, i) => (
            <NavLink
              key={s.label}
              href={href(s.path)}
              className={`group flex h-[15.5rem] min-w-0 flex-col overflow-hidden rounded-3xl transition-shadow hover:shadow-card ${compact ? 'p-4' : 'p-6'} ${i === 1 ? 'bg-soft' : 'bg-white'}`}
            >
              <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 font-bold leading-snug text-ink ${compact ? 'text-sm' : 'text-base'}`}>
                <span className={`stat-icon grid shrink-0 place-items-center rounded-full bg-accent-soft text-accent-strong ${compact ? 'h-8 w-8' : 'h-9 w-9'}`} aria-hidden>
                  <s.Icon className={compact ? 'h-4 w-4' : 'h-[18px] w-[18px]'} />
                </span>
                {s.label}
                {i === 1 && <span className="badge-work rounded-md bg-ink px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">в роботі</span>}
              </p>
              {s.path === '/candidates' && newMonth !== null ? (
                <p className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
                  <span className="flex items-end gap-1.5" title="Нових кандидатів з 1-го числа місяця">
                    <span className={`font-bold leading-none tracking-tight tabular-nums ${compact ? 'text-4xl' : 'text-5xl'}`}>{newMonth}</span>
                    <span className="pb-1 text-xs leading-tight text-ink-soft">нових
                      <br />
                      за місяць</span>
                  </span>
                  <span className={`pb-0.5 font-light leading-none text-ink-soft ${compact ? 'text-3xl' : 'text-4xl'}`} aria-hidden>/</span>
                  <span className="flex items-end gap-1.5" title="Нових кандидатів сьогодні">
                    <span className={`font-bold leading-none tracking-tight tabular-nums text-accent-strong ${compact ? 'text-3xl' : 'text-4xl'}`}>{newToday ?? 0}</span>
                    <span className="pb-1 text-xs leading-tight text-ink-soft">сьогодні</span>
                  </span>
                  <span className="w-full text-xs text-ink-soft">усього в базі: <b className="text-ink tabular-nums">{s.value}</b></span>
                </p>
              ) : (
                <p className="mt-2 flex items-end gap-2">
                  <span className={`font-bold leading-none tracking-tight tabular-nums ${compact ? 'text-4xl' : 'text-5xl'}`}>{s.value}</span>
                  {!compact && <span className="pb-1 text-xs leading-tight text-ink-soft">{CAPTION[s.path]}</span>}
                </p>
              )}
              {s.path === '/candidates' && sourceStats.length > 0 && (
                <ul className={`grid min-h-0 flex-1 auto-cols-[minmax(0,1fr)] grid-flow-col grid-rows-4 content-start gap-x-5 gap-y-1.5 overflow-hidden ${compact ? 'mt-4 text-xs' : 'mt-5 text-sm'}`}>
                  {(sourceStats.length > 12 ? [...sourceStats.slice(0, 11), { name: `ще ${sourceStats.length - 11}…`, color: 'var(--chart-unknown)', count: sourceStats.slice(11).reduce((t, x) => t + x.count, 0) }] : sourceStats).map((src) => (
                    <li key={src.name} className="flex min-w-0 items-center gap-2" title={`${src.name}: ${src.count}`}>
                      <span className="inline-block h-3 w-3 shrink-0 rounded-full border-2 bg-transparent" style={{ borderColor: src.color }} aria-hidden />
                      <span className="flex-1 truncate">{src.name}</span>
                      <span className="font-semibold tabular-nums">{src.count}</span>
                    </li>
                  ))}
                </ul>
              )}
              {s.path === '/vacancies' && vacancyList.length > 0 && (
                <ul className={`grid min-h-0 flex-1 auto-cols-[minmax(0,1fr)] grid-flow-col grid-rows-4 content-start gap-x-5 gap-y-1.5 overflow-hidden ${compact ? 'mt-4 text-xs' : 'mt-5 text-sm'}`}>
                  {vacancyList.slice(0, 12).map((v) => (
                    <li key={v.id} className="flex min-w-0 items-center gap-2">
                      <span className="inline-block h-3 w-3 shrink-0 rounded-full border-2 bg-transparent" style={{ borderColor: v.color }} aria-hidden />
                      <span className="flex-1 truncate" title={v.title}>{v.title}</span>
                    </li>
                  ))}
                </ul>
              )}
            </NavLink>
          ))}
        </div>
      </section>
    </div>
  );
}
