'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import type { FormState } from '@/lib/form-state';
import { ImportError, downloadPhoto, sniffImage, universityFromLink } from '@/lib/link-import';

function refresh(id?: string) {
  revalidatePath('/universities');
  if (id) revalidatePath(`/universities/${id}`);
  revalidatePath('/career-events');
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);

const uniSchema = z.object({
  name: z.string().trim().min(2, 'Вкажіть назву навчального закладу').max(300),
  short_name: text(50),
  city: text(100),
  website: z.union([z.literal(''), z.string().trim().regex(/^https?:\/\/[^\s]+$/, 'Сайт має починатися з https://').max(500)]).transform((v) => v || null),
  description: text(4000),
});

const field = (fd: FormData, k: string) => (fd.get(k) as string | null) ?? '';

// Створити або змінити картку вузу
export async function saveUniversity(_prev: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const parsed = uniSchema.safeParse({ name: field(fd, 'name'), short_name: field(fd, 'short_name'), city: field(fd, 'city'), website: field(fd, 'website'), description: field(fd, 'description') });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте дані' };
  const supabase = await createClient();
  const id = field(fd, 'id');
  if (id) {
    if (!uuidSchema.safeParse(id).success) return { error: 'Невірний вуз' };
    const { error } = await supabase.from('universities').update(parsed.data).eq('id', id);
    if (error) return { error: translateError(error) };
    refresh(id);
    return { ok: 'Збережено' };
  }
  const { data, error } = await supabase.from('universities').insert({ ...parsed.data, created_by: session.userId }).select('id').single<{ id: string }>();
  if (error) return { error: translateError(error) };
  refresh();
  redirect(`/universities/${data.id}`);
}

export async function deleteUniversity(id: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірний вуз' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('universities').delete().eq('id', id).select('photo_path, logo_path');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Видалити картку може той, хто її створив, або суперадміністратор' };
  const row = data[0] as { photo_path: string | null; logo_path: string | null };
  const paths = [row.photo_path, row.logo_path].filter((x): x is string => !!x);
  if (paths.length) await createAdminClient().storage.from('avatars').remove(paths);
  refresh();
  redirect('/universities');
}

const TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

// Зображення вузу: фото (до 3 МБ) або логотип (до 1 МБ), JPG/PNG/WebP — у приватному сховищі, видно лише в CRM
const IMAGE = {
  photo: { path: 'photo_path', at: 'photo_updated_at', max: 3, label: 'Фото', done: 'Фото оновлено', gone: 'Фото прибрано' },
  logo: { path: 'logo_path', at: 'logo_updated_at', max: 1, label: 'Логотип', done: 'Логотип оновлено', gone: 'Логотип прибрано' },
} as const;
type ImageKind = keyof typeof IMAGE;

async function uploadImage(id: string, kind: ImageKind, fd: FormData): Promise<FormState> {
  await requireSession();
  const k = IMAGE[kind];
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірний вуз' };
  const file = fd.get('file');
  if (!(file instanceof File) || !file.size) return { error: kind === 'logo' ? 'Оберіть логотип' : 'Оберіть фото' };
  if (file.size > k.max * 1024 * 1024) return { error: `${k.label} завеликий — до ${k.max} МБ` };
  if (!TYPES[file.type]) return { error: 'Підходять зображення JPG, PNG або WebP' };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = sniffImage(bytes);
  if (!ext) return { error: 'Файл не схожий на зображення' };
  const supabase = await createClient();
  const now = new Date().toISOString();
  const { data: allowed, error: permError } = await supabase.from('universities').update({ [k.at]: now }).eq('id', id).select(k.path);
  if (permError || !allowed?.length) return { error: `Не вдалося змінити: ${k.label.toLowerCase()}` };
  const old = (allowed[0] as Record<string, string | null>)[k.path];
  const admin = createAdminClient();
  const path = `universities/${id}/${kind === 'logo' ? 'logo-' : ''}${randomUUID().replace(/-/g, '').slice(0, 16)}.${ext}`;
  const { error: upErr } = await admin.storage.from('avatars').upload(path, bytes, { contentType: file.type, upsert: false });
  if (upErr) return { error: 'Не вдалося зберегти зображення' };
  const { error } = await supabase.from('universities').update({ [k.path]: path, [k.at]: now }).eq('id', id);
  if (error) {
    await admin.storage.from('avatars').remove([path]);
    return { error: 'Не вдалося зберегти зображення' };
  }
  if (old) await admin.storage.from('avatars').remove([old]);
  refresh(id);
  return { ok: k.done };
}

