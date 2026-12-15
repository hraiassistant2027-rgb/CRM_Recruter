import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { RESUME_TYPES } from '@/lib/validation';
import { resumeDisplayName } from '@/lib/resume-parse';
import { withHistory } from '@/lib/resume-history';
import { loadCandidateHistory } from '@/lib/resume-history-load';

export type ResumeDoc = {
  id: string;
  candidate_id: string | null;
  storage_bucket: string;
  storage_path: string;
  original_name: string;
  mime_type: string | null;
  created_at: string;
  deleted_at: string | null;
  preview_path: string | null;
};

export const RESUME_DOC_COLUMNS = 'id, candidate_id, storage_bucket, storage_path, original_name, mime_type, created_at, deleted_at, preview_path';

export type ResumeFile = { name: string; type: string; body: Blob | Uint8Array; size: number };

// Файл резюме з назвою за ПІБ кандидата. Права на документ перевіряє база (RLS) —
// документ має бути прочитаний від імені користувача (supabase), сховище — службовим ключем.
// mode: 'view' — як є; 'preview' — PDF-копія Word-документа; 'original' — файл як є для завантаження;
// 'notes' — «Резюме з нотатками»: у кінець дописується свіжа історія кандидата.
export async function loadResumeFile(
  supabase: SupabaseClient,
  doc: ResumeDoc,
  mode: 'view' | 'preview' | 'original' | 'notes',
): Promise<ResumeFile | null> {
  let fileName = doc.original_name;
  let candidateName: string | null = null;
  if (doc.candidate_id) {
    const [{ data: candidate }, { data: siblings }] = await Promise.all([
      supabase.from('candidates').select('full_name').eq('id', doc.candidate_id).maybeSingle(),
      supabase.from('documents').select('id, created_at').eq('candidate_id', doc.candidate_id).is('deleted_at', null).order('created_at'),
    ]);
    // Номер (2), (3) — лише для кількох файлів, завантажених того самого дня
    const day = (v: string) => String(v).slice(0, 10);
    const sameDay = (siblings ?? []).filter((s: { id: string; created_at: string }) => day(s.created_at) === day(doc.created_at));
    const index = Math.max(1, sameDay.findIndex((s: { id: string }) => s.id === doc.id) + 1);
    if (candidate) {
      candidateName = candidate.full_name as string;
      fileName = resumeDisplayName(candidateName, doc.original_name, index, doc.created_at);
    }
  }

  const withNotes = mode === 'notes';
  const preview = mode === 'preview' && !!doc.preview_path;
  // Старий .doc змінити не можна — для завантаження з історією беремо його PDF-копію, якщо вона є
  const origExt = String(doc.original_name).split('.').pop()?.toLowerCase() ?? '';
  const docAsPdf = withNotes && candidateName !== null && origExt === 'doc' && !!doc.preview_path;
  const admin = createAdminClient();
  const { data: blob, error } = await admin.storage.from(doc.storage_bucket).download(preview || docAsPdf ? doc.preview_path! : doc.storage_path);
  if (error || !blob) return null;
  if (preview) fileName = fileName.replace(/\.[a-z0-9]+$/i, '.pdf');

  let file: Blob = blob;
  let edited: Uint8Array | null = null;
  if (withNotes && candidateName !== null && doc.candidate_id) {
    const history = await loadCandidateHistory(supabase, doc.candidate_id);
    const srcExt = docAsPdf ? 'pdf' : origExt;
    const out = history.length ? await withHistory(new Uint8Array(await blob.arrayBuffer()), srcExt, candidateName, history) : null;
    if (out) {
      edited = out.bytes;
      fileName = fileName.replace(/\.[a-z0-9]+$/i, `.${out.ext}`);
    } else if (docAsPdf) {
      // не вдалося дописати — віддаємо оригінальний .doc
      const { data: orig } = await admin.storage.from(doc.storage_bucket).download(doc.storage_path);
      if (!orig) return null;
      file = orig;
    }
  }
  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  return {
    name: fileName,
    type: RESUME_TYPES[ext] ?? 'application/octet-stream',
    body: edited ?? file,
    size: edited ? edited.byteLength : file.size,
  };
}
