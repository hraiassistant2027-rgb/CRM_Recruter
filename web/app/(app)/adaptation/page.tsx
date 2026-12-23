import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { appUrl } from '@/lib/env';
import { Badge, Card, PageHeader } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import { questionAverages, roundLabel, roundStats, ROUNDS, surveyScore, type AQuestion, type Answers, type QuestionStat, type Round } from '@/lib/adaptation';
import { ChoiceChart, fmt, ScaleChart, TextAnswers, Tile } from '@/components/survey-charts';
import { CANDIDATE_MAIL_BLOCKED } from '@/lib/candidate-mail';
import { CopyLink, QuestionsEditor } from './client';
import { DeleteResponse, FormControls } from './forms/client';
import { dailyCounts, FORM_STATUS, FORM_TEMPLATES, formSummary, type FormResponse, type OnboardingForm } from '@/lib/onboarding-forms';
import { ClipboardList, Plus } from 'lucide-react';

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

  // Власні опитувальники (конструктор): бачать ті, хто веде кандидатів
  const [{ data: formRows }, { data: respRows }] = canFill
    ? await Promise.all([
        supabase.from('onboarding_forms').select('id, title, description, questions, status, anonymous, token, created_at, updated_at').order('created_at', { ascending: false }).limit(200),
        supabase.from('onboarding_form_responses').select('id, form_id, respondent_name, questions, answers, filled_by, created_at').order('created_at', { ascending: false }).limit(5000),
      ])
    : [{ data: [] }, { data: [] }];
  const forms = (formRows ?? []) as OnboardingForm[];
  const responses = (respRows ?? []) as FormResponse[];
  const respByForm = new Map<string, FormResponse[]>();
  for (const r of responses) respByForm.set(r.form_id, [...(respByForm.get(r.form_id) ?? []), r]);
  const formLink = (f: OnboardingForm) => `${appUrl()}/survey/f/${f.token}`;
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
    ...(canFill ? [['forms', `Опитувальники${forms.length ? ` · ${forms.length}` : ''}`] as [string, string]] : []),
    ...(canSettings ? [['questions', 'Питання анкети'] as [string, string]] : []),
  ];
  const openForm = tab.startsWith('f-') ? forms.find((f) => f.id === tab.slice(2)) ?? null : null;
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

      {/* Власні опитувальники колег — плитки з результатами */}
      {canFill && (
        <section className="mb-5" aria-labelledby="own-forms">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="own-forms" className="text-sm font-bold uppercase tracking-wide text-ink-soft">Власні опитувальники</h2>
            <Link href="/adaptation?tab=forms" className="text-xs text-ink-soft underline hover:text-ink">усі опитувальники і шаблони</Link>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {forms
              .filter((f) => f.status !== 'draft')
              .slice(0, 7)
              .map((f) => {
                const rs = respByForm.get(f.id) ?? [];
                const sm = formSummary(rs);
                const days = dailyCounts(rs);
                const peak = Math.max(1, ...days);
                const pct = sm.avg != null ? (sm.avg / 5) * 100 : 0;
                const C = 2 * Math.PI * 22;
                return (
                  <Link
                    key={f.id}
                    href={`/adaptation?tab=f-${f.id}`}
                    className={`glass flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-card transition hover:-translate-y-0.5 ${openForm?.id === f.id ? 'ring-2 ring-accent' : ''}`}
                  >
                    <div className="flex items-start gap-3">
                      <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0 -rotate-90" role="img" aria-label={sm.avg != null ? `Середня оцінка ${fmt(sm.avg)} з 5` : 'Ще немає оцінок'}>
                        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--color-panel)" strokeWidth="6" />
                        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--chart-2)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(C * pct) / 100} ${C}`} />
                        <text x="28" y="28" transform="rotate(90 28 28)" textAnchor="middle" dominantBaseline="central" className="fill-current text-[13px] font-bold">
                          {sm.avg != null ? fmt(sm.avg) : '—'}
                        </text>
                      </svg>
                      <div className="min-w-0">
                        <p className="line-clamp-2 font-bold leading-snug tracking-tight">{f.title}</p>
                        <p className="mt-0.5 text-xs text-ink-soft">
                          {sm.count} відп.{sm.week ? <span className="text-ok"> · +{sm.week} за тиждень</span> : null}
                          {f.status === 'closed' ? ' · завершено' : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex h-8 items-end gap-0.5" role="img" aria-label={`Відповіді за 14 днів: ${days.join(', ')}`}>
                      {days.map((d, i) => (
                        <span key={i} className="flex-1 rounded-sm" style={{ height: `${d ? Math.max(15, (d / peak) * 100) : 6}%`, background: d ? 'var(--chart-2)' : 'var(--color-panel)' }} />
                      ))}
                    </div>
                  </Link>
                );
              })}
            <Link
              href="/adaptation?tab=forms"
              className="flex min-h-32 flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-line p-5 text-center text-sm font-semibold text-ink-soft transition hover:-translate-y-0.5 hover:border-accent hover:text-ink"
            >
              <span className="grid h-10 w-10 place-items-center rounded-full bg-accent-soft text-accent-strong">
                <Plus className="h-5 w-5" aria-hidden />
              </span>
              Створити опитувальник
            </Link>
          </div>
        </section>
      )}

      <nav className="mb-4 inline-flex flex-wrap rounded-2xl bg-white p-1 shadow-card">
        {tabs.map(([k, l]) => (
          <Link key={k} href={`/adaptation?tab=${k}`} className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab === k || (k === 'forms' && openForm) ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`}>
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

      {tab === 'forms' && canFill && (
        <div className="space-y-5">
          <Card>
            <h2 className="text-lg font-bold">Створити опитувальник</h2>
            <p className="mb-4 text-xs text-ink-soft">Почніть з чистого аркуша або з готового шаблону — усі питання можна змінити.</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Link href="/adaptation/forms/new" className="flex flex-col gap-2 rounded-2xl bg-accent p-4 text-on-accent shadow-card transition hover:-translate-y-0.5">
                <Plus className="h-6 w-6" aria-hidden />
                <span className="font-bold">З чистого аркуша</span>
                <span className="text-xs opacity-80">власні питання</span>
              </Link>
              {FORM_TEMPLATES.map((t) => (
                <Link key={t.key} href={`/adaptation/forms/new?template=${t.key}`} className="flex flex-col gap-2 rounded-2xl bg-panel p-4 shadow-card transition hover:-translate-y-0.5">
                  <ClipboardList className="h-6 w-6 text-accent-strong" aria-hidden />
                  <span className="font-bold leading-snug">{t.title}</span>
                  <span className="text-xs text-ink-soft">шаблон · {t.questions.length} питань</span>
                </Link>
              ))}
            </div>
          </Card>
          <Card className="overflow-x-auto p-0">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
                <tr>
                  <th className="px-4 py-3 font-medium">Опитувальник</th>
                  <th className="px-3 py-3 font-medium">Стан</th>
                  <th className="px-3 py-3 font-medium">Відповіді</th>
                  <th className="px-3 py-3 font-medium">Оцінка</th>
                  <th className="px-3 py-3 font-medium">Дії</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {forms.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-ink-soft">Опитувальників ще немає — створіть перший вище.</td>
                  </tr>
                )}
                {forms.map((f) => {
                  const sm = formSummary(respByForm.get(f.id) ?? []);
                  const st = FORM_STATUS[f.status];
                  return (
                    <tr key={f.id} className="align-top">
                      <td className="px-4 py-3">
                        <Link href={`/adaptation?tab=f-${f.id}`} className="font-semibold hover:underline">{f.title}</Link>
                        <span className="block text-xs text-ink-soft">
                          {f.questions.length} питань{f.anonymous ? ' · анонімне' : ''} · створено {formatDate(f.created_at)}
                        </span>
                      </td>
                      <td className="px-3 py-3"><Badge tone={st.tone}>{st.label}</Badge></td>
                      <td className="px-3 py-3 tabular-nums">
                        <b>{sm.count}</b>
                        {sm.last && <span className="block text-[11px] text-ink-soft">остання {formatDate(sm.last)}</span>}
                      </td>
                      <td className="px-3 py-3 tabular-nums">{sm.avg != null ? `${fmt(sm.avg)} / 5` : '—'}</td>
                      <td className="space-y-2 px-3 py-3">
                        <div className="flex flex-wrap items-center gap-3 text-xs">
                          <Link href={`/adaptation/forms/${f.id}`} className="text-accent-strong underline">редагувати</Link>
                          {f.status === 'active' && <CopyLink url={formLink(f)} />}
                          {f.status === 'active' && <Link href={`/adaptation/forms/${f.id}/fill`} className="text-accent-strong underline">заповнити за колегу</Link>}
                        </div>
                        <FormControls id={f.id} status={f.status} title={f.title} responses={sm.count} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {openForm && (() => {
        const f = openForm;
        const rs = respByForm.get(f.id) ?? [];
        const sm = formSummary(rs);
        const qstats = roundStats(rs.map((r) => ({ round: 0, questions: r.questions, answers: r.answers, who: f.anonymous ? '' : (r.respondent_name ?? ''), at: r.created_at })));
        const charts = qstats.filter((q): q is Exclude<QuestionStat, { kind: 'text' }> => q.kind !== 'text');
        const texts = qstats.filter((q): q is Extract<QuestionStat, { kind: 'text' }> => q.kind === 'text');
        const st = FORM_STATUS[f.status];
        return (
          <div className="space-y-5">
            <Card className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold tracking-tight">{f.title}</h2>
                  <Badge tone={st.tone}>{st.label}</Badge>
                  {f.anonymous && <Badge>анонімне</Badge>}
                </div>
                {f.description && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-soft">{f.description}</p>}
                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
                  <Link href={`/adaptation/forms/${f.id}`} className="text-accent-strong underline">редагувати питання</Link>
                  {f.status === 'active' && <CopyLink url={formLink(f)} />}
                  {f.status === 'active' && <Link href={`/adaptation/forms/${f.id}/fill`} className="text-accent-strong underline">заповнити за колегу</Link>}
                </div>
              </div>
              <FormControls id={f.id} status={f.status} title={f.title} responses={sm.count} />
            </Card>
            {f.status === 'draft' && (
              <p className="rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn">Це чернетка — посилання запрацює, коли ви натиснете «Запустити».</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Tile label="Відповідей" value={String(sm.count)} note={sm.week ? `+${sm.week} за останній тиждень` : undefined} />
              <Tile label="Середня оцінка" value={fmt(sm.avg)} note="з 5 балів, по всіх питаннях-оцінках" />
              <Tile label="Питань" value={String(f.questions.length)} />
              <Tile label="Остання відповідь" value={sm.last ? formatDate(sm.last) : '—'} />
            </div>
            {rs.length === 0 ? (
              <Card>
                <p className="text-sm text-ink-soft">
                  Відповідей ще немає. Скопіюйте посилання і надішліть колегам у месенджер або пошту — графіки з’являться після перших відповідей.
                </p>
              </Card>
            ) : (
              <>
                {charts.length > 0 && (
                  <div className="grid gap-5 md:grid-cols-2">
                    {charts.map((q) => (q.kind === 'scale' ? <ScaleChart key={q.text} st={q} /> : <ChoiceChart key={q.text} st={q} />))}
                  </div>
                )}
                {texts.map((q) => (
                  <TextAnswers key={q.text} st={q} />
                ))}
                <Card className="overflow-x-auto p-0">
                  <h3 className="px-4 pt-4 text-sm font-semibold">Хто відповів</h3>
                  <table className="mt-2 w-full min-w-[560px] text-sm">
                    <thead className="border-y border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
                      <tr>
                        <th className="px-4 py-2 font-medium">{f.anonymous ? 'Відповідь' : 'Колега'}</th>
                        <th className="px-3 py-2 font-medium">Дата</th>
                        <th className="px-3 py-2 font-medium">Оцінка</th>
                        <th className="px-3 py-2 font-medium">Як заповнено</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {rs.map((r, i) => {
                        const score = surveyScore({ round: 0, questions: r.questions, answers: r.answers });
                        return (
                          <tr key={r.id}>
                            <td className="px-4 py-2">{f.anonymous ? `Анонімна відповідь №${rs.length - i}` : (r.respondent_name ?? '—')}</td>
                            <td className="px-3 py-2 text-xs">{formatDate(r.created_at)}</td>
                            <td className="px-3 py-2 tabular-nums">{score != null ? `${fmt(score)} / 5` : '—'}</td>
                            <td className="px-3 py-2 text-xs text-ink-soft">{r.filled_by === 'hr' ? 'заповнив HR' : 'за посиланням'}</td>
                            <td className="px-3 py-2 text-right"><DeleteResponse id={r.id} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </Card>
              </>
            )}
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
