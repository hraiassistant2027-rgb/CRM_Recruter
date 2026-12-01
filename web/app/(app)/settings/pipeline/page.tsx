import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Card, PageHeader } from '@/components/ui';
import { StagesEditor, type StageRow } from './editor';
import { VacancyPicker } from './vacancy-picker';
import { VacancyStages } from '@/components/vacancy-stages';
import { uuidSchema } from '@/lib/validation';

export const metadata: Metadata = { title: 'Етапи воронки' };

export default async function PipelineSettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requirePermission('settings.manage');
  const supabase = await createClient();
  const raw = (await searchParams).vacancy;
  const vacancyId = typeof raw === 'string' && uuidSchema.safeParse(raw).success ? raw : '';
  const { data: pipeline } = await supabase.from('pipelines').select('id, name').eq('is_default', true).maybeSingle();
  const { data: stages } = pipeline
    ? await supabase.from('pipeline_stages').select('id, name, color, sla_days, is_active, kind, contact_kind').eq('pipeline_id', pipeline.id).is('archived_at', null).order('sort_order')
    : { data: [] };
  const list = (stages ?? []) as StageRow[];
  const { data: vacs } = await supabase.from('vacancies').select('id, title, status').is('deleted_at', null).in('status', ['open', 'on_hold']).order('title');
  const vacancies = (vacs ?? []) as { id: string; title: string; status: string }[];
  const vacancy = vacancies.find((v) => v.id === vacancyId) ?? null;
  const { data: hiddenRows } = vacancy ? await supabase.from('vacancy_hidden_stages').select('stage_id').eq('vacancy_id', vacancy.id) : { data: [] };
  const hidden = ((hiddenRows ?? []) as { stage_id: string }[]).map((h) => h.stage_id);
  const vacancyStages = list.filter((st) => st.is_active && !['rejected', 'withdrawn'].includes(st.kind));
  return (
    <>
      <PageHeader
        title="Етапи воронки"
        description="Порядок, назва, колір, норма днів на етапі (картка підсвічується червоним, якщо кандидат «завис»), додавання і видалення етапів"
        actions={<Link href="/settings" className="text-sm text-ink-soft underline">← Налаштування</Link>}
      />
      <Card className="mb-4">
        <VacancyPicker value={vacancy?.id ?? ''} vacancies={vacancies} />
        {vacancy && (
          <p className="mt-2 text-xs text-ink-soft">
            Нижче — етапи саме для «{vacancy.title}»: зніміть галочку з тих, що цій посаді не потрібні. Загальний список етапів (назви, кольори, порядок) —{' '}
            <Link href="/settings/pipeline" className="underline">
              усі вакансії
            </Link>
            .{' '}
            <Link href={`/vacancies/${vacancy.id}`} className="underline">
              Відкрити вакансію →
            </Link>
          </p>
        )}
      </Card>
      {vacancy ? (
        <VacancyStages key={vacancy.id} vacancyId={vacancy.id} stages={vacancyStages} hidden={hidden} open />
      ) : (
      <Card>
        <StagesEditor stages={list} />
        <p className="mt-4 text-xs text-ink-soft">
          Усі зміни зберігаються одразу. Стрілки ↑ ↓ змінюють порядок. «з датою» — при переході на етап CRM попросить дату і час зустрічі.
          Вимкнений етап зникає з воронок усіх вакансій. Щоб налаштувати етапи для конкретної вакансії — оберіть її вгорі.
          Службові етапи (перший, офер, вихід, відмови) не видаляються.
        </p>
      </Card>
      )}
    </>
  );
}
