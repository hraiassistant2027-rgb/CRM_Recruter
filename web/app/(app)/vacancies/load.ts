import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { BoardCard, Stage } from '@/lib/vacancies';
import { loadFields } from '@/lib/custom-fields-load';

type Supa = Awaited<ReturnType<typeof createClient>>;

// Дані для канбан-дошки однієї вакансії
export async function loadBoard(supabase: Supa, vacancyId: string, pipelineId: string) {
  const [{ data: stages }, { data: apps }, { data: reasons }, { data: sites }, { data: hiddenRows }] = await Promise.all([
    supabase
      .from('pipeline_stages')
      .select('id, code, name, color, sort_order, kind, sla_days, contact_kind')
      .eq('pipeline_id', pipelineId)
      .eq('is_active', true)
      .order('sort_order'),
    supabase
      .from('applications')
      .select('id, candidate_id, stage_id, stage_changed_at, rejection_reason_id, referred_by, candidates(full_name, current_position, city, phone, category)')
      .eq('vacancy_id', vacancyId)
      .order('stage_changed_at', { ascending: false }),
    supabase.from('rejection_reasons').select('id, name, side').eq('is_active', true).order('sort_order'),
    supabase.from('sites').select('id, name, address').eq('is_active', true).order('name'),
    supabase.from('vacancy_hidden_stages').select('stage_id').eq('vacancy_id', vacancyId),
  ]);
  const hidden = new Set(((hiddenRows ?? []) as { stage_id: string }[]).map((h) => h.stage_id));
  // Остання нотатка (історія дзвінків) для кожного кандидата на дошці
  const candIds = [...new Set(((apps ?? []) as { candidate_id: string }[]).map((a) => a.candidate_id))];
  const { data: noteRows } = candIds.length
    ? await supabase.from('notes').select('candidate_id, body, created_at').in('candidate_id', candIds).order('created_at', { ascending: false }).limit(2000)
    : { data: [] };
  const { data: photoRows } = candIds.length
    ? await supabase.from('candidate_photos').select('candidate_id, updated_at').in('candidate_id', candIds).not('path', 'is', null)
    : { data: [] };
  const photoOf = new Map(((photoRows ?? []) as { candidate_id: string; updated_at: string }[]).map((p) => [p.candidate_id, p.updated_at]));
  const lastNote = new Map<string, { body: string; at: string; count: number }>();
  for (const n of (noteRows ?? []) as { candidate_id: string; body: string; created_at: string }[]) {
    const cur = lastNote.get(n.candidate_id);
    if (cur) cur.count++;
    else lastNote.set(n.candidate_id, { body: n.body, at: n.created_at, count: 1 });
  }
  // Хто з колег передав кандидата
  const refIds = [...new Set(((apps ?? []) as { referred_by: string | null }[]).map((a) => a.referred_by).filter(Boolean))] as string[];
  const { data: refs } = refIds.length ? await supabase.from('profiles').select('id, full_name').in('id', refIds) : { data: [] };
  const refName = new Map(((refs ?? []) as { id: string; full_name: string }[]).map((r) => [r.id, r.full_name]));
  const reasonName = new Map(((reasons ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));

  type CandRow = { full_name: string; current_position: string | null; city: string | null; phone: string | null; category: string | null };
  type AppRow = {
    id: string;
    candidate_id: string;
    stage_id: string;
    stage_changed_at: string;
    rejection_reason_id: string | null;
    referred_by: string | null;
    candidates: CandRow | CandRow[] | null;
  };
  const cards: BoardCard[] = ((apps ?? []) as AppRow[]).map((a) => {
    const c = Array.isArray(a.candidates) ? a.candidates[0] : a.candidates;
    return {
      id: a.id,
      candidate_id: a.candidate_id,
      full_name: c?.full_name ?? 'Кандидат (немає доступу)',
      phone: c?.phone ?? null,
      category: c?.category ?? null,
      current_position: c?.current_position ?? null,
      city: c?.city ?? null,
      stage_id: a.stage_id,
      stage_changed_at: a.stage_changed_at,
      rejection_reason: a.rejection_reason_id ? reasonName.get(a.rejection_reason_id) ?? null : null,
      last_note: lastNote.get(a.candidate_id)?.body ?? null,
      last_note_at: lastNote.get(a.candidate_id)?.at ?? null,
      notes_count: lastNote.get(a.candidate_id)?.count ?? 0,
      photo_version: photoOf.get(a.candidate_id) ?? null,
      referred_by_name: a.referred_by ? refName.get(a.referred_by) ?? 'колега' : null,
    };
  });
  return {
    // Етапи, вимкнені для цієї вакансії, не показуються (якщо на них ще є кандидати — показуються)
    stages: ((stages ?? []) as Stage[]).filter((st) => !hidden.has(st.id) || cards.some((c) => c.stage_id === st.id)),
    allStages: (stages ?? []) as Stage[],
    hidden: [...hidden],
    cards,
    reasons: (reasons ?? []) as { id: string; name: string; side: 'company' | 'candidate' }[],
    sites: (sites ?? []) as { id: string; name: string; address: string | null }[],
  };
}

export async function loadOptions(supabase: Supa) {
  const [{ data: sites }, { data: departments }, { data: users }, { data: entities }, { data: projects }, customFields] = await Promise.all([
    supabase.from('sites').select('id, name').eq('is_active', true).order('name'),
    supabase.from('departments').select('id, name').eq('is_active', true).order('name'),
    supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name'),
    supabase.from('legal_entities').select('id, color').eq('is_active', true).order('sort_order').order('name'),
    supabase.from('projects').select('id, name').eq('is_active', true).order('sort_order').order('name'),
    loadFields(supabase, 'vacancies'),
  ]);
  return {
    sites: (sites ?? []) as { id: string; name: string }[],
    departments: (departments ?? []) as { id: string; name: string }[],
    customFields,
    legalEntities: (entities ?? []) as { id: string; color: string }[],
    projects: (projects ?? []) as { id: string; name: string }[],
    users: ((users ?? []) as { id: string; full_name: string }[]).map((u) => ({ id: u.id, name: u.full_name })),
  };
}
