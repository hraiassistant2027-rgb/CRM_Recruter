import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { Card, Input, PageHeader } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import { RemoveFromPoolButton } from '@/components/talent-tools';

export const metadata: Metadata = { title: 'Перспективні кандидати' };

type Entry = {
  id: string;
  candidate_id: string;
  target_role: string | null;
  reason: string | null;
  added_at: string;
  added_by: string | null;
  removed_at: string | null;
  removed_reason: string | null;
  from_vacancy_id: string | null;
  candidates: { full_name: string; current_position: string | null; city: string | null; phone: string | null; tags: string[] } | null;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function TalentPoolPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission('candidates.read');
  const sp = await searchParams;
  const q = (one(sp.q) ?? '').trim().slice(0, 100).toLowerCase();
  const tag = (one(sp.tag) ?? '').trim().slice(0, 40).toLowerCase();
  const history = one(sp.history) === '1';
  const supabase = await createClient();

  let query = supabase
    .from('talent_pool')
    .select('id, candidate_id, target_role, reason, added_at, added_by, removed_at, removed_reason, from_vacancy_id, candidates(full_name, current_position, city, phone, tags)')
    .order(history ? 'removed_at' : 'added_at', { ascending: false })
    .limit(500);
  query = history ? query.not('removed_at', 'is', null) : query.is('removed_at', null);
  const { data } = await query;
  let rows = ((data ?? []) as unknown as Entry[]).filter((r) => r.candidates);
  if (q) rows = rows.filter((r) => [r.candidates!.full_name, r.candidates!.current_position, r.target_role, r.reason, ...(r.candidates!.tags ?? [])].some((t) => t?.toLowerCase().includes(q)));
  if (tag) rows = rows.filter((r) => (r.candidates!.tags ?? []).includes(tag));

  const ids = rows.map((r) => r.candidate_id);
  const userIds = [...new Set(rows.map((r) => r.added_by).filter(Boolean))] as string[];
  const vacIds = [...new Set(rows.map((r) => r.from_vacancy_id).filter(Boolean))] as string[];
  const [{ data: apps }, { data: notes }, { data: users }, { data: vacs }] = await Promise.all([
    ids.length ? supabase.from('applications').select('candidate_id').in('candidate_id', ids).is('deleted_at', null) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from('notes').select('candidate_id').in('candidate_id', ids).is('deleted_at', null) : Promise.resolve({ data: [] }),
    userIds.length ? supabase.from('profiles').select('id, full_name').in('id', userIds) : Promise.resolve({ data: [] }),
    vacIds.length ? supabase.from('vacancies').select('id, title').in('id', vacIds) : Promise.resolve({ data: [] }),
  ]);
  const count = (list: { candidate_id: string }[] | null) => {
    const m = new Map<string, number>();
    for (const x of list ?? []) m.set(x.candidate_id, (m.get(x.candidate_id) ?? 0) + 1);
    return m;
  };
  const appCount = count(apps as { candidate_id: string }[]);
  const noteCount = count(notes as { candidate_id: string }[]);
  const userName = new Map(((users ?? []) as { id: string; full_name: string }[]).map((u) => [u.id, u.full_name]));
  const vacTitle = new Map(((vacs ?? []) as { id: string; title: string }[]).map((v) => [v.id, v.title]));
  const allTags = [...new Set(rows.flatMap((r) => r.candidates!.tags ?? []))].sort();
  const canEdit = can(session.permissions, 'candidates.update');

  return (
    <>
      <PageHeader
        title="Перспективні кандидати"
        description="Хороші кандидати, які не підійшли під конкретну пропозицію. Додаються кнопкою «До перспективних» у картці кандидата; при новій вакансії CRM пропонує їх на сторінці вакансії."
      />
      <Card className="mb-4">
        <form className="flex flex-wrap items-end gap-3">
          <label className="min-w-64 flex-1 text-sm">
            <span className="mb-1 block text-ink-soft">Пошук</span>
            <Input name="q" defaultValue={q} placeholder="Ім’я, посада, роль, тег…" />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-ink-soft">Тег</span>
            <select name="tag" defaultValue={tag} className="rounded-xl border border-field-line bg-field px-3 py-2 text-sm">
              <option value="">усі</option>
              {allTags.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          {history && <input type="hidden" name="history" value="1" />}
          <button className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent">Показати</button>
          <Link href={history ? '/talent-pool' : '/talent-pool?history=1'} className="ml-auto text-sm underline">
            {history ? '← Поточні перспективні' : 'Історія (прибрані з резерву) →'}
          </Link>
        </form>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-medium">Кандидат</th>
              <th className="px-3 py-3 font-medium">На яку роль</th>
              <th className="px-3 py-3 font-medium">Чому перспективний</th>
              <th className="px-3 py-3 font-medium">Теги</th>
              <th className="px-3 py-3 font-medium">Історія</th>
              <th className="px-3 py-3 font-medium">{history ? 'Прибрано' : 'Додано'}</th>
              {!history && canEdit && <th className="px-3 py-3" />}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-ink-soft">
                  {history ? 'Історія порожня.' : 'Поки нікого немає. Відкрийте картку кандидата і натисніть «До перспективних».'}
                </td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className="align-top hover:bg-surface/60">
                <td className="px-4 py-3">
                  <Link href={`/candidates/${r.candidate_id}`} className="font-medium hover:underline">
                    {r.candidates!.full_name}
                  </Link>
                  <div className="text-xs text-ink-soft">{[r.candidates!.current_position, r.candidates!.city, r.candidates!.phone].filter(Boolean).join(' · ')}</div>
                </td>
                <td className="px-3 py-3">{r.target_role ?? '—'}</td>
                <td className="max-w-72 px-3 py-3 text-xs">
                  <span className="line-clamp-3" title={r.reason ?? ''}>{r.reason ?? '—'}</span>
                  {r.from_vacancy_id && <span className="mt-1 block text-ink-soft">з вакансії «{vacTitle.get(r.from_vacancy_id) ?? '…'}»</span>}
                </td>
                <td className="px-3 py-3">
                  <div className="flex flex-wrap gap-1">
                    {(r.candidates!.tags ?? []).map((t) => (
                      <Link key={t} href={`/talent-pool?tag=${encodeURIComponent(t)}`} className="rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-accent-strong">
                        {t}
                      </Link>
                    ))}
                  </div>
                </td>
                <td className="px-3 py-3 text-xs text-ink-soft">
                  вакансій: {appCount.get(r.candidate_id) ?? 0}
                  <br />
                  нотаток: {noteCount.get(r.candidate_id) ?? 0}
                </td>
                <td className="px-3 py-3 text-xs">
                  {formatDate(history ? r.removed_at! : r.added_at)}
                  <span className="block text-ink-soft">{history ? r.removed_reason ?? '' : userName.get(r.added_by ?? '') ?? ''}</span>
                </td>
                {!history && canEdit && (
                  <td className="px-3 py-3">
                    <RemoveFromPoolButton entryId={r.id} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
