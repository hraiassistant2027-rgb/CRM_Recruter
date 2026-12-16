import type { SupabaseClient } from '@supabase/supabase-js';
import { eventDates } from '@/lib/learning';
import { UNI_BRIEF_COLUMNS, type UniBrief } from '@/components/uni-tag';

// Довідники для форми проєкту: вузи, заходи, люди з команди
export async function projectOptions(supabase: SupabaseClient) {
  const [{ data: u }, { data: e }, { data: p }] = await Promise.all([
    supabase.from('universities').select(UNI_BRIEF_COLUMNS).order('name').limit(500),
    supabase.from('learning_events').select('id, title, starts_on, ends_on, dates_text').order('starts_on', { ascending: false, nullsFirst: false }).limit(500),
    supabase.from('profiles').select('id, full_name, is_active').order('full_name'),
  ]);
  const unis = (u ?? []) as UniBrief[];
  const events = (e ?? []) as { id: string; title: string; starts_on: string | null; ends_on: string | null; dates_text: string | null }[];
  const people = ((p ?? []) as { id: string; full_name: string; is_active: boolean }[]).filter((x) => x.is_active !== false);
  return {
    unis,
    eventTitle: new Map(events.map((x) => [x.id, x.title])),
    events: events.map((x) => ({ id: x.id, label: `${x.title} — ${eventDates(x)}` })),
    universities: unis.map((x) => ({ id: x.id, label: x.short_name ? `${x.short_name} — ${x.name}` : x.name })),
    people: people.map((x) => ({ id: x.id, label: x.full_name })),
  };
}
