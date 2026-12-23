import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { PageHeader } from '@/components/ui';
import { SurveyForm } from '@/components/survey-form';
import type { AQuestion, Answers } from '@/lib/adaptation';
import { submitFormAsHr } from '../../actions';

export const metadata: Metadata = { title: 'Заповнити опитувальник' };

// HR заповнює власний опитувальник разом із колегою (наприклад, під час розмови)
export default async function FillFormPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission('applications.update');
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const supabase = await createClient();
  const { data: f } = await supabase.from('onboarding_forms').select('id, title, description, status, anonymous, questions').eq('id', id).maybeSingle();
  if (!f) notFound();
  async function submit(answers: Answers, name: string) {
    'use server';
    return submitFormAsHr(id, answers, name);
  }
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title={f.title}
        description={f.description ?? 'Заповніть разом із колегою — відповідь збережеться як «заповнив HR».'}
        actions={<Link href={`/adaptation?tab=f-${f.id}`} className="text-sm underline">← до результатів</Link>}
      />
      {f.status === 'draft' ? (
        <p className="rounded-3xl bg-white p-6 shadow-card">Опитувальник ще в чернетці — спершу запустіть його.</p>
      ) : (
        <SurveyForm
          questions={f.questions as AQuestion[]}
          submit={submit}
          askName={!f.anonymous}
          nameLabel="Ім’я колеги, за якого заповнюєте"
          doneText="Збережено. Результати — на дашборді «Онбординг»."
        />
      )}
    </div>
  );
}