async function removeImage(id: string, kind: ImageKind): Promise<FormState> {
  await requireSession();
  const k = IMAGE[kind];
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірний вуз' };
  const supabase = await createClient();
  const { data: old } = await supabase.from('universities').select(k.path).eq('id', id).maybeSingle();
  const { error } = await supabase.from('universities').update({ [k.path]: null, [k.at]: new Date().toISOString() }).eq('id', id);
  if (error) return { error: translateError(error) };
  const oldPath = (old as Record<string, string | null> | null)?.[k.path];
  if (oldPath) await createAdminClient().storage.from('avatars').remove([oldPath]);
  refresh(id);
  return { ok: k.gone };
}

export async function uploadUniversityPhoto(id: string, fd: FormData): Promise<FormState> {
  return uploadImage(id, 'photo', fd);
}
export async function removeUniversityPhoto(id: string): Promise<FormState> {
  return removeImage(id, 'photo');
}
export async function uploadUniversityLogo(id: string, fd: FormData): Promise<FormState> {
  return uploadImage(id, 'logo', fd);
}
export async function removeUniversityLogo(id: string): Promise<FormState> {
  return removeImage(id, 'logo');
}

const contactSchema = z.object({
  university_id: uuidSchema,
  full_name: z.string().trim().min(2, 'Вкажіть ПІБ').max(200),
  position: text(200),
  phone: text(50),
  email: z.union([z.literal(''), z.string().trim().email('Невірний email').max(200)]).transform((v) => v || null),
  note: text(1000),
});

export async function addUniversityContact(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  const parsed = contactSchema.safeParse(Object.fromEntries(['university_id', 'full_name', 'position', 'phone', 'email', 'note'].map((k) => [k, field(fd, k)])));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте дані' };
  const supabase = await createClient();
  const { error } = await supabase.from('university_contacts').insert(parsed.data);
  if (error) return { error: translateError(error) };
  refresh(parsed.data.university_id);
  return { ok: 'Контакт додано' };
}

export async function deleteUniversityContact(id: string, universityId: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірний контакт' };
  const supabase = await createClient();
  const { error } = await supabase.from('university_contacts').delete().eq('id', id);
  if (error) return { error: translateError(error) };
  refresh(uuidSchema.safeParse(universityId).success ? universityId : undefined);
  return { ok: 'Контакт видалено' };
}

const linkSchema = z.string().trim().regex(/^https?:\/\/[^\s]+$/, 'Вставте посилання, що починається з https://').max(1000);

// «Додати за посиланням»: AI читає сторінку і сам створює картку вузу з контактами і фото
export async function addUniversityFromLink(_prev: FormState, fd: FormData): Promise<FormState> {
  const session = await requireSession();
  const url = linkSchema.safeParse(field(fd, 'url'));
  if (!url.success) return { error: url.error.issues[0]?.message ?? 'Невірне посилання' };
  let draft;
  try {
    draft = await universityFromLink(url.data);
  } catch (e) {
    return { error: e instanceof ImportError ? e.message : 'Не вдалося прочитати сторінку.' };
  }
  const supabase = await createClient();
  const { photo_url, contacts, ...card } = draft;
  const { data, error } = await supabase.from('universities').insert({ ...card, created_by: session.userId }).select('id').single<{ id: string }>();
  if (error) return { error: translateError(error) };
  if (contacts.length) await supabase.from('university_contacts').insert(contacts.map((c) => ({ ...c, university_id: data.id })));
  if (photo_url) {
    const photo = await downloadPhoto(photo_url).catch(() => null);
    const ext = photo && sniffImage(photo.bytes);
    if (photo && ext) {
      const path = `universities/${data.id}/${randomUUID().replace(/-/g, '').slice(0, 16)}.${ext}`;
      const { error: upErr } = await createAdminClient().storage.from('avatars').upload(path, photo.bytes, { contentType: photo.type, upsert: false });
      if (!upErr) await supabase.from('universities').update({ photo_path: path, photo_updated_at: new Date().toISOString() }).eq('id', data.id);
    }
  }
  refresh();
  redirect(`/universities/${data.id}?from=link`);
}
