import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { appUrl } from '@/lib/env';
import { Badge, Card, PageHeader } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import { questionAverages, roundLabel, roundStats, ROUNDS, surveyScore, type AQuestion, type Answers, type QuestionStat, type Round } from '@/lib/adaptation';
import { CANDIDATE_MAIL_BLOCKED } from '@/lib/candidate-mail';
import { CopyLink, QuestionsEditor } from './client';

export const metadata: Metadata = { title: 'Онбординг' };

type Survey = {
  id: string;
  application_id: string;
  candidate_id: string;
  round: Round;
  due_on: string;
  token: string;
  status: string;
  sent_at: string | null;
  completed_at: string | null;
  filled_by: string | null;
  questions: AQuestion[] | null;
  answers: Answers | null;
  candidates: { full_name: string; phone: string | null } | null;
  applications: { hired_at: string | null; vacancies: { title: string } | null } | null;
};

const STATUS: Record<string, { label: string; tone: 'neutral' | 'ok' | 'warn' | 'danger' }> = {
  pending: { label: 'очікує', tone: 'neutral' },
  sent: { label: 'надіслано', tone: 'warn' },
  completed: { label: 'заповнено', tone: 'ok' },
  cancelled: { label: 'скасовано', tone: 'neutral' },
};
const fmt = (n: number | null) => (n == null ? '—' : n.toFixed(1).replace('.', ','));

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 shadow-card">
      <p className="text-xs font-semibold text-ink-soft">{label}</p>
      <p className="mt-1 text-3xl font-bold tabular-nums">{value}</p>
      {note && <p className="mt-1 text-[11px] text-ink-soft">{note}</p>}
    </div>
  );
}

const SCALE_NOTE = ['зовсім ні', 'скоріше ні', 'частково', 'скоріше так', 'повністю так'];

// Оцінка 1–5: стовпчики розподілу + середня і порівняння з іншими анкетами
function ScaleChart({ st, compare, round }: { st: Extract<QuestionStat, { kind: 'scale' }>; compare?: { avg1: number | null; avg2: number | null; avg3: number | null }; round: Round }) {
  const max = Math.max(1, ...st.counts);
  return (
    <Card className="flex flex-col">
      <h3 className="text-sm font-semibold">{st.text}</h3>
      <div className="mt-3 flex items-end gap-5">
        <div className="shrink-0">
          <p className="text-4xl font-bold tabular-nums tracking-tight">{fmt(st.avg)}</p>
          <p className="text-xs text-ink-soft">середня з 5 · {st.n} відп.</p>
        </div>
        <div className="flex h-28 flex-1 items-end gap-2" role="img" aria-label={`Розподіл оцінок: ${st.counts.map((c, i) => `${i + 1} — ${c}`).join(', ')}`}>
          {st.counts.map((c, i) => (
            <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`Оцінка ${i + 1} (${SCALE_NOTE[i]}): ${c}`}>
              <span className="text-[11px] font-semibold tabular-nums">{c || ''}</span>
              <span
                className="w-full rounded-t-lg"
                style={{ height: `${c ? Math.max(6, (c / max) * 100) : 2}%`, background: 'var(--chart-1)', opacity: 0.35 + i * 0.16 }}
              />
              <span className="text-[11px] text-ink-soft">{i + 1}</span>
            </div>
          ))}
        </div>
      </div>
      {compare && (
        <div className="mt-auto flex flex-wrap gap-2 pt-3 text-[11px]">
          {ROUNDS.map((r) => {
            const v = r === 1 ? compare.avg1 : r === 2 ? compare.avg2 : compare.avg3;
            return (
              <span key={r} className={`rounded-full px-2 py-0.5 ${r === round ? 'bg-accent-soft font-semibold text-accent-strong' : 'bg-panel text-ink-soft'}`}>
                {roundLabel(r)}: {fmt(v)}
              </span>
            );
          })}
        </div>
      )}
    </Card>
  );
}

