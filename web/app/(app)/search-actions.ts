'use server';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';

export type QuickResult = {
  candidates: { id: string; name: string; position: string | null; city: string | null; phone: string | null }[];
  vacancies: { id: string; title: string; status: string }[];
  skills: { skill: string; count: number }[];
};

export async function quickSearch(q: string): Promise<QuickResult> {
  await requireSession();
  const empty: QuickResult = { candidates: [], vacancies: [], skills: [] };
  const query = (q ?? '').trim().slice(0, 100);
  if (query.length < 2) return empty;
  const supabase = await createClient();
  const { data } = await supabase.rpc('quick_search', { p_q: query });
  return (data as QuickResult | null) ?? empty;
}
