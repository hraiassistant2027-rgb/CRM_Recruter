import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { Files, Paperclip, Pencil, Send, Upload } from 'lucide-react';
import { BulkResumeUpload } from '@/components/bulk-resume-upload';
import { CandidateForm } from '../../candidates/candidate-form';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { can, canOn } from '@/lib/permissions';
import { uuidSchema } from '@/lib/validation';
import { formatDate } from '@/lib/candidates';
import { CATEGORY_LABELS, PRIORITY_LABELS, VACANCY_COLUMNS, VACANCY_STATUS_LABELS, VACANCY_STATUS_TONE, salaryRange, type VacancyRow } from '@/lib/vacancies';
import { Alert, Badge, Card, PageHeader } from '@/components/ui';
import { CustomFieldValues } from '@/components/custom-field-inputs';
import { loadFields } from '@/lib/custom-fields-load';
import { fieldsForCategory } from '@/lib/custom-fields';
import { PipelineBoard } from '@/components/pipeline-board';
import { VacancyStages } from '@/components/vacancy-stages';
import { VacancySuggestions } from '@/components/vacancy-suggestions';
import { VacancyCriticalIssue } from '@/components/vacancy-critical-issue';
import { AddCandidate } from './add-candidate';
import { loadBoard } from '../load';
import { loadAdData } from '../../ad-costs/load';
import { money, statsMap, vacancyCosts } from '@/lib/ad-costs';
import { kyivToday } from '@/lib/vacancy-report';
import { loadClientReport } from '@/lib/client-report-load';
import { ClientReportComposer } from '@/components/client-report-composer';

export const metadata: Metadata = { title: 'Вакансія' };

const NOTICES: Record<string, string> = {
  created: 'Вакансію створено',
  saved: 'Зміни збережено',
  candidate_added: 'Кандидата створено і додано у вакансію',
  candidate_created: 'Кандидата створено',
};

