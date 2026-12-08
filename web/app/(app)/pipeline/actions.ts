'use server';
import { revalidatePath } from 'next/cache';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { noteSchema, uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { inlineResume, type ResumeDoc, type ResumeView } from '@/lib/resume-view';
import { ensureCandidatePhoto } from '@/lib/candidate-photo';
import { fixPlaceholderName, isFontName } from '@/lib/rtf-repair';

export type QuickNote = { id: string; body: string; created_at: string; author: string | null; is_key: boolean };
export type QuickCandidate = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  city: string | null;
  current_position: string | null;
  resume: ResumeView | null;
  resumes: number;
  notes: QuickNote[];
  photo: string | null;
};

// Швидкий перегляд із воронки: резюме і історія нотаток (дзвінків) без переходу в картку
export async function loadCandidateQuick(candidateId: string): Promise<{ data?: QuickCandidate; error?: string }> {
  const session = await requireSession();
  if (!uuidSchema.safeParse(candidateId).success) return { error: 'Невірний кандидат' };
  const supabase = await createClient();
  const [{ data: c }, { data: docs }, { data: notes }] = await Promise.all([
    supabase.from('candidates').select('id, full_name, phone, email, city, current_position').eq('id', candidateId).maybeSingle(),
    supabase
      .from('documents')
      .select('id, storage_bucket, storage_path, preview_path, source_ref, original_name, extracted_text')
      .eq('candidate_id', candidateId)
      .is('deleted_at', null)
      .order('created_at', { ascending: false }),
    supabase.from('notes').select('id, body, created_at, author_id, is_key').eq('candidate_id', candidateId).order('created_at', { ascending: false }).limit(50),
  ]);
  if (!c) return { error: 'Кандидата не знайдено або немає доступу' };
  const noteRows = (notes ?? []) as { id: string; body: string; created_at: string; author_id: string; is_key: boolean | null }[];
  const authorIds = [...new Set(noteRows.map((n) => n.author_id))];
  const { data: authors } = authorIds.length ? await supabase.from('profiles').select('id, full_name').in('id', authorIds) : { data: [] };
  const nameOf = new Map(((authors ?? []) as { id: string; full_name: string }[]).map((a) => [a.id, a.full_name]));
  const docList = (docs ?? []) as (ResumeDoc & { extracted_text: string | null })[];
  const resume = docList[0] ? await inlineResume(session.userId, docList[0]) : null;
  // ПІБ могло щойно виправитись (старе RTF-резюме з «Times New Roman» замість імені)
  const fixedName = await fixPlaceholderName(candidateId, (c as { full_name: string }).full_name).catch(() => null);
  if (fixedName) (c as { full_name: string }).full_name = fixedName;
  if (isFontName((c as { full_name: string }).full_name)) {
    const { data: fresh } = await supabase.from('candidates').select('full_name').eq('id', candidateId).maybeSingle();
    if (fresh) (c as { full_name: string }).full_name = (fresh as { full_name: string }).full_name;
  }
  return {
    data: {
      ...(c as Omit<QuickCandidate, 'resume' | 'resumes' | 'notes' | 'photo'>),
      resume,
      resumes: docList.length,
      photo: (await ensureCandidatePhoto(candidateId).catch(() => ({ version: null }))).version,
      notes: noteRows.map((n) => ({ id: n.id, body: n.body, created_at: n.created_at, author: nameOf.get(n.author_id) ?? null, is_key: !!n.is_key })),
    },
  };
}

export async function addQuickNote(candidateId: string, applicationId: string | null, body: string, isKey = false): Promise<{ note?: QuickNote; error?: string }> {
  const session = await requireSession();
  if (!uuidSchema.safeParse(candidateId).success) return { error: 'Невірний кандидат' };
  if (applicationId && !uuidSchema.safeParse(applicationId).success) applicationId = null;
  const parsed = noteSchema.safeParse({ body });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте текст' };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('notes')
    .insert({ candidate_id: candidateId, application_id: applicationId, body: parsed.data.body, is_key: isKey === true })
    .select('id, body, created_at, is_key')
    .single();
  if (error) return { error: translateError(error) };
  revalidatePath(`/candidates/${candidateId}`);
  return { note: { ...(data as { id: string; body: string; created_at: string; is_key: boolean }), author: session.profile.full_name } };
}

// Позначка «Ключова інформація» на нотатці (будь-чиїй — для кандидата, якого користувач бачить)
export async function setNoteKey(noteId: string, isKey: boolean): Promise<{ error?: string }> {
  await requireSession();
  if (!uuidSchema.safeParse(noteId).success) return { error: 'Невірна нотатка' };
  const supabase = await createClient();
  const { error } = await supabase.rpc('set_note_key', { p_note: noteId, p_key: isKey === true });
  if (error) return { error: translateError(error) };
  return {};
}
