import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { clientReportStats, type ClientReportStats, type ReportApp, type ReportMeeting, type ReportStage } from '@/lib/client-report';

export type ReportCandidate = {
  application_id: string;
  candidate_id: string;
  full_name: string;
  stage_name: string;
  stage_order: number;
  document: { id: string; name: string } | null;
};

export type SentReport = {
  id: string;
  to_emails: string[];
  subject: string | null;
  status: string;
  sent_at: string | null;
  created_at: string;
  attachments: { name: string }[];
};

export type ClientReportData = {
  stats: ClientReportStats;
  candidates: ReportCandidate[];
  defaultTo: string;
  sent: SentReport[];
};

function chunks<T>(list: T[], size = 150): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

// Дані для «Звіту замовнику» — від імені користувача: RLS пропускає лише те, що він бачить
export async function loadClientReport(
  supabase: SupabaseClient,
  vacancy: { id: string; pipeline_id: string; client_emails: string | null; hiring_manager_id: string | null },
): Promise<ClientReportData> {
  const [{ data: stageRows }, { data: appRows }, { data: reasonRows }, { data: sentRows }, { data: manager }] = await Promise.all([
    supabase.from('pipeline_stages').select('id, code, name, sort_order, kind, contact_kind').eq('pipeline_id', vacancy.pipeline_id),
    supabase
      .from('applications')
      .select('id, candidate_id, stage_id, rejection_reason_id, candidates(full_name)')
      .eq('vacancy_id', vacancy.id)
      .is('deleted_at', null),
    supabase.from('rejection_reasons').select('id, name'),
    supabase
      .from('email_messages')
      .select('id, to_emails, subject, status, sent_at, created_at, attachments')
      .eq('vacancy_id', vacancy.id)
      .eq('client_report', true)
      .order('created_at', { ascending: false })
      .limit(20),
    vacancy.hiring_manager_id ? supabase.from('profiles').select('email').eq('id', vacancy.hiring_manager_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const stages = (stageRows ?? []) as ReportStage[];
  const stageById = new Map(stages.map((s) => [s.id, s]));
  const reasonName = new Map(((reasonRows ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]));
  type Row = { id: string; candidate_id: string; stage_id: string; rejection_reason_id: string | null; candidates: { full_name: string } | { full_name: string }[] | null };
  const rows = (appRows ?? []) as Row[];
  const appIds = rows.map((r) => r.id);

  // Історія етапів — щоб знати, чи кандидата прозвонили до відмови
  const past = new Map<string, Set<string>>();
  for (const part of chunks(appIds)) {
    const { data } = await supabase.from('application_stage_history').select('application_id, from_stage_id, to_stage_id').in('application_id', part);
    for (const h of (data ?? []) as { application_id: string; from_stage_id: string | null; to_stage_id: string }[]) {
      const set = past.get(h.application_id) ?? new Set<string>();
      if (h.from_stage_id) set.add(h.from_stage_id);
      set.add(h.to_stage_id);
      past.set(h.application_id, set);
    }
  }

  const apps: ReportApp[] = rows.map((r) => {
    const c = Array.isArray(r.candidates) ? r.candidates[0] : r.candidates;
    return {
      id: r.id,
      candidate_id: r.candidate_id,
      full_name: c?.full_name ?? 'Кандидат',
      stage_id: r.stage_id,
      rejection_reason: r.rejection_reason_id ? reasonName.get(r.rejection_reason_id) ?? null : null,
      past_stage_ids: [...(past.get(r.id) ?? [])],
    };
  });
  const active = apps.filter((a) => !['rejected', 'withdrawn'].includes(stageById.get(a.stage_id)?.kind ?? 'open'));

  // Призначені зустрічі і останнє резюме — лише для тих, хто ще в процесі
  const meetings: ReportMeeting[] = [];
  const latestDoc = new Map<string, { id: string; name: string }>();
  for (const part of chunks(active.map((a) => a.id))) {
    const { data } = await supabase
      .from('interviews')
      .select('application_id, starts_at, kind, location, meet_link')
      .in('application_id', part)
      .in('status', ['scheduled', 'rescheduled']);
    meetings.push(...((data ?? []) as ReportMeeting[]));
  }
  for (const part of chunks([...new Set(active.map((a) => a.candidate_id))])) {
    const { data } = await supabase
      .from('documents')
      .select('id, candidate_id, original_name, created_at')
      .in('candidate_id', part)
      .is('deleted_at', null)
      .order('created_at', { ascending: false });
    for (const d of (data ?? []) as { id: string; candidate_id: string; original_name: string }[]) {
      if (!latestDoc.has(d.candidate_id)) latestDoc.set(d.candidate_id, { id: d.id, name: d.original_name });
    }
  }

  const candidates: ReportCandidate[] = active
    .map((a) => {
      const s = stageById.get(a.stage_id);
      return {
        application_id: a.id,
        candidate_id: a.candidate_id,
        full_name: a.full_name,
        stage_name: s?.name ?? '—',
        stage_order: s?.sort_order ?? 0,
        document: latestDoc.get(a.candidate_id) ?? null,
      };
    })
    // Найдальші по воронці — вгорі
    .sort((a, b) => b.stage_order - a.stage_order || a.full_name.localeCompare(b.full_name, 'uk'));

  return {
    stats: clientReportStats(stages, apps, meetings),
    candidates,
    defaultTo: vacancy.client_emails?.trim() || ((manager as { email: string | null } | null)?.email ?? ''),
    sent: ((sentRows ?? []) as SentReport[]).map((m) => ({ ...m, to_emails: m.to_emails ?? [], attachments: Array.isArray(m.attachments) ? m.attachments : [] })),
  };
}
