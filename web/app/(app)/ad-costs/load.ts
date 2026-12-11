import 'server-only';
import { createClient } from '@/lib/supabase/server';
import type { AdHire, AdInvoice, AdPublication, AdVacancy } from '@/lib/ad-costs';

export type AdPublicationRow = AdPublication & { created_at: string; created_by: string | null };
export type AdVacancyRow = AdVacancy & { hiring_manager_id: string | null };

const num = (v: unknown) => (v == null ? null : Number(v));

export async function loadAdData(vacancyId?: string) {
  const supabase = await createClient();
  let pubQuery = supabase
    .from('ad_publications')
    .select('id, invoice_id, vacancy_id, published_on, quantity, note, created_at, created_by')
    .order('published_on', { ascending: false })
    .limit(10000);
  if (vacancyId) pubQuery = pubQuery.eq('vacancy_id', vacancyId);
  // Найнятих беремо з воронки: джерело — з відгуку, інакше з картки кандидата
  let hireQuery = supabase
    .from('applications')
    .select('vacancy_id, hired_at, source_id, candidates(source_id)')
    .not('hired_at', 'is', null)
    .is('deleted_at', null)
    .limit(10000);
  if (vacancyId) hireQuery = hireQuery.eq('vacancy_id', vacancyId);
  const [inv, pubs, hires, sources] = await Promise.all([
    supabase
      .from('ad_invoices')
      .select('id, source_id, legal_entity_id, number, amount, paid_on, kind, publications, valid_until, period_from, period_to, comment')
      .order('paid_on', { ascending: false })
      .limit(5000),
    pubQuery,
    hireQuery,
    supabase.from('sources').select('id, name, color, is_active').order('sort_order').order('name'),
  ]);
  const invoices: AdInvoice[] = (inv.data ?? []).map((i) => ({ ...i, amount: Number(i.amount), publications: num(i.publications) }) as AdInvoice);
  const hireRows = (hires.data ?? []) as unknown as { vacancy_id: string; hired_at: string; source_id: string | null; candidates: { source_id: string | null } | null }[];
  return {
    invoices,
    publications: (pubs.data ?? []) as AdPublicationRow[],
    hires: hireRows.map((h): AdHire => ({ vacancy_id: h.vacancy_id, hired_at: h.hired_at, source_id: h.source_id ?? h.candidates?.source_id ?? null })),
    sources: (sources.data ?? []) as { id: string; name: string; color: string; is_active: boolean }[],
    error: inv.error ?? pubs.error ?? hires.error ?? null,
  };
}
