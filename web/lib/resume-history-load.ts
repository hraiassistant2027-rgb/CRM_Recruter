import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { HistoryEntry } from '@/lib/resume-history';

// Нотатки та зміни етапів кандидата — від імені користувача, тож RLS
// пропускає лише те, що він і так бачить у картці.
export async function loadCandidateHistory(supabase: SupabaseClient, candidateId: string): Promise<HistoryEntry[]> {
  const [{ data: notes }, { data: apps }, { data: profiles }] = await Promise.all([
    supabase.from('notes').select('body, created_at, author_id, is_key').eq('candidate_id', candidateId).order('created_at', { ascending: false }).limit(500),
    supabase.from('applications').select('id, vacancy_id').eq('candidate_id', candidateId),
    supabase.from('profiles').select('id, full_name'),
  ]);
  const names = new Map(((profiles ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));
  const entries: HistoryEntry[] = ((notes ?? []) as { body: string; created_at: string; author_id: string | null; is_key: boolean | null }[])
    .filter((n) => n.body?.trim())
    .map((n) => ({ at: n.created_at, kind: 'note', text: n.body, author: (n.author_id && names.get(n.author_id)) || null, key: !!n.is_key }));

  const appRows = (apps ?? []) as { id: string; vacancy_id: string }[];
  if (appRows.length) {
    const [{ data: hist }, { data: stages }, { data: vacancies }] = await Promise.all([
      supabase
        .from('application_stage_history')
        .select('application_id, from_stage_id, to_stage_id, changed_by, changed_at, comment')
        .in('application_id', appRows.map((a) => a.id))
        .order('changed_at', { ascending: false })
        .limit(500),
      supabase.from('pipeline_stages').select('id, name'),
      supabase.from('vacancies').select('id, title').in('id', [...new Set(appRows.map((a) => a.vacancy_id))]),
    ]);
    const stageName = new Map(((stages ?? []) as { id: string; name: string }[]).map((s) => [s.id, s.name]));
    const vacancyTitle = new Map(((vacancies ?? []) as { id: string; title: string }[]).map((v) => [v.id, v.title]));
    const vacancyOfApp = new Map(appRows.map((a) => [a.id, a.vacancy_id]));
    for (const h of (hist ?? []) as { application_id: string; from_stage_id: string | null; to_stage_id: string; changed_by: string | null; changed_at: string; comment: string | null }[]) {
      const vacancy = vacancyTitle.get(vacancyOfApp.get(h.application_id) ?? '') ?? 'вакансія';
      const to = stageName.get(h.to_stage_id) ?? '—';
      const from = h.from_stage_id ? stageName.get(h.from_stage_id) : null;
      let text = `«${vacancy}»: ${from ? `${from} → ${to}` : to}`;
      if (h.comment?.trim()) text += `\nКоментар: ${h.comment.trim()}`;
      entries.push({ at: h.changed_at, kind: 'stage', text, author: (h.changed_by && names.get(h.changed_by)) || null });
    }
  }
  return entries;
}
