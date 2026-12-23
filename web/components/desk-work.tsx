import Link from '@/components/link';
import { CalendarCheck, TriangleAlert } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { can, type Permissions } from '@/lib/permissions';
import { Badge, Card } from '@/components/ui';
import { loadAgenda } from '@/lib/interviews-load';
import { KIND_LABELS } from '@/lib/interviews';
import { addDays, dateToKyiv, formatInterviewDate, formatTime, kyivToDate, todayKyiv } from '@/lib/time';
import type { HandoffRow } from '@/components/hr-handoff';
import { formatDate } from '@/lib/candidates';
import type { ItRow } from '@/components/it-prep';
import { OnboardingPanels } from '@/components/onboarding-panels';

// Робочий стіл рекрутера: мої кандидати на оформлення, підготовка робочого місця IT і мої співбесіди сьогодні і завтра
export async function DeskWork({ userId, permissions: p }: { userId: string; permissions: Permissions }) {
  const today = todayKyiv();
  const agenda = can(p, 'applications.read')
    ? await loadAgenda(await createClient(), kyivToDate(today, '00:00')!.toISOString(), kyivToDate(addDays(today, 2), '00:00')!.toISOString(), userId)
    : [];

  // Передача кадровикам: кандидати на етапі «Офер»
  let handoffRows: HandoffRow[] = [];
  let hrContacts: { id: string; name: string; email: string }[] = [];
  let gmailReady = false;
  let itRows: ItRow[] = [];
  let itEmails: string[] = [];
  if (can(p, 'applications.read')) {
    const sb = await createClient();
    const { data: offerStages } = await sb.from('pipeline_stages').select('id').eq('contact_kind', 'offer');
    const stageIds = ((offerStages ?? []) as { id: string }[]).map((s) => s.id);
    const { data: apps } = stageIds.length
      ? await sb
          .from('applications')
          .select('id, candidate_id, vacancy_id, recruiter_id, hr_docs_status, hr_approval_status, hr_polygraph_status, hr_staff_unit_status, candidates(full_name, phone), vacancies(title, recruiter_id, hiring_manager_id, legal_entity_id)')
          .in('stage_id', stageIds)
          .order('stage_changed_at', { ascending: false })
          .limit(100)
      : { data: [] };
    const one = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);
    type V = { title: string; recruiter_id: string | null; hiring_manager_id: string | null; legal_entity_id: string | null };
    type A = {
      id: string;
      recruiter_id: string | null;
      candidate_id: string;
      hr_docs_status: 'pending' | 'passed';
      hr_approval_status: 'pending' | 'signed';
      hr_polygraph_status: 'pending' | 'passed' | 'not_needed';
      hr_staff_unit_status: 'active' | 'inactive';
      candidates: { full_name: string; phone: string | null } | { full_name: string; phone: string | null }[] | null;
      vacancies: V | V[] | null;
    };
    // Робочий стіл: лише мої кандидати — я рекрутер відгуку або відповідальний за вакансію
    const list = ((apps ?? []) as unknown as A[]).filter((a) => a.recruiter_id === userId || one(a.vacancies)?.recruiter_id === userId);
    const ids = list.map((a) => a.id);
    const [{ data: offers }, { data: handoffs }, { data: contacts }, { data: account }] = await Promise.all([
      ids.length ? sb.from('interviews').select('application_id, kind, starts_at, status').in('application_id', ids).in('kind', ['offer', 'polygraph']).neq('status', 'cancelled').order('starts_at') : Promise.resolve({ data: [] }),
      ids.length ? sb.from('hr_handoffs').select('application_id, hr_email, sent_at').in('application_id', ids).order('sent_at') : Promise.resolve({ data: [] }),
      sb.from('hr_contacts').select('id, name, email').eq('is_active', true).order('name'),
      sb.from('email_accounts').select('status').eq('user_id', userId).maybeSingle(),
    ]);
    type Ev = { application_id: string; kind: string; starts_at: string; status: string };
    const evs = (offers ?? []) as Ev[];
    const offerAt = new Map(evs.filter((o) => o.kind === 'offer').map((o) => [o.application_id, o.starts_at]));
    const polyOf = new Map(evs.filter((o) => o.kind === 'polygraph').map((o) => [o.application_id, o]));
    const handed = new Map(((handoffs ?? []) as { application_id: string; hr_email: string; sent_at: string }[]).map((h) => [h.application_id, h]));
    const offerTs = (a: A) => {
      const t = offerAt.get(a.id);
      return t ? Date.parse(t) : Number.MAX_SAFE_INTEGER;
    };
    list.sort((x, y) => offerTs(x) - offerTs(y));
    handoffRows = list.map((a) => {
      const at = offerAt.get(a.id);
      const h = handed.get(a.id);
      return {
        applicationId: a.id,
        candidateId: a.candidate_id,
        candidateName: one(a.candidates)?.full_name ?? 'Кандидат',
        phone: one(a.candidates)?.phone ?? null,
        vacancyTitle: one(a.vacancies)?.title ?? '',
        offerAt: at ? `${formatInterviewDate(at)}, ${formatTime(at)}` : null,
        lastHandoff: h ? `${formatDate(h.sent_at, true)} → ${h.hr_email}` : null,
        docs: a.hr_docs_status,
        approval: a.hr_approval_status,
        polygraph: a.hr_polygraph_status,
        staffUnit: a.hr_staff_unit_status,
        polygraphNote: (() => {
          const pg = polyOf.get(a.id);
          if (!pg || a.hr_polygraph_status !== 'pending') return null;
          if (pg.status === 'done') return 'у календарі: відбувся';
          if (pg.status === 'no_show') return 'у календарі: не з’явився';
          return `заплановано на ${formatInterviewDate(pg.starts_at)}, ${formatTime(pg.starts_at)}`;
        })(),
        canEdit: (() => {
          const v = one(a.vacancies);
          const scope = p['applications.update'];
          return scope === 'all' || (scope === 'own' && !!v && (v.recruiter_id === userId || v.hiring_manager_id === userId));
        })(),
      };
    });
    hrContacts = (contacts ?? []) as { id: string; name: string; email: string }[];

    // Підготовка робочого місця IT — для тих самих кандидатів
    const managerIds = [...new Set(list.map((a) => one(a.vacancies)?.hiring_manager_id).filter((x): x is string => !!x))];
    const [{ data: reqs }, { data: its }, { data: entities }, { data: managers }] = await Promise.all([
      ids.length ? sb.from('it_requests').select('application_id, name_latin, pc_type, company, room, accesses, manager, sent_at, sent_to').in('application_id', ids) : Promise.resolve({ data: [] }),
      sb.from('it_contacts').select('email').eq('is_active', true),
      sb.from('legal_entities').select('id, name'),
      managerIds.length ? sb.from('profiles').select('id, full_name').in('id', managerIds) : Promise.resolve({ data: [] }),
    ]);
    type Req = { application_id: string; name_latin: string | null; pc_type: string | null; company: string | null; room: string | null; accesses: string | null; manager: string | null; sent_at: string | null; sent_to: string | null };
    const reqBy = new Map(((reqs ?? []) as Req[]).map((r) => [r.application_id, r]));
    const entityName = new Map(((entities ?? []) as { id: string; name: string }[]).map((e) => [e.id, e.name]));
    const managerName = new Map(((managers ?? []) as { id: string; full_name: string }[]).map((m) => [m.id, m.full_name]));
    itEmails = [...new Set(((its ?? []) as { email: string }[]).map((x) => x.email))];
    itRows = handoffRows.map((h, i) => {
      const a = list[i];
      const v = one(a.vacancies);
      const r = reqBy.get(h.applicationId);
      return {
        applicationId: h.applicationId,
        candidateId: h.candidateId,
        candidateName: h.candidateName,
        vacancyTitle: h.vacancyTitle,
        phone: h.phone,
        offerAt: h.offerAt,
        fields: {
          name_latin: r?.name_latin ?? '',
          pc_type: r?.pc_type ?? '',
          company: r?.company ?? (v?.legal_entity_id ? entityName.get(v.legal_entity_id) ?? '' : ''),
          room: r?.room ?? '',
          accesses: r?.accesses ?? '',
          manager: r?.manager ?? (v?.hiring_manager_id ? managerName.get(v.hiring_manager_id) ?? '' : ''),
        },
        sent: r?.sent_at ? `${formatDate(r.sent_at)}, ${formatTime(r.sent_at)} → ${r.sent_to ?? ''}` : null,
        canEdit: h.canEdit,
      };
    });
    gmailReady = (account as { status: string } | null)?.status === 'active';
  }

  // Мої кандидати, що «зависли» на етапі довше за норму днів (Налаштування → Етапи воронки)
  let stuck: { id: string; candidateId: string; name: string; vacancy: string; stage: string; over: number }[] = [];
  if (can(p, 'applications.read')) {
    const sb = await createClient();
    const { data: myVac } = await sb.from('vacancies').select('id').eq('recruiter_id', userId).is('deleted_at', null).in('status', ['open', 'on_hold']);
    const vacIds = ((myVac ?? []) as { id: string }[]).map((v) => v.id);
    const { data: rows } = await sb
      .from('applications')
      .select('id, candidate_id, stage_changed_at, candidates(full_name), vacancies(title), pipeline_stages(name, kind, sla_days)')
      .is('closed_at', null)
      .is('deleted_at', null)
      .or(vacIds.length ? `recruiter_id.eq.${userId},vacancy_id.in.(${vacIds.join(',')})` : `recruiter_id.eq.${userId}`)
      .order('stage_changed_at')
      .limit(500);
    const first = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? v[0] ?? null : v);
    type R = {
      id: string;
      candidate_id: string;
      stage_changed_at: string;
      candidates: { full_name: string } | { full_name: string }[] | null;
      vacancies: { title: string } | { title: string }[] | null;
      pipeline_stages: { name: string; kind: string; sla_days: number | null } | { name: string; kind: string; sla_days: number | null }[] | null;
    };
    const now = Date.now();
    stuck = ((rows ?? []) as unknown as R[])
      .map((r) => {
        const st = first(r.pipeline_stages);
        const days = Math.floor((now - Date.parse(r.stage_changed_at)) / 86400000);
        return {
          id: r.id,
          candidateId: r.candidate_id,
          name: first(r.candidates)?.full_name ?? 'Кандидат',
          vacancy: first(r.vacancies)?.title ?? '',
          stage: st?.name ?? '',
          over: st && st.sla_days && ['open', 'offer'].includes(st.kind) ? days - st.sla_days : -1,
        };
      })
      .filter((r) => r.over > 0)
      .sort((x, y) => y.over - x.over);
  }


  return (
    <div className="space-y-5">
      {can(p, 'applications.read') && (
        <OnboardingPanels hrRows={handoffRows} itRows={itRows} contacts={hrContacts} itEmails={itEmails} canSend={can(p, 'email.send')} gmailReady={gmailReady} />
      )}
      {can(p, 'applications.read') && (
        <Card>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <span className={`grid h-8 w-8 place-items-center rounded-full ${stuck.length ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-strong'}`} aria-hidden>
                <TriangleAlert className="h-4 w-4" />
              </span>
              Мої кандидати «зависли» на етапі
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${stuck.length ? 'bg-danger-soft text-danger' : 'bg-ok-soft text-ok'}`}>{stuck.length}</span>
            </h2>
            <Link href="/pipeline" className="text-sm underline">
              Воронка →
            </Link>
          </div>
          {stuck.length === 0 ? (
            <p className="text-sm text-ink-soft">Ніхто не перевищує норму днів на етапі.</p>
          ) : (
            <ul className="max-h-72 divide-y divide-line overflow-y-auto">
              {stuck.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate">
                    <Link href={`/candidates/${s.candidateId}`} className="font-medium hover:underline">
                      {s.name}
                    </Link>
                    <span className="text-xs text-ink-soft">
                      {' '}
                      · {s.stage} · {s.vacancy}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums text-danger" title="Понад норму днів на етапі">
                    +{s.over} дн.
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
      {can(p, 'applications.read') && (
        <Card>
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-accent-soft text-accent-strong" aria-hidden>
                <CalendarCheck className="h-4 w-4" />
              </span>
              Мої співбесіди сьогодні і завтра
            </h2>
            <Link href="/calendar" className="text-sm underline">
              Календар →
            </Link>
          </div>
          {agenda.length === 0 ? (
            <p className="text-sm text-ink-soft">Співбесід немає.</p>
          ) : (
            <ul className="divide-y divide-line">
              {agenda.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-3 py-2 text-sm">
                  <Badge tone={dateToKyiv(i.starts_at).date === today ? 'warn' : 'neutral'}>
                    {dateToKyiv(i.starts_at).date === today ? 'сьогодні' : 'завтра'} {formatTime(i.starts_at)}
                  </Badge>
                  {i.candidate_id ? (
                    <Link href={`/candidates/${i.candidate_id}`} className="font-medium hover:underline">
                      {i.candidate_name}
                    </Link>
                  ) : (
                    <span className="font-medium">{i.candidate_name}</span>
                  )}
                  <span className="text-xs text-ink-soft">
                    {KIND_LABELS[i.kind] ?? i.kind} · {i.vacancy_title}
                  </span>
                  {i.meet_link && (
                    <a href={i.meet_link} target="_blank" rel="noopener noreferrer" className="text-xs underline">
                      Google Meet
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
