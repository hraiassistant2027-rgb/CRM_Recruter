'use server';
import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation';
import { can } from '@/lib/permissions';

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const TYPES_BY_EXT: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

// Перевіряємо за підписом файлу, що це справді зображення
function sniff(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'webp';
  return null;
}

function refresh() {
  revalidatePath('/', 'layout');
}

// Фото змінює сам користувач або адміністратор (право перевіряє база при оновленні профілю)
export async function uploadAvatar(userId: string, fd: FormData): Promise<{ error?: string; version?: string }> {
  await requireSession();
  if (!uuidSchema.safeParse(userId).success) return { error: 'Невірний користувач' };
  const file = fd.get('file');
  if (!(file instanceof File) || !file.size) return { error: 'Оберіть фото' };
  if (file.size > 3 * 1024 * 1024) return { error: 'Фото завелике — до 3 МБ' };
  if (!TYPES[file.type]) return { error: 'Підходять фото JPG, PNG або WebP' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sniff(bytes);
  if (!ext) return { error: 'Файл не схожий на фото' };

  const supabase = await createClient();
  const now = new Date().toISOString();
  const { data: allowed, error: permError } = await supabase.from('profiles').update({ avatar_updated_at: now }).eq('id', userId).select('avatar_path');
  if (permError || !allowed?.length) return { error: 'Немає права змінювати фото цього користувача' };
  const old = (allowed[0] as { avatar_path: string | null }).avatar_path;

  const admin = createAdminClient();
  const path = `${userId}/${randomUUID().replace(/-/g, '').slice(0, 16)}.${ext}`;
  const { error: upErr } = await admin.storage.from('avatars').upload(path, bytes, { contentType: file.type, upsert: false });
  if (upErr) return { error: 'Не вдалося зберегти фото' };
  const { error } = await supabase.from('profiles').update({ avatar_path: path, avatar_updated_at: now }).eq('id', userId);
  if (error) {
    await admin.storage.from('avatars').remove([path]);
    return { error: 'Не вдалося зберегти фото' };
  }
  if (old) await admin.storage.from('avatars').remove([old]);
  refresh();
  return { version: now };
}

export async function removeAvatar(userId: string): Promise<{ error?: string }> {
  await requireSession();
  if (!uuidSchema.safeParse(userId).success) return { error: 'Невірний користувач' };
  const supabase = await createClient();
  const { data: cur } = await supabase.from('profiles').select('avatar_path').eq('id', userId).maybeSingle();
  const { data, error } = await supabase.from('profiles').update({ avatar_path: null, avatar_updated_at: new Date().toISOString() }).eq('id', userId).select('id');
  if (error || !data?.length) return { error: 'Немає права змінювати фото цього користувача' };
  const old = (cur as { avatar_path: string | null } | null)?.avatar_path;
  if (old) await createAdminClient().storage.from('avatars').remove([old]);
  refresh();
  return {};
}

// ---- Фото кандидата (вручну: замінити фото з резюме або додати, якщо його немає) ----
async function canEditCandidate(candidateId: string): Promise<boolean> {
  const session = await requireSession();
  if (!can(session.permissions, 'candidates.update')) return false;
  const supabase = await createClient();
  const { data } = await supabase.from('candidates').select('id').eq('id', candidateId).maybeSingle();
  return Boolean(data);
}

export async function uploadCandidatePhoto(candidateId: string, fd: FormData): Promise<{ error?: string; version?: string }> {
  if (!uuidSchema.safeParse(candidateId).success) return { error: 'Невірний кандидат' };
  if (!(await canEditCandidate(candidateId))) return { error: 'Немає права змінювати цього кандидата' };
  const file = fd.get('file');
  if (!(file instanceof File) || !file.size) return { error: 'Оберіть фото' };
  if (file.size > 3 * 1024 * 1024) return { error: 'Фото завелике — до 3 МБ' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sniff(bytes);
  if (!ext) return { error: 'Файл не схожий на фото' };
  const admin = createAdminClient();
  const { data: cur } = await admin.from('candidate_photos').select('path').eq('candidate_id', candidateId).maybeSingle();
  const path = `candidates/${candidateId}/${randomUUID().replace(/-/g, '').slice(0, 16)}.${ext}`;
  const { error: upErr } = await admin.storage.from('avatars').upload(path, bytes, { contentType: TYPES_BY_EXT[ext], upsert: false });
  if (upErr) return { error: 'Не вдалося зберегти фото' };
  const now = new Date().toISOString();
  await admin.from('candidate_photos').upsert({ candidate_id: candidateId, path, source: 'manual', updated_at: now, checked_at: now });
  if (cur?.path) await admin.storage.from('avatars').remove([cur.path]);
  revalidatePath(`/candidates/${candidateId}`);
  return { version: now };
}

export async function removeCandidatePhoto(candidateId: string): Promise<{ error?: string }> {
  if (!uuidSchema.safeParse(candidateId).success) return { error: 'Невірний кандидат' };
  if (!(await canEditCandidate(candidateId))) return { error: 'Немає права змінювати цього кандидата' };
  const admin = createAdminClient();
  const { data: cur } = await admin.from('candidate_photos').select('path').eq('candidate_id', candidateId).maybeSingle();
  // path null + checked_at — більше не шукати фото в резюме автоматично
  await admin.from('candidate_photos').upsert({ candidate_id: candidateId, path: null, source: 'manual', updated_at: new Date().toISOString(), checked_at: new Date().toISOString() });
  if (cur?.path) await admin.storage.from('avatars').remove([cur.path]);
  revalidatePath(`/candidates/${candidateId}`);
  return {};
}
