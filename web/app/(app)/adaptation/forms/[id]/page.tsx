import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { PageHeader } from '@/components/ui';
import { FORM_TEMPLATES, templateQuestions, type FormQuestion, type FormStatus } from '@/lib/onboarding-forms';
import { FormBuilder } from '../builder';

export const metadata: Metadata = { title: 'Конструктор опитувальника' };

// Конструктор опитувальника: /adaptation/forms/new (з ?template=…) або /adaptation/forms/<id>
export default async function FormBuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission('applications.update');
  const { id } = await params;
  const sp = await searchParams;
  let initial: { id?: string; title: string; description: string; anonymous: boolean; status: FormStatus; questions: FormQuestion[]; responses?: number };
  if (id === 'new') {
    const key = typeof sp.template === 'string' ? sp.template : '';
    const t = FORM_TEMPLATES.find((x) => x.key === key);
    initial = { title: t?.title ?? '', description: t?.description ?? '', anonymous: false, status: 'draft', questions: t ? templateQuestions(t.key) : [] };
  } else {
    if (!uuidSchema.safeParse(id).success) notFound();
    const supabase = await createClient();
    const [{ data: f }, { count }] = await Promise.all([
      supabase.from('onboarding_forms').select('id, title, description, anonymous, status, questions').eq('id', id).maybeSingle(),
      supabase.from('onboarding_form_responses').select('id', { count: 'exact', head: true }).eq('form_id', id),
    ]);
    if (!f) notFound();
    initial = {
      id: f.id,
      title: f.title,
      description: f.description ?? '',
      anonymous: f.anonymous,
      status: f.status as FormStatus,
      questions: f.questions as FormQuestion[],
      responses: count ?? 0,
    };
  }
  return (
    <>
      <PageHeader
        title={initial.id ? 'Редагування опитувальника' : 'Новий опитувальник'}
        description="Складіть питання для колег: оцінка 1–5, варіанти, так / ні або відповідь своїми словами. Колеги заповнюють за посиланням, без входу в CRM, а результати з’являються на дашборді «Онбординг»."
        actions={
          <Link href="/adaptation?tab=forms" className="text-sm text-ink-soft underline hover:text-ink">
            ← до опитувальників
          </Link>
        }
      />
      <FormBuilder initial={initial} />
    </>
  );
}
