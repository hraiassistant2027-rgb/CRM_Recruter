import Link from '@/components/link';
import { createClient } from '@/lib/supabase/server';
import { Card } from '@/components/ui';
import { AddSuggestedButton } from '@/components/talent-tools';

type S = { candidate_id: string; full_name: string; current_position: string | null; city: string | null; tags: string[]; origin: string; score: number; matched: string[] };

// Кого з перспективних і холодної бази варто запропонувати на цю вакансію
export async function VacancySuggestions({ vacancyId, canAdd }: { vacancyId: string; canAdd: boolean }) {
  const supabase = await createClient();
  const { data } = await supabase.rpc('suggest_for_vacancy', { p_vacancy: vacancyId });
  const rows = (data ?? []) as S[];
  return (
    <Card className="mt-6">
      <div className="mb-3">
        <h2 className="text-lg font-bold tracking-tight">Підходящі кандидати з резерву</h2>
        <p className="text-xs text-ink-soft">
          CRM порівнює назву і вимоги вакансії з посадою, навичками й тегами кандидатів із розділів «Перспективні кандидати» і «Холодна база».
        </p>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-ink-soft">Збігів не знайдено. Додавайте кандидатам теги — тоді підбір буде точнішим.</p>
      ) : (
        <ul className="divide-y divide-line">
          {rows.map((r) => (
            <li key={r.candidate_id} className="flex flex-wrap items-center gap-3 py-2.5">
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${r.origin === 'pool' ? 'bg-[#fff6d6] text-[#8a6100]' : 'bg-panel text-ink-soft'}`}>
                {r.origin === 'pool' ? '★ перспективний' : '❄ холодна база'}
              </span>
              <span className="min-w-0 flex-1">
                <Link href={`/candidates/${r.candidate_id}`} className="font-medium hover:underline">
                  {r.full_name}
                </Link>
                <span className="block truncate text-xs text-ink-soft">
                  {[r.current_position, r.city].filter(Boolean).join(' · ')}
                  {r.tags?.length ? ` · теги: ${r.tags.join(', ')}` : ''}
                </span>
              </span>
              <span className="text-xs text-ink-soft" title="Скільки ключових слів вакансії збіглося">
                збігів: <b className="text-ink">{r.score}</b>
              </span>
              {canAdd && <AddSuggestedButton vacancyId={vacancyId} candidateId={r.candidate_id} />}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
