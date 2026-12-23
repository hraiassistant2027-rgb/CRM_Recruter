import type { Metadata } from 'next';
import Link from '@/components/link';
import { requirePermission } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { Card, Input, PageHeader } from '@/components/ui';
import { INTERESTS, STUDENT_COLUMNS, STUDENT_STATUSES, UNIVERSITIES, universityLabel, type Student } from '@/lib/students';
import { CheckCircle2, FileText, LayoutGrid, List, Mail, MessageCircle, Phone, TriangleAlert } from 'lucide-react';
import { ImportStudents, StatusSelect, StudentDialog, ToCandidate } from './client';
import { matchUniversity } from '@/lib/learning';
import { UNI_BRIEF_COLUMNS, UniLogo, type UniBrief } from '@/components/uni-tag';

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
    event: (one(sp.event) ?? '').slice(0, 200),
    view: one(sp.view) === 'table' ? 'table' : 'cards',
  };
  const supabase = await createClient();
  let query = supabase.from('students').select(STUDENT_COLUMNS).is('deleted_at', null).order('created_at', { ascending: false }).limit(1000);
  if (f.uni in UNIVERSITIES) query = query.eq('university', f.uni);
  if (/^[1-7]$/.test(f.course)) query = query.eq('course', Number(f.course));
  if (/^\d{4}$/.test(f.year)) query = query.eq('graduation_year', Number(f.year));
  if (f.interest in INTERESTS) query = query.eq('interest', f.interest);
  if (f.status in STUDENT_STATUSES) query = query.eq('status', f.status);
  if (f.event) query = query.eq('event', f.event);
  if (f.q) {
    const pat = `%${f.q.replace(/[%_,()]/g, ' ')}%`;
    query = query.or(`full_name.ilike.${pat},specialty.ilike.${pat},faculty.ilike.${pat},phone.ilike.${pat},email.ilike.${pat},notes.ilike.${pat}`);
  }
  const { data } = await query;
  const rows = (data ?? []) as Student[];
  const { data: allYears } = await supabase.from('students').select('graduation_year, university, event').is('deleted_at', null).limit(20000);
  const years = [...new Set(((allYears ?? []) as { graduation_year: number | null }[]).map((r) => r.graduation_year).filter(Boolean))].sort() as number[];
  const byUni = new Map<string, number>();
  for (const r of (allYears ?? []) as { university: string }[]) byUni.set(r.university, (byUni.get(r.university) ?? 0) + 1);
  const byEvent = new Map<string, number>();
  for (const r of (allYears ?? []) as { event: string | null }[]) if (r.event) byEvent.set(r.event, (byEvent.get(r.event) ?? 0) + 1);
  const events = [...byEvent.entries()].sort((a, b) => b[1] - a[1]);
  // Логотипи вузів із «Вузів на контакті»: за назвою вузу студента або за назвою заходу («КНУБА, березень 2025»)
  const { data: uniData } = await supabase.from('universities').select(UNI_BRIEF_COLUMNS).limit(500);
  const unis = (uniData ?? []) as UniBrief[];
  const uniFor = (text: string | null | undefined) => {
    const id = matchUniversity(text ?? null, unis);
    return id ? (unis.find((u) => u.id === id) ?? null) : null;
  };
  const studentUni = (st: Student) => uniFor(universityLabel(st)) ?? uniFor(st.event);
  const qs = (patch: Record<string, string>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...f, ...patch })) if (v && !(k === 'view' && v === 'cards')) p.set(k, v);
    const str = p.toString();
    return str ? `/students?${str}` : '/students';
  };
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
              <StudentDialog />
              <ImportStudents />
            </div>
          ) : undefined
        }
      />
      <div className="mb-4 rounded-2xl border border-dashed border-line bg-soft/60 px-4 py-3 text-sm text-ink-soft">
        🎓 Контакти студентів зібрані з різних <b className="text-ink">ярмарок вакансій</b> та під час{' '}
        <b className="text-ink">взаємодії з навчальними закладами</b> (КНУБА, Європейський університет та інші). Кожен запис — окрема
        картка студента-кандидата.
      </div>
      <div className="mb-4 grid grid-cols-3 gap-2 md:gap-3">
        {Object.entries(UNIVERSITIES).map(([k, v]) => (
          <Link key={k} href={`/students?uni=${k}`} className={`rounded-2xl p-3 shadow-card md:p-4 ${f.uni === k ? 'bg-soft' : 'bg-white'} hover:bg-panel`}>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-soft md:text-xs">
              {uniFor(v) && <UniLogo uni={uniFor(v)!} size={20} />}
              <span className="line-clamp-2">{v}</span>
            </p>
            <p className="mt-1 text-3xl font-bold tabular-nums">{byUni.get(k) ?? 0}</p>
          </Link>
        ))}
      </div>
      {events.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-ink-soft">Звідки:</span>
          <Link href={qs({ event: '' })} className={`rounded-full px-3 py-1 ${!f.event ? 'bg-accent text-on-accent' : 'bg-white shadow-card hover:bg-panel'}`}>
            усі
          </Link>
          {events.map(([e, n]) => (
            <Link
              key={e}
              href={qs({ event: e })}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 ${uniFor(e) ? 'pl-1' : ''} ${f.event === e ? 'bg-accent text-on-accent' : 'bg-white shadow-card hover:bg-panel'}`}
            >
              {uniFor(e) && <UniLogo uni={uniFor(e)!} size={20} className="rounded-full" />}
              {e} <span className="tabular-nums opacity-70">· {n}</span>
            </Link>
          ))}
        </div>
      )}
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
          {f.event && <input type="hidden" name="event" value={f.event} />}
          {f.view === 'table' && <input type="hidden" name="view" value="table" />}
          <button className="rounded-xl bg-accent px-4 py-2 font-semibold text-on-accent">Показати</button>
          <Link href="/students" className="py-2 text-ink-soft underline">скинути</Link>
        </form>
      </Card>
      <div className="mb-3 flex items-center justify-between gap-3 text-sm">
        <p className="text-ink-soft">
          Знайдено: <b className="text-ink tabular-nums">{rows.length}</b>
        </p>
        <div className="inline-flex rounded-full bg-white p-1 shadow-card">
          <Link href={qs({ view: 'cards' })} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 ${f.view === 'cards' ? 'bg-accent text-on-accent' : 'text-ink-soft hover:text-ink'}`}>
            <LayoutGrid className="h-4 w-4" aria-hidden /> Картки
          </Link>
          <Link href={qs({ view: 'table' })} className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 ${f.view === 'table' ? 'bg-accent text-on-accent' : 'text-ink-soft hover:text-ink'}`}>
            <List className="h-4 w-4" aria-hidden /> Таблиця
          </Link>
        </div>
      </div>
      {f.view === 'cards' ? (
        rows.length === 0 ? (
          <Card className="py-10 text-center text-ink-soft">Студентів не знайдено. Додайте вручну або імпортуйте з Excel.</Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {rows.map((s) => (
              <StudentCard key={s.id} s={s} canEdit={canEdit} canCreate={canCreate} uni={studentUni(s)} eventUni={uniFor(s.event)} />
            ))}
          </div>
        )
      ) : (
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="border-b border-line bg-surface text-left text-xs uppercase tracking-wide text-ink-soft">
            <tr>
              <th className="px-4 py-3 font-medium">Студент</th>
              <th className="px-3 py-3 font-medium">Університет</th>
              <th className="px-3 py-3 font-medium">Спеціальність</th>
              <th className="px-3 py-3 text-center font-medium">Курс</th>
              <th className="px-3 py-3 font-medium">Звідки</th>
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
                  <span className="inline-flex items-center gap-1.5">
                    {studentUni(s) && <UniLogo uni={studentUni(s)!} size={18} />}
                    {s.university === 'other' ? s.university_other ?? 'Інший' : UNIVERSITIES[s.university]}
                  </span>
                  {s.faculty && <span className="block text-xs text-ink-soft">{s.faculty}</span>}
                </td>
                <td className="px-3 py-3">{s.specialty ?? '—'}</td>
                <td className="px-3 py-3 text-center tabular-nums">{s.course ?? s.course_raw ?? '—'}</td>
                <td className="px-3 py-3 text-xs">
                  {s.event ? (
                    <span className="inline-flex items-center gap-1.5">
                      {uniFor(s.event) && <UniLogo uni={uniFor(s.event)!} size={16} className="rounded-full" />}
                      {s.event}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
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
      )}
    </>
  );
}

const DATE = new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Kyiv' });
const initials = (n: string) =>
  n
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] ?? '')
    .join('')
    .toUpperCase();

// Картка студента-кандидата: усі дані з анкети
function StudentCard({ s, canEdit, canCreate, uni, eventUni }: { s: Student; canEdit: boolean; canCreate: boolean; uni: UniBrief | null; eventUni: UniBrief | null }) {
  const course = s.course ? `${s.course} курс${s.course_raw ? ` (${s.course_raw})` : ''}` : s.course_raw;
  return (
    <article className="flex flex-col rounded-3xl bg-white p-5 shadow-card">
      <header className="flex items-start gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-soft text-sm font-bold text-accent-strong">{initials(s.full_name)}</span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate font-semibold" title={s.full_name}>{s.full_name}</h3>
          <p className="flex items-center gap-1.5 truncate text-xs text-ink-soft">
            {uni && <UniLogo uni={uni} size={16} />}
            {universityLabel(s)}
            {s.faculty ? ` · ${s.faculty}` : ''}
          </p>
        </div>
        {canEdit && <StudentDialog student={s} />}
      </header>
      {s.event && (
        <p className={`mt-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-soft py-0.5 pr-2.5 text-xs font-medium text-accent-strong ${eventUni ? 'pl-0.5' : 'pl-2.5'}`}>
          {eventUni ? <UniLogo uni={eventUni} size={18} className="rounded-full" /> : '🎪'} {s.event}
        </p>
      )}
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
        <dt className="text-ink-soft">Курс</dt>
        <dd>{course ?? '—'}{s.specialty ? ` · ${s.specialty}` : ''}</dd>
        <dt className="text-ink-soft">Телефон</dt>
        <dd className="flex flex-wrap items-center gap-2">
          {s.phone ? (
            <a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center gap-1 hover:underline">
              <Phone className="h-3.5 w-3.5 text-ink-soft" aria-hidden /> {s.phone}
            </a>
          ) : (
            '—'
          )}
          {s.messenger && (
            <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-xs">
              <MessageCircle className="h-3 w-3" aria-hidden /> {s.messenger}
            </span>
          )}
        </dd>
        <dt className="text-ink-soft">Email</dt>
        <dd className="truncate">
          {s.email ? (
            <a href={`mailto:${s.email}`} className="inline-flex items-center gap-1 hover:underline">
              <Mail className="h-3.5 w-3.5 text-ink-soft" aria-hidden /> {s.email}
            </a>
          ) : (
            '—'
          )}
        </dd>
        <dt className="text-ink-soft">Анкета</dt>
        <dd>{s.submitted_at ? DATE.format(new Date(s.submitted_at)) : '—'}</dd>
        <dt className="text-ink-soft">Згода</dt>
        <dd>
          {s.consent_given ? (
            <span className="inline-flex items-center gap-1 text-ok">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> надано
            </span>
          ) : (
            <span className="text-ink-soft">не зафіксовано</span>
          )}
        </dd>
        <dt className="text-ink-soft">Цікавить</dt>
        <dd>{INTERESTS[s.interest]}</dd>
      </dl>
      {s.notes && <p className="mt-3 line-clamp-4 whitespace-pre-line rounded-2xl bg-panel px-3 py-2 text-sm" title={s.notes}>{s.notes}</p>}
      {s.remarks && (
        <p className="mt-3 flex gap-1.5 rounded-2xl bg-warn-soft px-3 py-2 text-xs text-warn">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span className="whitespace-pre-line">{s.remarks}</span>
        </p>
      )}
      <footer className="mt-auto flex flex-wrap items-center gap-2 pt-4">
        {canEdit ? <StatusSelect id={s.id} value={s.status} /> : <span className="text-sm">{STUDENT_STATUSES[s.status]}</span>}
        {s.resume_url && (
          <a href={s.resume_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium hover:bg-panel">
            <FileText className="h-3.5 w-3.5" aria-hidden /> Резюме
          </a>
        )}
        <span className="ml-auto">{canCreate && <ToCandidate id={s.id} candidateId={s.candidate_id} />}</span>
      </footer>
    </article>
  );
}