export default async function VacancyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('vacancies.read');
  const { id } = await params;
  const sp = await searchParams;
  if (!uuidSchema.safeParse(id).success) notFound();

  const supabase = await createClient();
  const { data: v } = await supabase.from('vacancies').select(VACANCY_COLUMNS).eq('id', id).maybeSingle<VacancyRow>();
  if (!v) notFound();

  const [board, { data: site }, { data: department }, { data: users }, customFields] = await Promise.all([
    can(session.permissions, 'applications.read') ? loadBoard(supabase, v.id, v.pipeline_id) : Promise.resolve(null),
    v.site_id ? supabase.from('sites').select('name, address').eq('id', v.site_id).maybeSingle() : Promise.resolve({ data: null }),
    v.department_id ? supabase.from('departments').select('name').eq('id', v.department_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from('profiles').select('id, full_name'),
    loadFields(supabase, 'vacancies').then((f) => fieldsForCategory(f, v.category)),
  ]);
  const { data: gAccount } = await supabase.from('email_accounts').select('status, google_email').eq('user_id', session.userId).maybeSingle();
  const googleReady = gAccount?.status === 'active';
  const userName = new Map(((users ?? []) as { id: string; full_name: string }[]).map((u) => [u.id, u.full_name]));
  const p = session.permissions;
  // Права «свої/усі» остаточно перевіряє база; тут — лише що показувати
  const mine = v.recruiter_id === session.userId || v.hiring_manager_id === session.userId;
  const canEdit = canOn(p, 'vacancies.manage', mine);
  const canMove = canOn(p, 'applications.update', mine);
  const canAdd = canOn(p, 'applications.create', mine) && ['open', 'on_hold', 'draft'].includes(v.status);
  const one = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined));
  const notice = one('notice');
  const noticeCandidate = one('candidate');
  const addError = one('add_error');
  const uploadError = one('upload_error');
  const showNewForm = one('new') === '1' && canAdd && can(p, 'candidates.create');
  const showBulk = one('bulk') === '1' && canAdd && can(p, 'candidates.create');
  const { data: sources } = showNewForm || showBulk
    ? await supabase.from('sources').select('id, name').eq('is_active', true).order('sort_order')
    : { data: [] };
  // «Звіт замовнику»: підсумок воронки + резюме вкладенням з Gmail рекрутера
  const canReport = !!board && can(p, 'email.send') && board.cards.length > 0;
  const showReport = canReport && one('report') === '1';
  const [report, { data: me }] = showReport
    ? await Promise.all([
        loadClientReport(supabase, v),
        supabase.from('profiles').select('full_name, phone').eq('id', session.userId).maybeSingle(),
      ])
    : [null, { data: null }];
  const manager = (v.hiring_manager_id && userName.get(v.hiring_manager_id)) || v.hiring_manager_name;
  // Витрати на пошук цієї вакансії (публікації на сайтах і в газетах)
  const ad = can(p, 'ad_costs.read')
    ? await loadAdData().then((d) => {
        const stats = statsMap(d.invoices, d.publications, kyivToday());
        return vacancyCosts([{ id: v.id, title: v.title, category: v.category, status: v.status, recruiter_id: v.recruiter_id, opened_at: v.opened_at, closed_at: v.closed_at }], d.publications, d.hires, stats)[0] ?? null;
      })
    : undefined;
  // Інші витрати бюджету на цю вакансію (агенція, бонус за рекомендацію тощо) — для ціни найму
  const otherSpend = can(p, 'budget.manage')
    ? await supabase
        .from('budget_expenses')
        .select('amount')
        .eq('vacancy_id', v.id)
        .eq('status', 'paid')
        .then(({ data }) => ((data ?? []) as { amount: number }[]).reduce((a, e) => a + Number(e.amount), 0))
    : 0;
  const hires = ad
    ? ad.hires
    : otherSpend
      ? ((await supabase.from('applications').select('id', { count: 'exact', head: true }).eq('vacancy_id', v.id).not('hired_at', 'is', null).is('deleted_at', null)).count ?? 0)
      : 0;
  const totalSpend = (ad?.cost ?? 0) + otherSpend;
  const costPerHire = hires > 0 ? totalSpend / hires : null;

  return (
    <>
      <PageHeader
        title={v.title}
        description={[(site as { name: string } | null)?.name, (department as { name: string } | null)?.name].filter(Boolean).join(' · ') || undefined}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/vacancies" className="px-2 py-2 text-sm text-ink-soft underline">
              ← До вакансій
            </Link>
            {canReport && (
              <Link
                href={showReport ? `/vacancies/${id}` : `/vacancies/${id}?report=1#client-report`}
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-on-accent hover:bg-accent-strong"
              >
                <Send className="h-4 w-4" aria-hidden /> Звіт замовнику
              </Link>
            )}
            {canEdit && (
              <Link href={`/vacancies/${id}/edit`} className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-5 py-2.5 text-sm hover:bg-surface">
                <Pencil className="h-4 w-4" aria-hidden /> Редагувати
              </Link>
            )}
          </div>
        }
      />
      {(notice && NOTICES[notice]) || addError || uploadError ? (
        <div className="mb-4 space-y-2">
          {notice && NOTICES[notice] && (
            <Alert kind="success">
              {NOTICES[notice]}
              {noticeCandidate && uuidSchema.safeParse(noticeCandidate).success && (
                <>
                  {' '}
                  —{' '}
                  <Link href={`/candidates/${noticeCandidate}`} className="underline">
                    відкрити картку
                  </Link>
                </>
              )}
            </Alert>
          )}
          {addError && <Alert>У вакансію не додано: {addError.slice(0, 300)}</Alert>}
          {uploadError && <Alert>Резюме не збережено: {uploadError.slice(0, 300)}</Alert>}
        </div>
      ) : null}

      <div className="mb-6 grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card>
          <div className="mb-3 flex flex-wrap gap-2">
            <Badge tone={VACANCY_STATUS_TONE[v.status]}>{VACANCY_STATUS_LABELS[v.status]}</Badge>
            <Badge>{CATEGORY_LABELS[v.category] ?? v.category}</Badge>
            <Badge tone={v.priority === 'high' ? 'warn' : 'neutral'}>Пріоритет: {PRIORITY_LABELS[v.priority] ?? v.priority}</Badge>
          </div>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm md:gap-x-6">
            <div><dt className="text-ink-soft">Рекрутер</dt><dd>{(v.recruiter_id && userName.get(v.recruiter_id)) || '—'}</dd></div>
            <div><dt className="text-ink-soft">Керівник-замовник</dt><dd>{manager || '—'}</dd></div>
            {v.client_emails && <div><dt className="text-ink-soft">Email замовника</dt><dd className="break-all">{v.client_emails}</dd></div>}
            <div><dt className="text-ink-soft">Кількість місць</dt><dd>{v.headcount}</dd></div>
            <div><dt className="text-ink-soft">Зарплата</dt><dd>{salaryRange(v.salary_min, v.salary_max, v.salary_currency)}</dd></div>
            <div><dt className="text-ink-soft">Відкрита</dt><dd>{formatDate(v.opened_at)}</dd></div>
            <div><dt className="text-ink-soft">Закрита</dt><dd>{formatDate(v.closed_at)}</dd></div>
            {(site as { address: string | null } | null)?.address && (
              <div className="sm:col-span-2"><dt className="text-ink-soft">Адреса об'єкта</dt><dd>{(site as { address: string }).address}</dd></div>
            )}
          </dl>
          {(['open', 'on_hold', 'draft'].includes(v.status) || v.critical_issue) && (
            <VacancyCriticalIssue vacancyId={v.id} initial={v.critical_issue} since={v.critical_issue_at} canEdit={canEdit} />
          )}
          {v.requirements && <p className="mt-4 whitespace-pre-wrap rounded-lg bg-surface p-3 text-sm">{v.requirements}</p>}
          {customFields.length > 0 && (
            <div className="mt-4 border-t border-line pt-4">
              <CustomFieldValues fields={customFields} values={v.custom} />
            </div>
          )}
          {ad !== undefined && (
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-4 text-sm">
              <span className="font-semibold">Витрати на пошук:</span>
              {ad || otherSpend ? (
                <>
                  {ad && <span>{ad.publications} публ. · <b className="tabular-nums">{money(ad.cost)}</b></span>}
                  {otherSpend > 0 && (
                    <Link href={`/budget/expenses?vacancy=${v.id}&from=2000-01-01&to=2100-12-31`} className="hover:underline">
                      інші витрати: <b className="tabular-nums">{money(otherSpend)}</b>
                    </Link>
                  )}
                  <span className="text-ink-soft">
                    ціна найму: <b className="tabular-nums text-ink">{costPerHire == null ? 'ще немає найму' : money(costPerHire)}</b>
                  </span>
                </>
              ) : (
                <span className="text-ink-soft">публікацій ще не записано</span>
              )}
              <Link href="/ad-costs?tab=publications" className="text-accent-strong underline">
                {canEdit ? 'записати публікацію' : 'докладніше'}
              </Link>
            </div>
          )}
        </Card>
        {canAdd && (
          <Card>
            <h2 className="mb-3 text-lg font-bold tracking-tight">Додати кандидата з бази</h2>
            <AddCandidate vacancyId={v.id} canCreateCandidate={can(p, 'candidates.create')} />
            {can(p, 'candidates.create') && (
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                <Link
                  href={`/vacancies/${id}?new=1#new-candidate`}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-dashed border-accent-strong bg-accent-soft/40 px-3 py-3 text-sm font-medium hover:bg-accent-soft"
                >
                  <Upload className="h-4 w-4" aria-hidden /> Одне резюме
                </Link>
                <Link
                  href={`/vacancies/${id}?bulk=1#bulk-upload`}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-dashed border-accent-strong bg-accent-soft/40 px-3 py-3 text-sm font-medium hover:bg-accent-soft"
                >
                  <Files className="h-4 w-4" aria-hidden /> Кілька резюме
                </Link>
              </div>
            )}
          </Card>
        )}
      </div>

      {showReport && report && (
        <Card className="mb-6">
          <div id="client-report" className="scroll-mt-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight">Звіт замовнику</h2>
                <p className="text-sm text-ink-soft">CRM складає лист з воронки: скільки прозвонено, відмови з причинами і хто запрошений на зустріч. Резюме відібраних кандидатів ідуть вкладенням.</p>
              </div>
              <Link href={`/vacancies/${id}`} className="text-sm text-ink-soft underline">
                Закрити
              </Link>
            </div>
            {googleReady ? (
              <ClientReportComposer
                vacancyId={v.id}
                vacancyTitle={v.title}
                dateLabel={kyivToday().split('-').reverse().join('.')}
                fromEmail={gAccount?.google_email ?? ''}
                stats={report.stats}
                candidates={report.candidates}
                defaultTo={report.defaultTo}
                savedTo={v.client_emails ?? ''}
                recruiterName={(me as { full_name: string | null } | null)?.full_name ?? ''}
                recruiterPhone={(me as { phone: string | null } | null)?.phone ?? ''}
              />
            ) : (
              <Alert kind="info">
                Щоб надсилати звіти зі своєї пошти, підключіть Gmail у{' '}
                <Link href="/profile" className="underline">
                  профілі
                </Link>
                .
              </Alert>
            )}
            {report.sent.length > 0 && (
              <div className="mt-6 border-t border-line pt-4">
                <h3 className="mb-2 font-semibold">Надіслані звіти</h3>
                <ul className="space-y-2 text-sm">
                  {report.sent.map((m) => (
                    <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="text-ink-soft">{formatDate(m.sent_at ?? m.created_at, true)}</span>
                      <span className="break-all">{m.to_emails.join(', ')}</span>
                      {m.attachments.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-ink-soft">
                          <Paperclip className="h-3.5 w-3.5" aria-hidden /> {m.attachments.length}
                        </span>
                      )}
                      {m.status === 'failed' && <Badge tone="danger">не надіслано</Badge>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Card>
      )}

      {showBulk && (
        <Card className="mb-6">
          <div id="bulk-upload" className="scroll-mt-4">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight">Кілька резюме у вакансію «{v.title}»</h2>
                <p className="text-sm text-ink-soft">Кандидати з'являться у воронці на етапі «Новий кандидат».</p>
              </div>
              <Link href={`/vacancies/${id}`} className="text-sm text-ink-soft underline">
                Закрити
              </Link>
            </div>
            <BulkResumeUpload vacancyId={v.id} sources={(sources ?? []) as { id: string; name: string }[]} />
          </div>
        </Card>
      )}

      {showNewForm && (
        <Card className="mb-6">
          <div id="new-candidate" className="scroll-mt-4">
            <h2 className="text-lg font-bold tracking-tight">Новий кандидат у вакансію «{v.title}»</h2>
            <p className="mb-4 text-sm text-ink-soft">Оберіть файл резюме — дані заповняться автоматично. Після збереження кандидат з'явиться на етапі «Новий кандидат».</p>
            <CandidateForm sources={(sources ?? []) as { id: string; name: string }[]} vacancyId={v.id} defaultCategory={v.category} cancelHref={`/vacancies/${id}`} />
          </div>
        </Card>
      )}

      {board && (
        <>
          <h2 className="mb-3 text-lg font-bold tracking-tight">Воронка</h2>
          {canEdit && <VacancyStages vacancyId={v.id} stages={board.allStages.filter((st) => !['rejected', 'withdrawn'].includes(st.kind))} hidden={board.hidden} />}
          <PipelineBoard stages={board.stages} cards={board.cards} reasons={board.reasons} canMove={canMove} googleReady={googleReady} sites={board.sites} defaultSiteId={v.site_id} />
          {['open', 'on_hold', 'draft'].includes(v.status) && <VacancySuggestions vacancyId={v.id} canAdd={canEdit} />}
        </>
      )}
    </>
  );
}
