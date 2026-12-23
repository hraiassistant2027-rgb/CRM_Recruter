import Link from '@/components/link';
import { createClient } from '@/lib/supabase/server';
import { Alert, Card, Input, Select } from '@/components/ui';
import { CATEGORY_LABELS, isCategory } from '@/lib/vacancies';
import { DISMISSAL_LABELS, DISMISSAL_REASONS, isDismissalReason, reasonsText, workedText } from '@/lib/dismissals';
import { candidateTitle } from '@/lib/candidate-name';

type Row = {
  id: string;
  candidate_id: string;
  vacancy_id: string;
  recruiter_id: string | null;
  hired_at: string;
  dismissed_on: string;
  dismissal_reasons: string[];
  dismissal_other: string | null;
  dismissal_note: string | null;
  candidates: { full_name: string; phone: string | null; category: string | null } | null;
  vacancies: { title: string; category: string | null; recruiter_id: string | null } | null;
};

const isDate = (d: string | undefined): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d);
const uaDate = (d: string) => d.split('-').reverse().join('.');

// Статус «Звільнені» в базі кандидатів: хто, з якої вакансії, коли і чому звільнився.
// Сюди ведуть плитки і причини з дашборда та «Мого столу».
export async function DismissedList({
  userId,
  params,
}: {
  userId: string;
  params: { reason?: string; from?: string; to?: string; category?: string; mine?: string; hired_from?: string };
}) {
  const reason = isDismissalReason(params.reason) ? params.reason : null;
  const category = isCategory(params.category) ? params.category : null;
  const from = isDate(params.from) ? params.from : null;
  const to = isDate(params.to) ? params.to : null;
  const hiredFrom = isDate(params.hired_from) ? params.hired_from : null;
  const mine = params.mine === '1';

  const supabase = await createClient();
  let q = supabase
    .from('applications')
    .select('id, candidate_id, vacancy_id, recruiter_id, hired_at, dismissed_on, dismissal_reasons, dismissal_other, dismissal_note, candidates(full_name, phone, category), vacancies!inner(title, category, recruiter_id)')
    .not('dismissed_on', 'is', null)
    .not('hired_at', 'is', null)
    .is('deleted_at', null)
    .is('vacancies.deleted_at', null)
    .order('dismissed_on', { ascending: false })
    .limit(500);
  if (reason) q = q.contains('dismissal_reasons', [reason]);
  if (category) q = q.eq('vacancies.category', category);
  if (from) q = q.gte('dismissed_on', from);
  if (to) q = q.lte('dismissed_on', to);
  if (hiredFrom) q = q.gte('hired_at', `${hiredFrom}T00:00:00+02:00`);
  const [{ data, error }, { data: owners }] = await Promise.all([q, supabase.from('profiles').select('id, full_name')]);
  let rows = (data ?? []) as unknown as Row[];
  if (mine) rows = rows.filter((r) => r.recruiter_id === userId || r.vacancies?.recruiter_id === userId);
  const ownerName = new Map((owners ?? []).map((o: { id: string; full_name: string }) => [o.id, o.full_name]));

  // Підсумок причин для цього списку
  const counts = new Map<string, number>();
  for (const r of rows) for (const c of r.dismissal_reasons) counts.set(c, (counts.get(c) ?? 0) + 1);
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]);

  return (
    <>
      <Card className="mb-4">
        <form className="grid gap-3 md:grid-cols-[1fr_1fr_10rem_10rem_auto] md:items-end">
          <input type="hidden" name="review" value="dismissed" />
          {mine && <input type="hidden" name="mine" value="1" />}
          {hiredFrom && <input type="hidden" name="hired_from" value={hiredFrom} />}
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Причина</span>
            <Select name="reason" defaultValue={reason ?? ''}>
              <option value="">Усі причини</option>
              {DISMISSAL_REASONS.map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Категорія</span>
            <Select name="category" defaultValue={category ?? ''}>
              <option value="">Усі</option>
              {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
                <option key={v} value={v}>{l}</option>
              ))}
            </Select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">Звільнені з</span>
            <Input type="date" name="from" defaultValue={from ?? ''} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium">по</span>
            <Input type="date" name="to" defaultValue={to ?? ''} />
          </label>
          <button type="submit" className="rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-on-accent hover:bg-accent-strong">
            Показати
          </button>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm md:col-span-5">
            {mine && <span className="text-ink-soft">Лише мої найми{hiredFrom ? ` з ${uaDate(hiredFrom)}` : ''}</span>}
            <Link href="/candidates?review=dismissed" className="text-ink-soft underline">Скинути фільтри</Link>
            <Link href="/candidates" className="ml-auto text-ink-soft underline">← До бази кандидатів</Link>
          </div>
        </form>
      </Card>

      {error && <Alert>Не вдалося завантажити список звільнених.</Alert>}

      <p className="mb-2 text-sm text-ink-soft">
        {rows.length === 0 ? 'Звільнених не знайдено' : `Звільнених: ${rows.length}`}
        {top.length > 0 && ` · ${top.map(([c, n]) => `${DISMISSAL_LABELS[c] ?? c} — ${n}`).join(', ')}`}
      </p>

      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-3xl bg-white shadow-card">
          <table className="w-full text-sm md:min-w-[760px]">
            <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft max-md:hidden">
              <tr>
                <th className="px-4 py-3 font-medium">Кандидат</th>
                <th className="px-4 py-3 font-medium">Вакансія</th>
                <th className="px-4 py-3 font-medium">Звільнено</th>
                <th className="px-4 py-3 font-medium">Пропрацював(ла)</th>
                <th className="px-4 py-3 font-medium">Причина</th>
                <th className="px-4 py-3 font-medium">Рекрутер</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className="align-top hover:bg-surface/60 max-md:block max-md:px-4 max-md:py-3">
                  <td className="px-4 py-3 max-md:block max-md:p-0">
                    <Link href={`/candidates/${r.candidate_id}`} className="font-medium hover:underline">
                      {r.candidates ? candidateTitle(r.candidates.full_name, r.candidates.phone, r.candidates.category) : 'Кандидат'}
                    </Link>
                  </td>
                  <td className="px-4 py-3 max-md:block max-md:p-0 max-md:text-xs">
                    <Link href={`/vacancies/${r.vacancy_id}`} className="hover:underline">{r.vacancies?.title ?? 'Вакансія'}</Link>
                  </td>
                  <td className="px-4 py-3 tabular-nums max-md:inline max-md:p-0 max-md:text-xs">{uaDate(r.dismissed_on)}</td>
                  <td className="px-4 py-3 text-ink-soft max-md:inline max-md:p-0 max-md:pl-2 max-md:text-xs">{workedText(r.hired_at, r.dismissed_on)}</td>
                  <td className="px-4 py-3 max-md:block max-md:p-0 max-md:pt-1">
                    <span className="font-medium text-danger">{reasonsText(r.dismissal_reasons, r.dismissal_other)}</span>
                    {r.dismissal_note && <div className="mt-0.5 text-xs text-ink-soft">«{r.dismissal_note}»</div>}
                  </td>
                  <td className="px-4 py-3 text-ink-soft max-md:hidden">{ownerName.get(r.recruiter_id ?? r.vacancies?.recruiter_id ?? '') ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
