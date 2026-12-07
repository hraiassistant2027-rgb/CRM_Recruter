'use server';
import { revalidatePath } from 'next/cache';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';

// Перейменувати вибрані картки (від імені адміністратора, з його правами — RLS)
export async function applyCandidateNames(items: { id: string; name: string }[]): Promise<{ done: number; failed: string[] }> {
  await requirePermission('settings.manage');
  const supabase = await createClient();
  let done = 0;
  const failed: string[] = [];
  for (const it of items.slice(0, 1000)) {
    const name = String(it.name ?? '').replace(/\s+/g, ' ').trim();
    if (!uuidSchema.safeParse(it.id).success || name.length < 2 || name.length > 200) {
      failed.push(name || it.id);
      continue;
    }
    const { data, error } = await supabase.from('candidates').update({ full_name: name }).eq('id', it.id).select('id');
    if (error || !data?.length) failed.push(`${name}${error ? `: ${translateError(error)}` : ': немає права редагувати'}`);
    else done++;
  }
  revalidatePath('/settings/candidate-names');
  revalidatePath('/candidates');
  revalidatePath('/pipeline');
  return { done, failed };
}
