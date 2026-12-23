import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { PageHeader } from '@/components/ui';
import { SurveyForm } from '@/components/survey-form';
import { questionsFor, roundLabel, type AQuestion, type Answers, type Round } from '@/lib/adaptation';
import { submitSurveyAsHr } from '../../actions';

export const metadata: Metadata = { title: 'Анкета адаптації' };

export default async function FillSurveyPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('applications.read');
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const { data: s } = await supabase.from('adaptation_surveys').select('id, round, status, questions, candidate_id, candidates(full_name, phone)').eq('id', id).maybeSingle();
  if (!s) notFound();
  const cand = s.candidates as unknown as { full_name: string; phone: string | null } | null;
  let questions = s.questions as AQuestion[] | null;
  if (!questions) {
    const { data: qs } = await supabase.from('adaptation_questions').select('id, round, sort_order, text, kind, options').eq('is_active', true);
    questions = questionsFor((qs ?? []) as AQuestion[], s.round as Round);
  }
  async function submit(answers: Answers) {
    'use server';
    return submitSurveyAsHr(id, answers);
  }
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={`Анкетування ${roundLabel(s.round)}`}
        description={`${cand?.full_name ?? ''}${cand?.phone ? ` · ${cand.phone}` : ''} — заповніть разом із працівником під час розмови`}
        actions={<Link href="/adaptation" className="text-sm underline">← Онбординг</Link>}
      />
      {s.status === 'completed' ? (
        <p className="rounded-3xl bg-white p-6 shadow-card">Анкету вже заповнено.</p>
      ) : (
        <SurveyForm questions={questions} submit={submit} doneText="Збережено. Результати — у розділі «Онбординг»." />
      )}
    </div>
  );
}
