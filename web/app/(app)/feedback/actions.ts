'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { SHOT_MAX_BYTES, feedbackSchema, feedbackStatusSchema, imageMime } from '@/lib/feedback';
import type { FormState } from '@/lib/form-state';

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

// Нова доробка: коментар + (необов'язково) скрін виділеної області. Надіслати може будь-хто з команди.
export async function submitFeedback(formData: FormData): Promise<FormState> {
  const session = await requireSession();
  const parsed = feedbackSchema.safeParse({
    kind: formData.get('kind') ?? 'bug',
    comment: formData.get('comment') ?? '',
    page_path: formData.get('page_path') ?? '',
    page_title: formData.get('page_title') ?? '',
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте коментар' };

  const id = crypto.randomUUID();
  let path: string | null = null;
  const admin = createAdminClient();
  const shot = formData.get('screenshot');
  if (shot instanceof File && shot.size > 0) {
    if (shot.size > SHOT_MAX_BYTES) return { error: 'Скрін завеликий (до 5 МБ). Виділіть меншу область.' };
    const bytes = new Uint8Array(await shot.arrayBuffer());
    const mime = imageMime(bytes);
    if (!mime) return { error: 'Скрін має бути картинкою (JPG або PNG)' };
    path = `${session.userId}/${id}.${EXT[mime]}`;
    const { error: upErr } = await admin.storage.from('feedback').upload(path, bytes, { contentType: mime, upsert: false });
    if (upErr) {
      console.error('feedback upload', upErr.message);
      return { error: 'Не вдалося зберегти скрін. Спробуйте ще раз.' };
    }
  }

  const supabase = await createClient();
  const { error } = await supabase.from('feedback_items').insert({ id, ...parsed.data, screenshot_path: path, created_by: session.userId });
  if (error) {
    if (path) await admin.storage.from('feedback').remove([path]);
    return { error: translateError(error) };
  }
  revalidatePath('/feedback');
  return { ok: 'Дякуємо! Доробку надіслано адміністратору.' };
}

const updateSchema = z.object({
  id: uuidSchema,
  status: feedbackStatusSchema.optional(),
  admin_note: z.string().trim().max(4000, 'Нотатка задовга').optional(),
});

// Статус і нотатка — лише суперадмін (перевіряє база)
export async function updateFeedback(input: { id: string; status?: string; admin_note?: string }): Promise<FormState> {
  await requireSession();
  const p = updateSchema.safeParse(input);
  if (!p.success) return { error: p.error.issues[0]?.message ?? 'Невірні дані' };
  const patch: Record<string, unknown> = {};
  if (p.data.status) patch.status = p.data.status;
  if (p.data.admin_note !== undefined) patch.admin_note = p.data.admin_note || null;
  const supabase = await createClient();
  const { data, error } = await supabase.from('feedback_items').update(patch).eq('id', p.data.id).select('id');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Змінювати доробки може лише суперадміністратор' };
  revalidatePath('/feedback');
  return { ok: 'Збережено' };
}

export async function deleteFeedback(feedbackId: string): Promise<FormState> {
  await requireSession();
  const id = uuidSchema.safeParse(feedbackId);
  if (!id.success) return { error: 'Невірна доробка' };
  const supabase = await createClient();
  const { data, error } = await supabase.from('feedback_items').delete().eq('id', id.data).select('screenshot_path');
  if (error) return { error: translateError(error) };
  if (!data?.length) return { error: 'Видаляти доробки може лише суперадміністратор' };
  const shot = (data[0] as { screenshot_path: string | null }).screenshot_path;
  if (shot) await createAdminClient().storage.from('feedback').remove([shot]);
  revalidatePath('/feedback');
  return { ok: 'Видалено' };
}