// Варіанти / так-ні: кільцева діаграма з легендою
function ChoiceChart({ st }: { st: Extract<QuestionStat, { kind: 'choice' | 'yesno' }> }) {
  const total = st.items.reduce((a, b) => a + b.count, 0) || 1;
  const r = 46;
  const c = 2 * Math.PI * r;
  let acc = 0;
  const color = (i: number) => (st.kind === 'yesno' ? (i === 0 ? 'var(--chart-1)' : 'var(--chart-2)') : `var(--chart-${(i % 8) + 1})`);
  return (
    <Card>
      <h3 className="text-sm font-semibold">{st.text}</h3>
      <div className="mt-3 flex flex-wrap items-center gap-5">
        <svg viewBox="0 0 120 120" className="h-32 w-32 shrink-0 -rotate-90" role="img" aria-label={st.items.map((it) => `${it.name}: ${it.count}`).join(', ')}>
          <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-panel)" strokeWidth="20" />
          {st.items.map((it, i) => {
            const len = (it.count / total) * c;
            const el = it.count ? (
              <circle key={it.name} cx="60" cy="60" r={r} fill="none" stroke={color(i)} strokeWidth="20" strokeDasharray={`${Math.max(0, len - (st.items.filter((x) => x.count).length > 1 ? 2 : 0))} ${c}`} strokeDashoffset={-acc}>
                <title>{`${it.name}: ${it.count}`}</title>
              </circle>
            ) : null;
            acc += len;
            return el;
          })}
        </svg>
        <ul className="min-w-36 flex-1 space-y-1.5 text-sm">
          {st.items.map((it, i) => (
            <li key={it.name} className="flex items-center gap-2">
              <span className="h-3 w-3 shrink-0 rounded-full border-2" style={{ borderColor: color(i) }} aria-hidden />
              <span className="flex-1">{it.name}</span>
              <b className="tabular-nums">{it.count}</b>
              <span className="w-10 text-right text-xs text-ink-soft tabular-nums">{Math.round((it.count / total) * 100)}%</span>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

export default async function AdaptationPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission('applications.read');
  const sp = await searchParams;
  const tab = (Array.isArray(sp.tab) ? sp.tab[0] : sp.tab) ?? 'people';
  const supabase = await createClient();
  const [{ data }, { data: qs }] = await Promise.all([
    supabase
      .from('adaptation_surveys')
      .select('id, application_id, candidate_id, round, due_on, token, status, sent_at, completed_at, filled_by, questions, answers, candidates(full_name, phone), applications(hired_at, vacancies(title))')
      .neq('status', 'cancelled')
      .order('due_on', { ascending: false })
      .limit(1500),
    supabase.from('adaptation_questions').select('id, round, sort_order, text, kind, options').eq('is_active', true).order('sort_order'),
  ]);
  const surveys = (data ?? []) as unknown as Survey[];
  const canFill = can(session.permissions, 'applications.update');
  const canSettings = can(session.permissions, 'settings.manage');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());

  // Працівники: усі три анкети в одному рядку
  const people = new Map<string, { by: Partial<Record<Round, Survey>>; base: Survey }>();
  for (const s of surveys) {
    const row = people.get(s.application_id) ?? { by: {}, base: s };
    row.by[s.round] = s;
    people.set(s.application_id, row);
  }
  const done = surveys.filter((s) => s.status === 'completed');
  const stats = (r: Round) => {
    const all = surveys.filter((s) => s.round === r);
    const completed = all.filter((s) => s.status === 'completed');
    const due = all.filter((s) => s.due_on <= today);
    const scores = completed.map((s) => surveyScore(s)).filter((x): x is number => x != null);
    return {
      all: all.length,
      done: completed.length,
      due: due.length,
      overdue: all.filter((s) => s.status !== 'completed' && s.due_on < today).length,
      avg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      completed,
    };
  };
  const perRound = Object.fromEntries(ROUNDS.map((r) => [r, stats(r)])) as Record<Round, ReturnType<typeof stats>>;
  const averages = new Map(questionAverages(done).map((q) => [q.text.trim().toLowerCase(), q]));

  const cell = (s?: Survey) => {
    if (!s) return <span className="text-ink-soft">—</span>;
    const st = STATUS[s.status] ?? STATUS.pending;
    const score = surveyScore(s);
    const late = s.status !== 'completed' && s.due_on < today;
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={late ? 'danger' : st.tone}>{late && s.status === 'pending' ? 'прострочено' : st.label}</Badge>
          {score != null && <b className="tabular-nums">{fmt(score)} / 5</b>}
        </div>
        <div className="text-[11px] text-ink-soft">
          {s.status === 'completed' ? `${formatDate(s.completed_at!)} · ${s.filled_by === 'hr' ? 'заповнив HR' : 'заповнив працівник'}` : `дата: ${formatDate(s.due_on)}`}
        </div>
        {s.status !== 'completed' && (
          <div className="flex flex-wrap gap-3">
            <CopyLink url={`${appUrl()}/survey/${s.token}`} />
            {canFill && (
              <Link href={`/adaptation/fill/${s.id}`} className="text-xs text-accent-strong underline">
                заповнити за працівника
              </Link>
            )}
          </div>
        )}
      </div>
    );
  };

  const tabs: [string, string][] = [
    ['people', 'Працівники'],
    ...ROUNDS.map((r): [string, string] => [`r${r}`, `Анкетування ${roundLabel(r)}`]),
    ...(canSettings ? [['questions', 'Питання анкети'] as [string, string]] : []),
  ];
  const round = (/^r[123]$/.test(tab) ? Number(tab.slice(1)) : null) as Round | null;

  return (
    <>
      <PageHeader
        title="Онбординг"
        description="Після переходу кандидата на етап «Працевлаштований» CRM планує три анкети: через 30, 60 і 90 днів. Працівник отримує лист із посиланням; якщо не заповнив за 5 днів — HR отримує нагадування зателефонувати."
      />
      {CANDIDATE_MAIL_BLOCKED && (
        <p className="mb-4 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn">
          Поки листи кандидатам вимкнено на час тестування, анкети працівникам не надсилаються — HR отримує нагадування заповнити анкету під час розмови або надіслати посилання в месенджер.
        </p>
      )}

      {/* Модулі анкетування 30 / 60 / 90 днів */}
      <div className="mb-5 grid gap-4 md:grid-cols-3">
        {ROUNDS.map((r) => {
          const st = perRound[r];
          const pct = st.due ? Math.round((st.done / st.due) * 100) : 0;
          const C = 2 * Math.PI * 26;
          return (
            <Link
              key={r}
              href={`/adaptation?tab=r${r}`}
              className={`glass flex items-center gap-4 rounded-3xl bg-white p-5 shadow-card transition hover:-translate-y-0.5 ${round === r ? 'ring-2 ring-accent' : ''}`}
            >
              <svg viewBox="0 0 64 64" className="h-16 w-16 shrink-0 -rotate-90" role="img" aria-label={`Заповнено ${pct}%`}>
                <circle cx="32" cy="32" r="26" fill="none" stroke="var(--color-panel)" strokeWidth="7" />
                <circle cx="32" cy="32" r="26" fill="none" stroke="var(--chart-1)" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(C * pct) / 100} ${C}`} />
              </svg>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Анкетування</p>
                <p className="text-xl font-bold tracking-tight">{roundLabel(r)}</p>
                <p className="mt-0.5 text-xs text-ink-soft">
                  заповнено {st.done} з {st.due} · оцінка <b className="text-ink">{fmt(st.avg)}</b>
                  {st.overdue ? <span className="text-danger"> · прострочено {st.overdue}</span> : null}
                </p>
              </div>
            </Link>
          );
        })}
      </div>

      <nav className="mb-4 inline-flex flex-wrap rounded-2xl bg-white p-1 shadow-card">
        {tabs.map(([k, l]) => (
          <Link key={k} href={`/adaptation?tab=${k}`} className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`}>
            {l}
          </Link>
        ))}
      </nav>

      {tab === 'people' && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[1000px] text-sm">
            <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
              <tr>
                <th className="px-4 py-3 font-medium">Працівник</th>
                <th className="px-3 py-3 font-medium">Посада</th>
                <th className="px-3 py-3 font-medium">Вихід на роботу</th>
                {ROUNDS.map((r) => (
                  <th key={r} className="px-3 py-3 font-medium">Анкета {roundLabel(r)}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {people.size === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-ink-soft">Анкет поки немає. Вони з’являться, щойно кандидата переведуть на етап «Працевлаштований».</td>
                </tr>
              )}
              {[...people.values()].map(({ base, by }) => (
                <tr key={base.application_id} className="align-top">
                  <td className="px-4 py-3">
                    <Link href={`/candidates/${base.candidate_id}`} className="font-medium hover:underline">{base.candidates?.full_name}</Link>
                    {base.candidates?.phone && <span className="block text-xs text-ink-soft">{base.candidates.phone}</span>}
                  </td>
                  <td className="px-3 py-3">{base.applications?.vacancies?.title ?? '—'}</td>
                  <td className="px-3 py-3 text-xs">{base.applications?.hired_at ? formatDate(base.applications.hired_at) : '—'}</td>
                  {ROUNDS.map((r) => (
                    <td key={r} className="px-3 py-3">{cell(by[r])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {round && (() => {
        const st = perRound[round];
        const qstats = roundStats(st.completed.map((s) => ({ ...s, who: s.candidates?.full_name ?? '', at: s.completed_at })));
        const charts = qstats.filter((q): q is Exclude<QuestionStat, { kind: 'text' }> => q.kind !== 'text');
        const texts = qstats.filter((q): q is Extract<QuestionStat, { kind: 'text' }> => q.kind === 'text');
        return (
          <div className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Tile label="Заповнено анкет" value={String(st.done)} note={`з ${st.due}, для яких настав час (усього заплановано ${st.all})`} />
              <Tile label="Частка відповідей" value={st.due ? `${Math.round((st.done / st.due) * 100)}%` : '—'} />
              <Tile label="Середня оцінка" value={fmt(st.avg)} note="з 5 балів, по всіх питаннях-оцінках" />
              <Tile label="Прострочено" value={String(st.overdue)} note="дата настала, анкету не заповнено" />
            </div>
            {charts.length === 0 ? (
              <Card>
                <p className="text-sm text-ink-soft">Ще немає заповнених анкет {roundLabel(round)}. Графіки з’являться після перших відповідей.</p>
              </Card>
            ) : (
              <div className="grid gap-5 md:grid-cols-2">
                {charts.map((q) =>
                  q.kind === 'scale' ? (
                    <ScaleChart key={q.text} st={q} round={round} compare={averages.get(q.text.trim().toLowerCase())} />
                  ) : (
                    <ChoiceChart key={q.text} st={q} />
                  ),
                )}
              </div>
            )}
            {texts.map((q) => (
              <Card key={q.text}>
                <h3 className="mb-3 text-sm font-semibold">{q.text}</h3>
                <ul className="space-y-2">
                  {q.answers.slice(0, 40).map((a, i) => (
                    <li key={i} className="rounded-xl bg-panel px-3 py-2 text-sm">
                      <p className="whitespace-pre-wrap">{a.text}</p>
                      <p className="mt-1 text-[11px] text-ink-soft">
                        {a.who}
                        {a.at ? ` · ${formatDate(a.at)}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              </Card>
            ))}
          </div>
        );
      })()}

      {tab === 'questions' && canSettings && (
        <Card>
          <h2 className="text-lg font-bold">Питання анкети</h2>
          <p className="mb-2 text-xs text-ink-soft">
            Порядок — число (менше — вище). «Усі анкети» — питання є в анкетах 30, 60 і 90 днів. Зміни діють для анкет, які ще не відкривались і не надсилались.
          </p>
          <QuestionsEditor questions={(qs ?? []) as AQuestion[]} />
        </Card>
      )}
    </>
  );
}
