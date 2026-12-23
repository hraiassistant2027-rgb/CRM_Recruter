import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { photoFromResume } from '@/lib/resume-photo';
import { oneAtATime, within } from '@/lib/one-at-a-time';

// Більші файли не розбираємо: на це не вистачає пам'яті сервера
const MAX_FILE = 10 * 1024 * 1024;

type PhotoRef = { path: string | null; version: string | null };

// Фото для картки: чекаємо кілька секунд, щоб не затримувати сторінку. Якщо пошук ще триває,
// він закінчиться у фоні, і фото з'явиться під час наступного відкриття картки.
export function ensureCandidatePhoto(candidateId: string): Promise<PhotoRef> {
  const search = searchPhoto(candidateId);
  search.catch(() => undefined);
  return within(5000, search);
}

// Шукає фото в останніх резюме кандидата і зберігає його (лише якщо ще не шукали).
async function searchPhoto(candidateId: string): Promise<PhotoRef> {
  const admin = createAdminClient();
  const { data: cur } = await admin.from('candidate_photos').select('path, updated_at').eq('candidate_id', candidateId).maybeSingle();
  if (cur) return { path: cur.path, version: cur.path ? cur.updated_at : null };

  // Позначаємо «перевірено» ДО розбору файлу. Якщо файл зависокий для пам'яті і сервер перезапуститься,
  // він не береться за той самий файл знову і знову. Рядок уже є — цього кандидата обробляє інший запит.
  const { data: claimed } = await admin
    .from('candidate_photos')
    .upsert({ candidate_id: candidateId, path: null, source: null, checked_at: new Date().toISOString() }, { onConflict: 'candidate_id', ignoreDuplicates: true })
    .select('candidate_id');
  if (!claimed?.length) return { path: null, version: null };
  return oneAtATime(() => findPhoto(admin, candidateId));
}

async function findPhoto(admin: ReturnType<typeof createAdminClient>, candidateId: string): Promise<PhotoRef> {
  const { data: docs } = await admin
    .from('documents')
    .select('storage_bucket, storage_path, original_name, size_bytes')
    .eq('candidate_id', candidateId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(3);
  for (const d of (docs ?? []) as { storage_bucket: string; storage_path: string; original_name: string; size_bytes: number | null }[]) {
    const ext = d.original_name.split('.').pop()?.toLowerCase() ?? '';
    if (!['docx', 'pdf'].includes(ext) || (d.size_bytes ?? 0) > MAX_FILE) continue;
    const { data: blob } = await admin.storage.from(d.storage_bucket).download(d.storage_path);
    if (!blob || blob.size > MAX_FILE) continue;
    const photo = await photoFromResume(new Uint8Array(await blob.arrayBuffer()), ext);
    if (!photo || photo.data.length > 3 * 1024 * 1024) continue;
    const path = `candidates/${candidateId}/${Date.now().toString(36)}.${photo.ext}`;
    const { error } = await admin.storage.from('avatars').upload(path, photo.data, { contentType: photo.type, upsert: false });
    if (error) break;
    const now = new Date().toISOString();
    await admin.from('candidate_photos').upsert({ candidate_id: candidateId, path, source: 'resume', updated_at: now, checked_at: now });
    return { path, version: now };
  }
  return { path: null, version: null };
}

const state = globalThis as typeof globalThis & { __photoBackfill?: boolean };

// Фоновий прохід по кандидатах, для яких фото ще не шукали (по кілька за раз).
// Запускається з кожної відкритої сторінки, тому одночасно працює лише один прохід.
export async function backfillCandidatePhotos(limit = 5): Promise<void> {
  if (state.__photoBackfill) return;
  state.__photoBackfill = true;
  try {
    await backfill(limit);
  } finally {
    state.__photoBackfill = false;
  }
}

async function backfill(limit: number): Promise<void> {
  const admin = createAdminClient();
  const { data } = await admin.rpc('candidates_without_photo_check', { p_limit: limit });
  for (const r of (data ?? []) as { id: string }[]) {
    await searchPhoto(r.id).catch(() => undefined);
  }
}
