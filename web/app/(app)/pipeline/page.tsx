import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { can, canOn } from '@/lib/permissions';
import { Card, PageHeader, Select } from '@/components/ui';
import { PipelineBoard } from '@/components/pipeline-board';
import { VacancyStages } from '@/components/vacancy-stages';
import { loadBoard } from '../vacancies/load';

export const metadata: Metadata = { title: 'Воронка рекрутингу' };

export default async function PipelinePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission('applications.read');
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = await supabase
    .from('vacancies')
    .select('id, title, pipeline_id, status, recruiter_id, hiring_manager_id, site_id')
    .in('status', ['open', 'on_hold', 'draft'])
    .order('opened_at', { ascending: false });
  const all = (data ?? []) as { id: string; title: string; pipeline_id: string; status: string; recruiter_id: string | null; hiring_manager_id: string | null; site_id: string | null }[];
  const isMine = (v: (typeof all)[number]) => v.recruiter_id === session.userId || v.hiring_manager_id === session.userId;
  // «Лише мої вакансії»: за замовчуванням для рекрутерів (адміністратори бачать усі); ?mine=0 / ?mine=1 — перемикач
  const mineParam = Array.isArray(sp.mine) ? sp.mine[0] : sp.mine;
  const hasMine = all.some(isMine);
  const mine = hasMine && (mineParam === '1' || (mineParam !== '0' && !can(session.permissions, 'users.manage')));
  const wanted = Array.isArray(sp.vacancy) ? sp.vacancy[0] : sp.vacancy;
  // Мої вакансії — першими; чернетки — в кінці
  const rank = (v: (typeof all)[number]) => (isMine(v) ? 0 : 2) + (v.status === 'draft' ? 1 : 0);
  const vacancies = all
    .filter((v) => !mine || isMine(v) || v.id === wanted)
    .map((v, i) => ({ v, i }))
    .sort((a, b) => rank(a.v) - rank(b.v) || a.i - b.i)
    .map(({ v }) => v);
  const current = vacancies.find((v) => v.id === wanted) ?? vacancies[0];
  const board = current ? await loadBoard(supabase, current.id, current.pipeline_id) : null;
  const { data: gAccount } = await supabase.from('email_accounts').select('status').eq('user_id', session.userId).maybeSingle();

  return (
    <>
      <PageHeader title="Воронка рекрутингу" description="Кандидати по етапах відбору для кожної вакансії" />
      {vacancies.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-soft">
            Активних вакансій немає.{' '}
            {can(session.permissions, 'vacancies.manage') && (
              <Link href="/vacancies/new" className="underline">
                Створити вакансію
              </Link>
            )}
          </p>
        </Card>
      ) : (
        <>
          <Card className="mb-4">
            <form method="get" className="flex flex-wrap items-end gap-3">
              <label className="block min-w-64 flex-1">
                <span className="mb-1.5 block text-sm font-medium">Вакансія</span>
                <Select name="vacancy" defaultValue={current?.id}>
                  {vacancies.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                      {v.status === 'draft' ? ' (чернетка)' : ''}
                    </option>
                  ))}
                </Select>
              </label>
              <input type="hidden" name="mine" value={mine ? '1' : '0'} />
              <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-on-accent hover:bg-accent-strong">
                Показати
              </button>
              {hasMine && (
                <Link href={mine ? '/pipeline?mine=0' : '/pipeline?mine=1'} className="px-2 py-2 text-sm underline">
                  {mine ? 'Показати всі вакансії' : 'Лише мої вакансії'}
                </Link>
              )}
              {current && (
                <Link href={`/vacancies/${current.id}`} className="px-2 py-2 text-sm underline">
                  Сторінка вакансії →
                </Link>
              )}
            </form>
          </Card>
          {board && current && canOn(session.permissions, 'vacancies.manage', current.recruiter_id === session.userId || current.hiring_manager_id === session.userId) && (
            <VacancyStages
              key={current.id}
              vacancyId={current.id}
              stages={board.allStages.filter((st) => !['rejected', 'withdrawn'].includes(st.kind))}
              hidden={board.hidden}
            />
          )}
          {board && (
            <PipelineBoard
              stages={board.stages}
              cards={board.cards}
              reasons={board.reasons}
              googleReady={gAccount?.status === 'active'}
              sites={board.sites}
              defaultSiteId={current?.site_id ?? null}
              canMove={
                !!current &&
                canOn(session.permissions, 'applications.update', current.recruiter_id === session.userId || current.hiring_manager_id === session.userId)
              }
            />
          )}
        </>
      )}
    </>
  );
}
