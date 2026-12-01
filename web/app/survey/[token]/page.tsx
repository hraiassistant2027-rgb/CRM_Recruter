import type { Metadata } from 'next';
import { createAdminClient } from '@/lib/supabase/admin';
import { questionsFor, type AQuestion, type Answers, type Round } from '@/lib/adaptation';
import { SurveyForm } from '@/components/survey-form';
import { submitSurveyByToken } from '../actions';

export const metadata: Metadata = { title: 'Анкета адаптації', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// Публічна сторінка анкети: працівник відкриває її з листа (вхід у CRM не потрібен)
export default async function SurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createAdminClient();
  const { data: s } = /^[0-9a-f]{64}$/.test(token)
    ? await admin.from('adaptation_surveys').select('id, workspace_id, round, status, questions, candidates(full_name)').eq('token', token).maybeSingle()
    : { data: null };
  const box = (children: React.ReactNode) => (
    <main className="min-h-screen bg-surface px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-5">{children}</div>
    </main>
  );
  if (!s || s.status === 'cancelled') return box(<div className="rounded-3xl bg-white p-8 text-center shadow-card">Посилання недійсне або анкету скасовано.</div>);
  if (s.status === 'completed') return box(<div className="rounded-3xl bg-white p-8 text-center shadow-card">Анкету вже заповнено. Дякуємо за відповіді!</div>);

  let questions = s.questions as AQuestion[] | null;
  if (!questions) {
    const { data: qs } = await admin.from('adaptation_questions').select('id, round, sort_order, text, kind, options').eq('workspace_id', s.workspace_id).eq('is_active', true);
    questions = questionsFor((qs ?? []) as AQuestion[], s.round as Round);
    await admin.from('adaptation_surveys').update({ questions }).eq('id', s.id).is('questions', null);
  }
  const name = (s.candidates as unknown as { full_name: string } | null)?.full_name ?? '';
  const { data: ws } = await admin.from('workspaces').select('name, theme').eq('id', s.workspace_id).maybeSingle();

  async function submit(answers: Answers) {
    'use server';
    return submitSurveyByToken(token, answers);
  }

  return (
    <div data-theme={(ws as { theme: string } | null)?.theme ?? 'kan'}>
      {box(
        <>
          <header className="rounded-3xl bg-soft p-6 shadow-card">
            <p className="text-sm font-semibold text-accent-strong">{(ws as { name: string } | null)?.name ?? 'KAN'}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">{s.round === 1 ? 'Ваші перші 30 днів у команді' : s.round === 2 ? '60 днів у команді' : '90 днів у команді'}</h1>
            <p className="mt-2 text-sm text-ink-soft">
              {name ? `${name.split(/\s+/)[1] ?? name}, д` : 'Д'}якуємо, що знаходите хвилинку! Оцініть від 1 до 5, де 1 — зовсім ні, 5 — повністю так. Відповіді бачить лише HR-служба.
            </p>
          </header>
          <SurveyForm questions={questions} submit={submit} doneText="Дякуємо! Ваші відповіді збережено 💙" />
        </>,
      )}
    </div>
  );
}
