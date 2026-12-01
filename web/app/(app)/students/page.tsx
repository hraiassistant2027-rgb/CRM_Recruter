import type { Metadata } from 'next';
import Link from 'next/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { Card, Input, PageHeader } from '@/components/ui';
import { INTERESTS, STUDENT_COLUMNS, STUDENT_STATUSES, UNIVERSITIES, type Student } from '@/lib/students';
import { ImportStudents, StatusSelect, StudentDialog, ToCandidate } from './client';

export const metadata: Metadata = { title: 'Студенти' };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const SEL = 'rounded-xl border border-field-line bg-field px-3 py-2 text-sm';

export default async function StudentsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requirePermission('candidates.read');
  const sp = await searchParams;
  const f = {
    q: (one(sp.q) ?? '').trim().slice(0, 100),
    uni: one(sp.uni) ?? '',
    course: one(sp.course) ?? '',
    year: one(sp.year) ?? '',
    interest: one(sp.interest) ?? '',
    status: one(sp.status) ?? '',
  };
  const supabase = await createClient();
  let query = supabase.from('students').select(STUDENT_COLUMNS).is('deleted_at', null).order('created_at', { ascending: false }).limit(1000);
  if (f.uni in UNIVERSITIES) query = query.eq('university', f.uni);
  if (/^[1-7]$/.test(f.course)) query = query.eq('course', Number(f.course));
  if (/^\d{4}$/.test(f.year)) query = query.eq('graduation_year', Number(f.year));
  if (f.interest in INTERESTS) query = query.eq('interest', f.interest);
  if (f.status in STUDENT_STATUSES) query = query.eq('status', f.status);
  if (f.q) {
    const pat = `%${f.q.replace(/[%_,()]/g, ' ')}%`;
    query = query.or(`full_name.ilike.${pat},specialty.ilike.${pat},faculty.ilike.${pat},phone.ilike.${pat},email.ilike.${pat}`);
  }
  const { data } = await query;
  const rows = (data ?? []) as Student[];
  const { data: allYears } = await supabase.from('students').select('graduation_year, university').is('deleted_at', null).limit(20000);
  const years = [...new Set(((allYears ?? []) as { graduation_year: number | null }[]).map((r) => r.graduation_year).filter(Boolean))].sort() as number[];
  const byUni = new Map<string, number>();
  for (const r of (allYears ?? []) as { university: string }[]) byUni.set(r.university, (byUni.get(r.university) ?? 0) + 1);
  const canEdit = can(session.permissions, 'candidates.update');
  const canCreate = can(session.permissions, 'candidates.create');

  return (
    <>
      <PageHeader
        title="Студенти"
        description="База студентів КНУБА, Європейського університету та інших — майбутні практиканти, стажери і працівники"
        actions={
          canCreate ? (
            <div className="flex flex-wrap items-start gap-2">
              <ImportStudents />
              <StudentDialog />
            </div>
          ) : undefined
        }
      />
      <div className="mb-4 rounded-2xl border border-dashed border-line bg-soft/60 px-4 py-3 text-sm text-ink-soft">
        🎓 Контакти студентів зібрані з різних <b className="text-ink">ярмарок вакансій</b> та під час{' '}
        <b className="text-ink">взаємодії з навчальними закладами</b> (КНУБА, Європейський університет та інші). Кожен запис — окрема
        картка студента-кандидата.
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {Object.entries(UNIVERSITIES).map(([k, v]) => (
          <Link key={k} href={`/students?uni=${k}`} className={`rounded-2xl p-4 shadow-card ${f.uni === k ? 'bg-soft' : 'bg-white'} hover:bg-panel`}>
            <p className="text-xs font-semibold text-ink-soft">{v}</p>
            <p className="mt-1 text-3xl font-bold tabular-nums">{byUni.get(k) ?? 0}</p>
          </Link>
        ))}
      </div>
      <Card className="mb-4">
        <form className="flex flex-wrap items-end gap-3 text-sm">
          <label className="min-w-56 flex-1">
            <span className="mb-1 block text-ink-soft">Пошук</span>
            <Input name="q" defaultValue={f.q} placeholder="ПІБ, спеціальність, телефон…" />
          </label>
          <label>
            <span className="mb-1 block text-ink-soft">Університет</span>
            <select name="uni" defaultValue={f.uni} className={SEL}>
              <option value="">усі</option>
              {Object.entries(UNIVERSITIES).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-ink-soft">Курс</span>
            <select name="course" defaultValue={f.course} className={SEL}>
              <option value="">усі</option>
              {[1, 2, 3, 4, 5, 6].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-ink-soft">Рік випуску</span>
            <select name="year" defaultValue={f.year} className={SEL}>
              <option value="">усі</option>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-ink-soft">Цікавить</span>
            <select name="interest" defaultValue={f.interest} className={SEL}>
              <option value="">усе</option>
              {Object.entries(INTERESTS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            <span className="mb-1 block text-ink-soft">Статус</span>
            <select name="status" defaultValue={f.status} className={SEL}>
              <option value="">усі</option>
              {Object.entries(STUDENT_STATUSES).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </label>
          <button className="rounded-xl bg-accent px-4 py-2 font-semibold text-on-accent">Показати</button>
          <Link href="/students" className="py-2 text-ink-soft underline">скинути</Link>
        </form>
      </Card>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-medium">Студент</th>
              <th className="px-3 py-3 font-medium">Університет</th>
              <th className="px-3 py-3 font-medium">Спеціальність</th>
              <th className="px-3 py-3 text-center font-medium">Курс</th>
              <th className="px-3 py-3 text-center font-medium">Випуск</th>
              <th className="px-3 py-3 font-medium">Цікавить</th>
              <th className="px-3 py-3 font-medium">Статус</th>
              <th className="px-3 py-3" />
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-ink-soft">Студентів не знайдено. Додайте вручну або імпортуйте з Excel.</td>
              </tr>
            )}
            {rows.map((s) => (
              <tr key={s.id} className="align-top hover:bg-surface/60">
                <td className="px-4 py-3">
                  <span className="font-medium">{s.full_name}</span>
                  <span className="block text-xs text-ink-soft">{[s.phone, s.email].filter(Boolean).join(' · ')}</span>
                  {s.notes && <span className="mt-0.5 block max-w-72 truncate text-xs text-ink-soft" title={s.notes}>{s.notes}</span>}
                </td>
                <td className="px-3 py-3">
                  {s.university === 'other' ? s.university_other ?? 'Інший' : UNIVERSITIES[s.university]}
                  {s.faculty && <span className="block text-xs text-ink-soft">{s.faculty}</span>}
                </td>
                <td className="px-3 py-3">{s.specialty ?? '—'}</td>
                <td className="px-3 py-3 text-center tabular-nums">{s.course ?? '—'}</td>
                <td className="px-3 py-3 text-center tabular-nums">{s.graduation_year ?? '—'}</td>
                <td className="px-3 py-3">{INTERESTS[s.interest]}</td>
                <td className="px-3 py-3">{canEdit ? <StatusSelect id={s.id} value={s.status} /> : STUDENT_STATUSES[s.status]}</td>
                <td className="px-3 py-3">
                  <div className="flex items-center justify-end gap-2">
                    {canCreate && <ToCandidate id={s.id} candidateId={s.candidate_id} />}
                    {canEdit && <StudentDialog student={s} />}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}
