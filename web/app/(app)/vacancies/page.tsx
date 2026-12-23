import type { Metadata } from 'next';
import Link from '@/components/link';
import { Avatar } from '@/components/avatar';
import { Plus } from 'lucide-react';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { can } from '@/lib/permissions';
import { Badge, Card, PageHeader, Select } from '@/components/ui';
import { formatDate } from '@/lib/candidates';
import {
  CATEGORY_LABELS,
  CATEGORY_SHORT,
  isCategory,
  PRIORITY_LABELS,
  VACANCY_COLUMNS,
  VACANCY_STATUS_LABELS,
  VACANCY_STATUS_TONE,
  type VacancyRow,
} from '@/lib/vacancies';

export const metadata: Metadata = { title: 'Вакансії' };

export default async function VacanciesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission('vacancies.read');
  const sp = await searchParams;
  const statusParam = Array.isArray(sp.status) ? sp.status[0] : sp.status;
  const status = statusParam && (statusParam === 'all' || statusParam in VACANCY_STATUS_LABELS) ? statusParam : 'active';
  const mine = (Array.isArray(sp.mine) ? sp.mine[0] : sp.mine) === '1';
  const categoryParam = Array.isArray(sp.category) ? sp.category[0] : sp.category;
  const category = isCategory(categoryParam) ? categoryParam : '';

  const supabase = await createClient();
  let query = supabase.from('vacancies').select(VACANCY_COLUMNS).order('opened_at', { ascending: false }).limit(500);
  if (status === 'active') query = query.in('status', ['open', 'on_hold', 'draft']);
  else if (status !== 'all') query = query.eq('status', status);
  if (mine) query = query.eq('recruiter_id', session.userId);
  if (category) query = query.eq('category', category);

  const [{ data }, { data: counts }, { data: stages }, { data: departments }, { data: users }, { data: entities }] = await Promise.all([
    query,
    supabase.rpc('vacancy_stage_counts'),
    supabase.from('pipeline_stages').select('id, kind'),
    supabase.from('departments').select('id, name'),
    supabase.from('profiles').select('id, full_name, avatar_path, avatar_updated_at'),
    supabase.from('legal_entities').select('id, color'),
  ]);
  const entityColor = new Map(((entities ?? []) as { id: string; color: string }[]).map((e) => [e.id, e.color]));
  const vacancies = (data ?? []) as VacancyRow[];
  const kindOf = new Map(((stages ?? []) as { id: string; kind: string }[]).map((s) => [s.id, s.kind]));
  const deptName = new Map(((departments ?? []) as { id: string; name: string }[]).map((d) => [d.id, d.name]));
  const userName = new Map(((users ?? []) as { id: string; full_name: string }[]).map((u) => [u.id, u.full_name]));
  const userAvatar = new Map(
    ((users ?? []) as { id: string; avatar_path: string | null; avatar_updated_at: string | null }[]).map((u) => [u.id, u.avatar_path ? u.avatar_updated_at : null]),
  );
  const stats = new Map<string, { active: number; hired: number }>();
  for (const row of (counts ?? []) as { vacancy_id: string; stage_id: string; cnt: number }[]) {
    const s = stats.get(row.vacancy_id) ?? { active: 0, hired: 0 };
    const kind = kindOf.get(row.stage_id);
    if (kind === 'hired') s.hired += Number(row.cnt);
    else if (kind === 'open' || kind === 'offer') s.active += Number(row.cnt);
    stats.set(row.vacancy_id, s);
  }

  return (
    <>
      <PageHeader
        title="Вакансії"
        actions={
          can(session.permissions, 'vacancies.manage') ? (
            <Link href="/vacancies/new" className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-on-accent hover:bg-accent-strong">
              <Plus className="h-4 w-4" aria-hidden /> Нова вакансія
            </Link>
          ) : undefined
        }
      />

      <Card className="mb-4">
        <form method="get" className="flex flex-wrap items-end gap-4">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Статус</span>
            <Select name="status" defaultValue={status}>
              <option value="active">Активні (відкриті, на паузі, чернетки)</option>
              {Object.entries(VACANCY_STATUS_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
              <option value="all">Усі</option>
            </Select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Категорія</span>
            <Select name="category" defaultValue={category}>
              <option value="">Усі категорії</option>
              {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <input type="checkbox" name="mine" value="1" defaultChecked={mine} className="accent-[var(--color-accent-strong)]" />
            Лише мої
          </label>
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-on-accent hover:bg-accent-strong">
            Показати
          </button>
        </form>
      </Card>

      {vacancies.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-soft">Вакансій не знайдено.</p>
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-3xl bg-white shadow-card">
          <table className="w-full text-sm md:min-w-[980px]">
            <thead className="border-b max-md:hidden border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
              <tr>
                <th className="px-4 py-3 font-medium">Вакансія</th>
                <th className="px-3 py-3 text-center font-medium" title="Клас складності A, B, C, D">Складність</th>
                <th className="px-3 py-3 font-medium">Пріоритет</th>
                <th className="px-3 py-3 font-medium">Дата відкриття</th>
                <th className="px-3 py-3 font-medium">Напрямок</th>
                <th className="px-3 py-3 font-medium">Замовник</th>
                <th className="px-3 py-3 font-medium">Відповідальний рекрутер</th>
                <th className="px-3 py-3 text-center font-medium">У відборі</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {vacancies.map((v) => {
                const s = stats.get(v.id) ?? { active: 0, hired: 0 };
                const customer = (v.hiring_manager_id && userName.get(v.hiring_manager_id)) || v.hiring_manager_name || '—';
                return (
                  <tr key={v.id} className="hover:bg-surface/60 max-md:flex max-md:items-center max-md:gap-3 max-md:px-4 max-md:py-3">
                    <td className="px-4 py-3 max-md:min-w-0 max-md:flex-1 max-md:p-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: (v.legal_entity_id && entityColor.get(v.legal_entity_id)) || '#D1D5DB' }}
                          aria-hidden
                        />
                        <Link href={`/vacancies/${v.id}`} className="font-medium hover:underline">
                          {v.title}
                        </Link>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1 pl-[18px]">
                        <Badge tone={VACANCY_STATUS_TONE[v.status]}>{VACANCY_STATUS_LABELS[v.status]}</Badge>
                        <Badge>{CATEGORY_SHORT[v.category] ?? v.category}</Badge>
                      </div>
                    </td>
                    <td className="max-md:hidden px-3 py-3 text-center">
                      {v.difficulty_class ? (
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-sm font-bold text-accent-strong">{v.difficulty_class}</span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="max-md:hidden px-3 py-3">
                      <Badge tone={v.priority === 'high' ? 'warn' : 'neutral'}>{PRIORITY_LABELS[v.priority] ?? v.priority}</Badge>
                    </td>
                    <td className="max-md:hidden px-3 py-3 text-xs">{formatDate(v.opened_at)}</td>
                    <td className="max-md:hidden px-3 py-3">{(v.department_id && deptName.get(v.department_id)) || '—'}</td>
                    <td className="max-md:hidden px-3 py-3">{customer}</td>
                    <td className="max-md:hidden px-3 py-3">
                      {v.recruiter_id && userName.get(v.recruiter_id) ? (
                        <span className="flex items-center gap-2">
                          <Avatar id={v.recruiter_id} name={userName.get(v.recruiter_id)!} version={userAvatar.get(v.recruiter_id)} size={26} />
                          {userName.get(v.recruiter_id)}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-3 py-3 text-center font-semibold tabular-nums max-md:p-0 max-md:text-lg" title="У відборі">{s.active}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
