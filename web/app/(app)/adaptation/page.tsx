import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { appUrl } from '@/lib/env';
import { Badge, Card, PageHeader } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import { choiceCounts, questionAverages, surveyScore, type AQuestion, type Answers } from '@/lib/adaptation';
import { CANDIDATE_MAIL_BLOCKED } from '@/lib/candidate-mail';
import { CopyLink, QuestionsEditor } from './client';

export const metadata: Metadata = { title: 'Адаптація' };

type Survey = {
  id: string;
  application_id: string;
  candidate_id: string;
  round: 1 | 2;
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
      .limit(1000),
    supabase.from('adaptation_questions').select('id, round, sort_order, text, kind, options').eq('is_active', true).order('sort_order'),
  ]);
  const surveys = (data ?? []) as unknown as Survey[];
  const canFill = can(session.permissions, 'applications.update');
  const canSettings = can(session.permissions, 'settings.manage');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(new Date());

  // Працівники: обидві анкети в одному рядку
  const people = new Map<string, { s1?: Survey; s2?: Survey; base: Survey }>();
  for (const s of surveys) {
    const row = people.get(s.application_id) ?? { base: s };
    if (s.round === 1) row.s1 = s;
    else row.s2 = s;
    people.set(s.application_id, row);
  }
  const done = surveys.filter((s) => s.status === 'completed');
  const due = surveys.filter((s) => s.due_on <= today);
  const avg = (round: number) => {
    const xs = done.filter((s) => s.round === round).map((s) => surveyScore(s)).filter((x): x is number => x != null);
    return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
  };
  const perQuestion = questionAverages(done);
  const choices = choiceCounts(done);
  const comments = done
    .flatMap((s) => (s.questions ?? []).filter((q) => q.kind === 'text' && s.answers?.[q.id]).map((q) => ({ id: `${s.id}${q.id}`, who: s.candidates?.full_name ?? '', round: s.round, text: String(s.answers![q.id]), at: s.completed_at })))
    .slice(0, 30);

  const cell = (s?: Survey) => {
    if (!s) return <span className="text-ink-soft">—</span>;
    const st = STATUS[s.status] ?? STATUS.pending;
    const score = surveyScore(s);
    return (
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={s.status !== 'completed' && s.due_on < today ? 'danger' : st.tone}>{s.status !== 'completed' && s.due_on < today && s.status === 'pending' ? 'прострочено' : st.label}</Badge>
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

  const tabs = [
    ['people', 'Працівники'],
    ['results', 'Результати'],
    ...(canSettings ? [['questions', 'Питання анкети']] : []),
  ];

  return (
    <>
      <PageHeader
        title="Адаптація"
        description="Після переходу кандидата на етап «Працевлаштований» CRM планує дві анкети: через 1 і через 2 місяці. Працівник отримує лист із посиланням; якщо не заповнив за 5 днів — HR отримує нагадування зателефонувати."
      />
      {CANDIDATE_MAIL_BLOCKED && (
        <p className="mb-4 rounded-2xl bg-warn-soft px-4 py-3 text-sm text-warn">
          Поки листи кандидатам вимкнено на час тестування, анкети працівникам не надсилаються — HR отримує нагадування заповнити анкету під час розмови або надіслати посилання в месенджер.
        </p>
      )}
      <nav className="mb-4 inline-flex rounded-2xl bg-white p-1 shadow-card">
        {tabs.map(([k, l]) => (
          <Link key={k} href={`/adaptation?tab=${k}`} className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel'}`}>
            {l}
          </Link>
        ))}
      </nav>

      {tab === 'people' && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
              <tr>
                <th className="px-4 py-3 font-medium">Працівник</th>
                <th className="px-3 py-3 font-medium">Посада</th>
                <th className="px-3 py-3 font-medium">Вихід на роботу</th>
                <th className="px-3 py-3 font-medium">Анкета 1-го місяця</th>
                <th className="px-3 py-3 font-medium">Анкета 2-го місяця</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {people.size === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-ink-soft">Анкет поки немає. Вони з’являться, щойно кандидата переведуть на етап «Працевлаштований».</td>
                </tr>
              )}
              {[...people.values()].map(({ base, s1, s2 }) => (
                <tr key={base.application_id} className="align-top">
                  <td className="px-4 py-3">
                    <Link href={`/candidates/${base.candidate_id}`} className="font-medium hover:underline">{base.candidates?.full_name}</Link>
                    {base.candidates?.phone && <span className="block text-xs text-ink-soft">{base.candidates.phone}</span>}
                  </td>
                  <td className="px-3 py-3">{base.applications?.vacancies?.title ?? '—'}</td>
                  <td className="px-3 py-3 text-xs">{base.applications?.hired_at ? formatDate(base.applications.hired_at) : '—'}</td>
                  <td className="px-3 py-3">{cell(s1)}</td>
                  <td className="px-3 py-3">{cell(s2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {tab === 'results' && (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tile label="Заповнено анкет" value={String(done.length)} note={`з ${due.length}, для яких настав час`} />
            <Tile label="Частка відповідей" value={due.length ? `${Math.round((done.length / due.length) * 100)}%` : '—'} />
            <Tile label="Середня оцінка · 1-й місяць" value={fmt(avg(1))} note="з 5 балів" />
            <Tile label="Середня оцінка · 2-й місяць" value={fmt(avg(2))} note="з 5 балів" />
          </div>
          <Card>
            <h2 className="text-lg font-bold">Оцінки за питаннями</h2>
            <p className="mb-4 text-xs text-ink-soft">Середня оцінка від 1 до 5: перший місяць проти другого. Падіння між місяцями — сигнал поговорити з працівником і керівником.</p>
            {perQuestion.length === 0 ? (
              <p className="text-sm text-ink-soft">Ще немає заповнених анкет.</p>
            ) : (
              <div className="space-y-4">
                {perQuestion.map((q) => (
                  <div key={q.text}>
                    <p className="mb-1 text-sm">{q.text}</p>
                    {[
                      [q.avg1, q.n1, '1-й міс.', 'var(--chart-1)'],
                      [q.avg2, q.n2, '2-й міс.', 'var(--chart-2)'],
                    ].map(([v, n, label, color]) => (
                      <div key={label as string} className="mt-1 flex items-center gap-2 text-xs">
                        <span className="w-16 shrink-0 text-ink-soft">{label as string}</span>
                        <span className="h-4 flex-1 overflow-hidden rounded-full bg-panel">
                          <span className="bar-3d block h-full rounded-full" style={{ width: `${v != null ? ((v as number) / 5) * 100 : 0}%`, background: color as string }} />
                        </span>
                        <b className="w-20 shrink-0 tabular-nums">
                          {fmt(v as number | null)} <span className="font-normal text-ink-soft">({n as number})</span>
                        </b>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </Card>
          {choices.length > 0 && (
            <div className="grid gap-5 md:grid-cols-2">
              {choices.map((c) => {
                const total = c.items.reduce((a, b) => a + b.count, 0);
                return (
                  <Card key={c.text}>
                    <h3 className="mb-3 text-sm font-semibold">{c.text}</h3>
                    {c.items.map((it, i) => (
                      <div key={it.name} className="mt-1.5 flex items-center gap-2 text-xs">
                        <span className="w-28 shrink-0 truncate">{it.name}</span>
                        <span className="h-4 flex-1 overflow-hidden rounded-full bg-panel">
                          <span className="block h-full rounded-full" style={{ width: `${(it.count / total) * 100}%`, background: `var(--chart-${(i % 8) + 1})` }} />
                        </span>
                        <b className="w-16 shrink-0 text-right tabular-nums">
                          {it.count} ({Math.round((it.count / total) * 100)}%)
                        </b>
                      </div>
                    ))}
                  </Card>
                );
              })}
            </div>
          )}
          <Card>
            <h2 className="mb-3 text-lg font-bold">Коментарі працівників</h2>
            {comments.length === 0 ? (
              <p className="text-sm text-ink-soft">Коментарів ще немає.</p>
            ) : (
              <ul className="space-y-2">
                {comments.map((c) => (
                  <li key={c.id} className="rounded-xl bg-panel px-3 py-2 text-sm">
                    <p className="whitespace-pre-wrap">{c.text}</p>
                    <p className="mt-1 text-[11px] text-ink-soft">
                      {c.who} · {c.round}-й місяць{c.at ? ` · ${formatDate(c.at)}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === 'questions' && canSettings && (
        <Card>
          <h2 className="text-lg font-bold">Питання анкети</h2>
          <p className="mb-2 text-xs text-ink-soft">
            Порядок — число (менше — вище). «Обидві анкети» — питання є і в 1-му, і в 2-му місяці. Зміни діють для анкет, які ще не відкривались і не надсилались.
          </p>
          <QuestionsEditor questions={(qs ?? []) as AQuestion[]} />
        </Card>
      )}
    </>
  );
}
