import type { Metadata } from 'next';
import { createAdminClient } from '@/lib/supabase/admin';
import type { AQuestion, Answers } from '@/lib/adaptation';
import { SurveyForm } from '@/components/survey-form';
import { submitFormByToken } from '../../actions';

export const metadata: Metadata = { title: 'Опитування', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

// Публічна сторінка власного опитувальника онбордингу: колега відкриває посилання (вхід у CRM не потрібен)
export default async function FormSurveyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const admin = createAdminClient();
  const { data: f } = /^[0-9a-f]{64}$/.test(token)
    ? await admin.from('onboarding_forms').select('id, workspace_id, title, description, status, anonymous, questions').eq('token', token).maybeSingle()
    : { data: null };
  const box = (children: React.ReactNode) => (
    <main className="min-h-screen bg-surface px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-5">{children}</div>
    </main>
  );
  if (!f || f.status === 'draft') return box(<div className="rounded-3xl bg-white p-8 text-center shadow-card">Посилання недійсне або опитування ще не запущено.</div>);
  if (f.status === 'closed') return box(<div className="rounded-3xl bg-white p-8 text-center shadow-card">Опитування вже завершено. Дякуємо!</div>);

  const { data: ws } = await admin.from('workspaces').select('name, theme').eq('id', f.workspace_id).maybeSingle();
  const questions = (f.questions ?? []) as AQuestion[];

  async function submit(answers: Answers, name: string) {
    'use server';
    return submitFormByToken(token, answers, name);
  }

  return (
    <div data-theme={(ws as { theme: string } | null)?.theme ?? 'kan'}>
      {box(
        <>
          <header className="rounded-3xl bg-soft p-6 shadow-card">
            <p className="text-sm font-semibold text-accent-strong">{(ws as { name: string } | null)?.name ?? 'KAN'}</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight">{f.title}</h1>
            {f.description && <p className="mt-2 whitespace-pre-wrap text-sm text-ink-soft">{f.description}</p>}
            <p className="mt-2 text-xs text-ink-soft">
              {questions.some((q) => q.kind === 'scale') ? 'Оцінки від 1 до 5: 1 — зовсім ні, 5 — повністю так. ' : ''}
              {f.anonymous ? 'Опитування анонімне — ваше ім’я не запитується.' : 'Відповіді бачить лише HR-служба.'}
            </p>
          </header>
          <SurveyForm questions={questions} submit={submit} askName={!f.anonymous} doneText="Дякуємо! Ваші відповіді збережено 💙" />
        </>,
      )}
    </div>
  );
}
