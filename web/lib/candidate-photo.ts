import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { photoFromResume } from '@/lib/resume-photo';

// Шукає фото в останніх резюме кандидата і зберігає його (лише якщо ще не шукали).
export async function ensureCandidatePhoto(candidateId: string): Promise<{ path: string | null; version: string | null }> {
  const admin = createAdminClient();
  const { data: cur } = await admin.from('candidate_photos').select('path, updated_at').eq('candidate_id', candidateId).maybeSingle();
  if (cur) return { path: cur.path, version: cur.path ? cur.updated_at : null };

  const { data: docs } = await admin
    .from('documents')
    .select('storage_bucket, storage_path, original_name')
    .eq('candidate_id', candidateId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(3);
  for (const d of (docs ?? []) as { storage_bucket: string; storage_path: string; original_name: string }[]) {
    const ext = d.original_name.split('.').pop()?.toLowerCase() ?? '';
    if (!['docx', 'pdf'].includes(ext)) continue;
    const { data: blob } = await admin.storage.from(d.storage_bucket).download(d.storage_path);
    if (!blob || blob.size > 30 * 1024 * 1024) continue;
    const photo = await photoFromResume(new Uint8Array(await blob.arrayBuffer()), ext);
    if (!photo || photo.data.length > 3 * 1024 * 1024) continue;
    const path = `candidates/${candidateId}/${Date.now().toString(36)}.${photo.ext}`;
    const { error } = await admin.storage.from('avatars').upload(path, photo.data, { contentType: photo.type, upsert: false });
    if (error) break;
    const now = new Date().toISOString();
    await admin.from('candidate_photos').upsert({ candidate_id: candidateId, path, source: 'resume', updated_at: now, checked_at: now });
    return { path, version: now };
  }
  await admin.from('candidate_photos').upsert({ candidate_id: candidateId, path: null, source: null, checked_at: new Date().toISOString() });
  return { path: null, version: null };
}

// Фоновий прохід по кандидатах, для яких фото ще не шукали (по кілька за раз)
export async function backfillCandidatePhotos(limit = 5): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin.rpc('candidates_without_photo_check', { p_limit: limit });
  for (const r of (data ?? []) as { id: string }[]) {
    await ensureCandidatePhoto(r.id).catch(() => undefined);
  }
}
