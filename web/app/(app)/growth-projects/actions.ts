'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { defaultStudentEvent, projectFormSchema } from '@/lib/projects';
import type { FormState } from '@/lib/form-state';

function refresh(id?: string, universityId?: string | null) {
  revalidatePath('/growth-projects');
  if (id) revalidatePath(`/growth-projects/${id}`);
  if (universityId) revalidatePath(`/universities/${universityId}`);
  revalidatePath('/universities');
}

// Створити або змінити проєкт участі
export async function saveProject(_prev: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const idRaw = String(fd.get('id') ?? '');
  const id = idRaw ? uuidSchema.safeParse(idRaw) : null;
  if (id && !id.success) return { error: 'Невірний проєкт' };
  const parsed = projectFormSchema.safeParse({
    title: fd.get('title') ?? '',
    university_id: fd.get('university_id') ?? '',
    event_id: fd.get('event_id') ?? '',
    starts_on: fd.get('starts_on') ?? '',
    ends_on: fd.get('ends_on') ?? '',
    participant_ids: fd.getAll('participant_ids').map(String),
    participants_note: fd.get('participants_note') ?? '',
    student_event: fd.get('student_event') ?? '',
    summary: fd.get('summary') ?? '',
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте дані' };
  const p = parsed.data;
  const supabase = await createClient();
  // Позначка для «Студентів» за замовчуванням — «Скорочення вузу, місяць рік», як при імпорті
  if (!p.student_event && p.university_id) {
    const { data: u } = await supabase.from('universities').select('short_name, name').eq('id', p.university_id).maybeSingle<{ short_name: string | null; name: string }>();
    p.student_event = defaultStudentEvent(u ? u.short_name || u.name : null, p.starts_on);
  }
  const row = { ...p, updated_at: new Date().toISOString() };
  if (id?.success) {
    const { data, error } = await supabase.from('growth_projects').update(row).eq('id', id.data).select('id');
    if (error) return { error: translateError(error) };
    if (!data?.length) return { error: 'Проєкт не знайдено' };
    refresh(id.data, p.university_id);
    return { ok: 'Зміни збережено' };
  }
  const { data, error } = await supabase.from('growth_projects').insert({ ...row, created_by: session.userId }).select('id').single<{ id: string }>();
  if (error) return { error: translateError(error) };
  refresh(data.id, p.university_id);
  redirect(`/growth-projects/${data.id}?new=1`);
}

export async function deleteProject(projectId: string): Promise<FormState> {
  await requireSession();
  const id = uuidSchema.safeParse(projectId);
  if (!id.success) return { error: 'Невірний проєкт' };
  const supabase = await createClient();
  const { data: files } = await supabase.from('learning_materials').select('file_path').eq('project_id', id.data).not('file_path', 'is', null);
  const { data, error } = await supabase.from('growth_projects').delete().eq('id', id.data).select('university_id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Видалити проєкт може той, хто його створив, або суперадміністратор' };
  const paths = ((files ?? []) as { file_path: string }[]).map((f) => f.file_path);
  if (paths.length) await createAdminClient().storage.from('learning').remove(paths);
  refresh(undefined, (data[0] as { university_id: string | null }).university_id);
  redirect('/growth-projects');
}
