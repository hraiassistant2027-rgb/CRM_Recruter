import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { Badge, Card, Input, PageHeader } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import { TagsEditor } from '@/components/talent-tools';

export const metadata: Metadata = { title: 'Холодна база' };

type Row = {
  candidate_id: string;
  full_name: string;
  current_position: string | null;
  city: string | null;
  phone: string | null;
  tags: string[];
  skills: string[];
  last_vacancy: string;
  last_reason: string | null;
  side: string;
  closed_at: string | null;
  in_pool: boolean;
};
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ColdBasePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission('candidates.read');
  const sp = await searchParams;
  const q = (one(sp.q) ?? '').trim().slice(0, 100);
  const tag = (one(sp.tag) ?? '').trim().slice(0, 40).toLowerCase();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('cold_base', { p_q: q || null, p_tag: tag || null, p_limit: 300 });
  const rows = (data ?? []) as Row[];
  const allTags = [...new Set(rows.flatMap((r) => r.tags ?? []))].sort();
  const canEdit = can(session.permissions, 'candidates.update');

  return (
    <>
      <PageHeader
        title="Холодна база"
        description="Кандидати, яким відмовили (або які відмовились) і які зараз ніде не в роботі. Позначайте їх тегами — при новій вакансії CRM запропонує тих, хто підходить."
      />
      <Card className="mb-4">
        <form className="flex flex-wrap items-end gap-3">
          <label className="min-w-64 flex-1 text-sm">
            <span className="mb-1 block text-ink-soft">Пошук</span>
            <Input name="q" defaultValue={q} placeholder="Будь-які слова: посада, вакансія, навичка, місто, текст резюме…" />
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
          <button className="rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent">Показати</button>
          <span className="ml-auto text-sm text-ink-soft">Знайдено: {rows.length}</span>
        </form>
      </Card>
      {error && <p className="mb-3 text-sm text-danger">Не вдалося завантажити холодну базу.</p>}
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-medium">Кандидат</th>
              <th className="px-3 py-3 font-medium">Остання вакансія</th>
              <th className="px-3 py-3 font-medium">Причина</th>
              <th className="px-3 py-3 font-medium">Коли</th>
              <th className="px-3 py-3 font-medium">Теги</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-ink-soft">Нікого не знайдено.</td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.candidate_id} className="align-top hover:bg-surface/60">
                <td className="px-4 py-3">
                  <Link href={`/candidates/${r.candidate_id}`} className="font-medium hover:underline">
                    {r.full_name}
                  </Link>
                  {r.in_pool && <span className="ml-2 text-xs text-[#8a6100]">★ у перспективних</span>}
                  <div className="text-xs text-ink-soft">{[r.current_position, r.city, r.phone].filter(Boolean).join(' · ')}</div>
                </td>
                <td className="px-3 py-3">{r.last_vacancy}</td>
                <td className="px-3 py-3">
                  <Badge tone={r.side === 'withdrawn' ? 'warn' : 'neutral'}>{r.side === 'withdrawn' ? 'відмовився' : 'наша відмова'}</Badge>
                  {r.last_reason && <div className="mt-1 text-xs text-ink-soft">{r.last_reason}</div>}
                </td>
                <td className="px-3 py-3 text-xs">{r.closed_at ? formatDate(r.closed_at) : '—'}</td>
                <td className="min-w-56 px-3 py-3">
                  <TagsEditor candidateId={r.candidate_id} initial={r.tags ?? []} canEdit={canEdit} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
