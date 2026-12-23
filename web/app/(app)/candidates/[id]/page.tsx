import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { Download, ExternalLink, Eye, MessageCircle, Pencil, Phone, X } from 'lucide-react';
import { inlineResume } from '@/lib/resume-view';
import { TransferCandidate } from '@/components/transfer-candidate';
import { AvatarUpload } from '@/components/avatar-upload';
import { ensureCandidatePhoto } from '@/lib/candidate-photo';
import { AddToPoolButton, TagsEditor } from '@/components/talent-tools';
import { resumeDisplayName } from '@/lib/resume-parse';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { can, canOn } from '@/lib/permissions';
import { uuidSchema } from '@/lib/validation';
import { Alert, Badge, Card, PageHeader } from '@/components/ui';
import { CustomFieldValues } from '@/components/custom-field-inputs';
import { RefillFromResume } from './refill-button';
import { loadFields } from '@/lib/custom-fields-load';
import { fieldsForCategory } from '@/lib/custom-fields';
import {
  CANDIDATE_COLUMNS,
  LEGAL_BASIS_LABELS,
  PARSE_STATUS_LABELS,
  formatBytes,
  formatDate,
  formatExperience,
  formatSalary,
  type CandidateRow,
} from '@/lib/candidates';
import {
  ConsentForm,
  DeleteDocumentButton,
  DeleteRestoreButton,
  MarkReviewedButton,
  NoteForm,
  UploadResumeForm,
  WithdrawConsentButton,
} from './card-actions';
import { AddToVacancyForm } from './add-to-vacancy';
import { ApplicationStage } from '@/components/application-stage';
import { CandidateDismissal, type DismissalData } from '@/components/candidate-dismissal';
import type { Reason } from '@/components/pipeline-board';
import type { Site } from '@/components/location-picker';
import { CATEGORY_LABELS, type Stage } from '@/lib/vacancies';
import { EmailComposer } from '@/components/email-composer';
import { InterviewActions, ScheduleInterview } from '@/components/interviews';
import { INTERVIEW_COLUMNS, KIND_LABELS, RESPONSE_LABELS, STATUS_LABELS, type InterviewRow } from '@/lib/interviews';
import { dateToKyiv, formatInterviewDate, formatTime } from '@/lib/time';
import { SyncEmailsButton } from '@/components/email-thread';
import { Mail, MailOpen } from 'lucide-react';
import { fixPlaceholderName, isFontName, repairRtfResume } from '@/lib/rtf-repair';
import { candidateTitle } from '@/lib/candidate-name';

export const metadata: Metadata = { title: 'Картка кандидата' };

type Doc = { id: string; storage_bucket: string; storage_path: string; preview_path: string | null; source_ref: string | null; original_name: string; size_bytes: number | null; parse_status: string; created_at: string; uploaded_by: string | null };
type Consent = { id: string; legal_basis: string; source: string; given_at: string; expires_at: string | null; withdrawn_at: string | null };
type Note = { id: string; body: string; created_at: string; author_id: string };
type Experience = { id: string; company: string | null; position: string | null; start_date: string | null; end_date: string | null; description: string | null };
type Education = { id: string; institution: string | null; degree: string | null; speciality: string | null; year_end: number | null };

const NOTICES: Record<string, string> = {
  created: 'Кандидата створено',
  saved: 'Зміни збережено',
  consent_failed: 'Підставу обробки даних не збережено — додайте її нижче вручну',
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[150px_1fr] gap-3 py-1.5 text-sm">
      <dt className="text-ink-soft">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

export default async function CandidatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requirePermission('candidates.read');
  const { id } = await params;
  const sp = await searchParams;
  if (!uuidSchema.safeParse(id).success) notFound();

  const supabase = await createClient();
  let { data: c } = await supabase.from('candidates').select(CANDIDATE_COLUMNS).eq('id', id).maybeSingle<CandidateRow>();
  if (!c) notFound();
  // Старе RTF-резюме дало ПІБ «Times New Roman» — читаємо файл заново і виправляємо картку
  if (isFontName(c.full_name)) {
    const { data: rtfDocs } = await supabase
      .from('documents')
      .select('id, storage_bucket, storage_path, original_name, extracted_text')
      .eq('candidate_id', id)
      .is('deleted_at', null)
      .ilike('original_name', '%.rtf')
      .order('created_at', { ascending: false });
    for (const d of (rtfDocs ?? []) as { id: string; storage_bucket: string; storage_path: string; original_name: string; extracted_text: string | null }[]) {
      await repairRtfResume(d).catch(() => null);
    }
    const { data: fresh } = await supabase.from('candidates').select(CANDIDATE_COLUMNS).eq('id', id).maybeSingle<CandidateRow>();
    if (fresh) c = fresh;
  }
  // «Без імені (файл)» — ПІБ з резюме чи назви файлу
  const fixedName = await fixPlaceholderName(id, c.full_name).catch(() => null);
  if (fixedName) c = { ...c, full_name: fixedName };

  const [docs, consents, notes, experience, education, profiles, source, customFields] = await Promise.all([
    supabase.from('documents').select('id, storage_bucket, storage_path, preview_path, source_ref, original_name, size_bytes, parse_status, created_at, uploaded_by').eq('candidate_id', id).is('deleted_at', null).order('created_at', { ascending: false }),
    supabase.from('consents').select('id, legal_basis, source, given_at, expires_at, withdrawn_at').eq('candidate_id', id).order('given_at', { ascending: false }),
    supabase.from('notes').select('id, body, created_at, author_id').eq('candidate_id', id).order('created_at', { ascending: false }).limit(100),
    supabase.from('candidate_experience').select('id, company, position, start_date, end_date, description').eq('candidate_id', id).order('sort_order'),
    supabase.from('candidate_education').select('id, institution, degree, speciality, year_end').eq('candidate_id', id).order('sort_order'),
    supabase.from('profiles').select('id, full_name'),
    c.source_id ? supabase.from('sources').select('name').eq('id', c.source_id).maybeSingle() : Promise.resolve({ data: null }),
    loadFields(supabase, 'candidates').then((f) => fieldsForCategory(f, c.category)),
  ]);
  const names = new Map(((profiles.data ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]));

  // Відгуки на вакансії та історія етапів
  type App = { id: string; vacancy_id: string; stage_id: string; stage_changed_at: string; rejection_reason_id: string | null; rejection_comment: string | null; created_at: string; hired_at: string | null } & DismissalData;
  type Hist = { id: number; application_id: string; to_stage_id: string; changed_by: string | null; changed_at: string; comment: string | null };
  const canApps = can(session.permissions, 'applications.read');
  const [appsRes, stagesRes, reasonsRes, vacanciesRes] = canApps
    ? await Promise.all([
        supabase.from('applications').select('id, vacancy_id, stage_id, stage_changed_at, rejection_reason_id, rejection_comment, created_at, hired_at, dismissed_on, dismissal_reasons, dismissal_other, dismissal_note').eq('candidate_id', id).order('created_at', { ascending: false }),
        supabase.from('pipeline_stages').select('id, code, name, color, sort_order, kind, sla_days, contact_kind, pipeline_id, is_active').order('sort_order'),
        supabase.from('rejection_reasons').select('id, name, side, is_active').order('sort_order'),
        supabase.from('vacancies').select('id, title, status, recruiter_id, hiring_manager_id, pipeline_id, site_id').order('opened_at', { ascending: false }).limit(500),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }, { data: [] }];
  const apps = (appsRes.data ?? []) as App[];
  type StageRow = Stage & { pipeline_id: string; is_active: boolean };
  const allStages = (stagesRes.data ?? []) as StageRow[];
  const stageById = new Map(allStages.map((s) => [s.id, s]));
  const allReasons = ((reasonsRes.data ?? []) as (Reason & { is_active: boolean })[]).filter((r) => r.is_active);
  const { data: sitesData } = canApps ? await supabase.from('sites').select('id, name, address').eq('is_active', true).order('name') : { data: [] };
  const sites = (sitesData ?? []) as Site[];
  const reasonById = new Map(allReasons.map((r) => [r.id, r.name]));
  const allVacancies = (vacanciesRes.data ?? []) as { id: string; title: string; status: string; recruiter_id: string | null; hiring_manager_id: string | null; pipeline_id: string; site_id: string | null }[];
  const vacancyTitle = new Map(allVacancies.map((v) => [v.id, v.title]));
  const openVacancies = allVacancies.filter(
    (v) =>
      ['open', 'on_hold', 'draft'].includes(v.status) &&
      !apps.some((a) => a.vacancy_id === v.id) &&
      canOn(session.permissions, 'applications.create', v.recruiter_id === session.userId || v.hiring_manager_id === session.userId),
  );
  const { data: histData } = apps.length
    ? await supabase.from('application_stage_history').select('id, application_id, to_stage_id, changed_by, changed_at, comment').in('application_id', apps.map((a) => a.id)).order('changed_at', { ascending: false })
    : { data: [] };
  const history = (histData ?? []) as Hist[];

  // Листування (етап 5)
  type Msg = { id: string; direction: 'in' | 'out'; subject: string | null; body_text: string | null; snippet: string | null; status: string; error: string | null; from_email: string | null; sent_at: string | null; received_at: string | null; created_at: string; sent_by: string | null };
  const canMail = can(session.permissions, 'email.read');
  const canSend = can(session.permissions, 'email.send') && !c.deleted_at;
  const [mailRes, tplRes, accountRes] = canMail
    ? await Promise.all([
        supabase.from('email_messages').select('id, direction, subject, body_text, snippet, status, error, from_email, sent_at, received_at, created_at, sent_by').eq('candidate_id', id).order('created_at', { ascending: false }).limit(50),
        supabase.from('email_templates').select('id, name').eq('is_active', true).order('name'),
        supabase.from('email_accounts').select('google_email, status').eq('user_id', session.userId).maybeSingle(),
      ])
    : [{ data: [] }, { data: [] }, { data: null }];
  const mails = ((mailRes.data ?? []) as Msg[]).sort(
    (a, b) => new Date(b.sent_at ?? b.received_at ?? b.created_at).getTime() - new Date(a.sent_at ?? a.received_at ?? a.created_at).getTime(),
  );
  const account = accountRes.data as { google_email: string; status: string } | null;
  const mailReady = account?.status === 'active';

  // Співбесіди (етап 6)
  type Participant = { id: string; interview_id: string; display_name: string | null; email: string | null; response_status: string };
  const [ivRes, usersRes] = apps.length
    ? await Promise.all([
        supabase.from('interviews').select(INTERVIEW_COLUMNS).in('application_id', apps.map((a) => a.id)).order('starts_at', { ascending: false }),
        supabase.from('profiles').select('id, full_name').eq('is_active', true).order('full_name'),
      ])
    : [{ data: [] }, { data: [] }];
  const interviews = (ivRes.data ?? []) as InterviewRow[];
  const { data: partData } = interviews.length
    ? await supabase.from('interview_participants').select('id, interview_id, display_name, email, response_status').in('interview_id', interviews.map((i) => i.id))
    : { data: [] };
  const participants = (partData ?? []) as Participant[];
  const vacancyOf = new Map(allVacancies.map((v) => [v.id, v]));
  const schedulable = apps.filter((a) => {
    const v = vacancyOf.get(a.vacancy_id);
    const kind = stageById.get(a.stage_id)?.kind;
    return (
      v && kind !== 'rejected' && kind !== 'withdrawn' && kind !== 'hired' &&
      canOn(session.permissions, 'interviews.manage', v.recruiter_id === session.userId || v.hiring_manager_id === session.userId)
    );
  });
  const inviteTemplate = ((tplRes.data ?? []) as { id: string; name: string }[]).find((t) => /запрошення на співбесіду/i.test(t.name));
  const appVacancy = new Map(apps.map((a) => [a.id, vacancyTitle.get(a.vacancy_id) ?? 'Вакансія']));

  const p = session.permissions;
  const deleted = Boolean(c.deleted_at);
  const canUpdate = can(p, 'candidates.update') && !deleted;
  const canUpload = can(p, 'candidates.create') && canUpdate;
  const canDelete = can(p, 'candidates.delete');
  const canRestore = can(p, 'candidates.restore');

  // Колеги для передачі кандидата і їхні відкриті вакансії
  // Фото з резюме (шукаємо один раз; далі — із збереженого)
  const photo = deleted ? { path: null, version: null } : await ensureCandidatePhoto(id).catch(() => ({ path: null, version: null }));
  const { data: poolRow } = await supabase.from('talent_pool').select('id').eq('candidate_id', id).is('removed_at', null).maybeSingle();
  const [{ data: colleaguesRaw }, { data: openVacs }] = canUpdate
    ? await Promise.all([
        supabase.from('profiles').select('id, full_name').eq('is_active', true).neq('id', session.userId).order('full_name'),
        supabase.from('vacancies').select('id, title, recruiter_id').in('status', ['open', 'on_hold']).is('deleted_at', null).order('title'),
      ])
    : [{ data: [] }, { data: [] }];

  const notice = (Array.isArray(sp.notice) ? sp.notice[0] : sp.notice)?.split(',') ?? [];
  const uploadError = Array.isArray(sp.upload_error) ? sp.upload_error[0] : sp.upload_error;
  const activeConsent = ((consents.data ?? []) as Consent[]).some(
    (x) => !x.withdrawn_at && (!x.expires_at || new Date(x.expires_at) > new Date()),
  );

  const docList = (docs.data ?? []) as Doc[];
  const docName = (d: Doc) => {
    // Номер (2), (3) — лише для кількох файлів, завантажених того самого дня
    const sameDay = docList.filter((x) => x.created_at.slice(0, 10) === d.created_at.slice(0, 10)).reverse();
    return resumeDisplayName(c.full_name, d.original_name, sameDay.indexOf(d) + 1, d.created_at);
  };
  const viewId = Array.isArray(sp.view) ? sp.view[0] : sp.view;
  const viewing = docList.find((d) => d.id === viewId) ?? null;
  // Резюме показується прямо на сторінці (документ або текст) — без вбудованих вікон, які браузер може не відобразити
  const { data: viewText } = viewing ? await supabase.from('documents').select('extracted_text').eq('id', viewing.id).maybeSingle() : { data: null };
  const view = viewing ? await inlineResume(session.userId, { ...viewing, extracted_text: (viewText as { extracted_text: string | null } | null)?.extracted_text ?? null }) : null;
  if (viewing) await supabase.rpc('log_event', { p_action: 'view_file', p_entity: 'documents', p_entity_id: viewing.id, p_details: null });

  const preview = viewing && (
    <aside className="xl:sticky xl:top-4 xl:self-start">
      <div className="overflow-hidden rounded-3xl bg-white shadow-card">
        <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-2">
          <span className="truncate text-sm font-medium" title={docName(viewing)}>
            {docName(viewing)}
          </span>
          <span className="flex shrink-0 items-center gap-1">
            <a href={`/api/documents/${viewing.id}`} target="_blank" rel="noopener" className="rounded-lg p-2 hover:bg-surface" title="Відкрити в новій вкладці">
              <ExternalLink className="h-4 w-4" aria-label="Відкрити в новій вкладці" />
            </a>
            <a href={`/api/documents/${viewing.id}?download=1`} className="rounded-lg p-2 hover:bg-surface" title="Завантажити">
              <Download className="h-4 w-4" aria-label="Завантажити" />
            </a>
            <Link href={`/candidates/${id}`} scroll={false} className="rounded-lg p-2 hover:bg-surface" title="Закрити перегляд">
              <X className="h-4 w-4" aria-label="Закрити перегляд" />
            </Link>
          </span>
        </div>
        {view?.kind === 'img' ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={view.src} alt={docName(viewing)} className="max-h-[80vh] w-full object-contain" />
        ) : view?.kind === 'html' ? (
          <div
            className="max-h-[80vh] overflow-y-auto px-6 py-5 text-sm leading-relaxed text-ink [&_h1]:mb-2 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:mb-2 [&_h2]:mt-4 [&_h2]:font-bold [&_h3]:mt-3 [&_h3]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:mb-2 [&_table]:my-2 [&_td]:border [&_td]:border-line [&_td]:px-2 [&_td]:py-1 [&_td]:align-top"
            // HTML очищено на сервері: лише базові теги без атрибутів, текст екрановано
            dangerouslySetInnerHTML={{ __html: view.html }}
          />
        ) : (
          <div className="p-6 text-sm text-ink-soft">
            Не вдалося прочитати вміст цього файлу. Відкрийте його кнопкою «Відкрити в новій вкладці» або завантажте.
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <>
      <PageHeader
        title={candidateTitle(c.full_name, c.phone, c.category)}
        description={[c.current_position, c.city].filter(Boolean).join(' · ') || undefined}
        actions={
          <div className="flex flex-wrap items-start gap-2">
            <Link href="/candidates" className="px-2 py-2 text-sm text-ink-soft underline max-md:hidden">
              ← До бази
            </Link>
            {canUpdate && (
              <AddToPoolButton
                candidateId={id}
                inPool={Boolean(poolRow)}
                vacancies={((openVacs ?? []) as { id: string; title: string }[]).map((v) => ({ id: v.id, title: v.title }))}
              />
            )}
            {canUpdate && (
              <TransferCandidate
                candidateId={id}
                colleagues={((colleaguesRaw ?? []) as { id: string; full_name: string }[]).map((u) => ({ id: u.id, name: u.full_name }))}
                vacancies={(openVacs ?? []) as { id: string; title: string; recruiter_id: string | null }[]}
              />
            )}
            {canUpdate && (
              <Link
                href={`/candidates/${id}/edit`}
                className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-5 py-2.5 text-sm hover:bg-surface"
              >
                <Pencil className="h-4 w-4" aria-hidden /> Редагувати
              </Link>
            )}
            {((canDelete && !deleted) || (canRestore && deleted)) && (
              <DeleteRestoreButton id={id} deleted={deleted} name={c.full_name} />
            )}
          </div>
        }
      />

      {/* Телефон: швидкий зв'язок з кандидатом одним дотиком */}
      {(c.phone || c.email) && (
        <div className="mb-4 grid grid-cols-3 gap-2 md:hidden">
          {c.phone && (
            <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2.5 text-sm font-medium text-on-accent">
              <Phone className="h-4 w-4" aria-hidden /> Дзвінок
            </a>
          )}
          {c.phone && (
            <a href={`viber://chat?number=${encodeURIComponent(c.phone.replace(/[^\d+]/g, ''))}`} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-medium">
              <MessageCircle className="h-4 w-4" aria-hidden /> Viber
            </a>
          )}
          {c.email && (
            <a href={`mailto:${c.email}`} className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-medium">
              <Mail className="h-4 w-4" aria-hidden /> Email
            </a>
          )}
        </div>
      )}

      <div className="mb-4 space-y-2">
        {notice.filter((n) => NOTICES[n]).map((n) => (
          <Alert key={n} kind={n === 'consent_failed' ? 'error' : 'success'}>
            {NOTICES[n]}
          </Alert>
        ))}
        {uploadError && <Alert>Резюме не завантажено: {uploadError.slice(0, 300)}</Alert>}
        {deleted && <Alert>Кандидат у кошику з {formatDate(c.deleted_at, true)}. Дані доступні лише для перегляду.</Alert>}
        {c.review_status === 'unreviewed' && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/40 bg-accent-soft px-4 py-3 text-sm">
            <span>Картку створено автоматично з архіву резюме — перевірте дані.</span>
            {canUpdate && <MarkReviewedButton id={id} />}
          </div>
        )}
        {!activeConsent && !deleted && (
          <Alert kind="info">Немає чинної підстави обробки персональних даних. Додайте її в блоці «Персональні дані».</Alert>
        )}
      </div>

      <div className={viewing ? 'grid gap-6 xl:grid-cols-2' : ''}>
      <div className={viewing ? 'grid gap-6' : 'grid gap-6 lg:grid-cols-[3fr_2fr]'}>
        <div className="space-y-6">
          <Card>
            <div className="mb-4 flex items-center gap-4">
              <AvatarUpload userId={id} name={c.full_name} version={photo.version} size={88} canEdit={canUpdate} kind="candidate" />
              <div className="min-w-0">
                <h2 className="text-lg font-bold tracking-tight">Основне</h2>
                {canUpdate && <p className="text-xs text-ink-soft">{photo.version ? 'Фото взято з резюме або додано вручну — натисніть, щоб змінити' : 'Фото в резюме не знайдено — натисніть на кружечок, щоб додати'}</p>}
              </div>
            </div>
            <dl className="divide-y divide-line">
              <Row label="Телефон">{c.phone ? <a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`} className="underline">{c.phone}</a> : '—'}</Row>
              <Row label="Email">{c.email ? <a href={`mailto:${c.email}`} className="underline">{c.email}</a> : '—'}</Row>
              <Row label="LinkedIn">
                {c.linkedin_url ? (
                  <a href={c.linkedin_url.startsWith('http') ? c.linkedin_url : `https://${c.linkedin_url}`} target="_blank" rel="noopener noreferrer" className="underline">
                    профіль
                  </a>
                ) : (
                  '—'
                )}
              </Row>
              <Row label="Місто">{c.city ?? '—'}</Row>
              <Row label="Категорія">{c.category ? CATEGORY_LABELS[c.category] : '—'}</Row>
              <Row label="Досвід">{formatExperience(c.total_experience_months)}</Row>
              <Row label="Бажана зарплата">{formatSalary(c.desired_salary, c.salary_currency)}</Row>
              <Row label="Готовий вийти">{formatDate(c.available_from)}</Row>
              <Row label="Джерело">{(source.data as { name: string } | null)?.name ?? '—'}</Row>
              <Row label="Відповідальний">{(c.owner_id && names.get(c.owner_id)) || '—'}</Row>
              <Row label="Навички">
                {c.skills.length ? (
                  <span className="flex flex-wrap gap-1">
                    {c.skills.map((s) => (
                      <Badge key={s}>{s}</Badge>
                    ))}
                  </span>
                ) : (
                  '—'
                )}
              </Row>
              <Row label="Теги">
                <TagsEditor candidateId={id} initial={c.tags ?? []} canEdit={canUpdate} />
              </Row>
              <Row label="Як знайшли">{c.source_channel === 'apply' ? 'Відгук на вакансію' : c.source_channel === 'search' ? 'Наш пошук' : '—'}</Row>
              <Row label="Створено">{formatDate(c.created_at, true)}</Row>
              <Row label="Оновлено">{formatDate(c.updated_at, true)}</Row>
            </dl>
            {c.summary && <p className="mt-4 whitespace-pre-wrap rounded-lg bg-surface p-3 text-sm">{c.summary}</p>}
            {customFields.length > 0 && (
              <div className="mt-4 border-t border-line pt-4">
                <CustomFieldValues fields={customFields} values={c.custom} />
              </div>
            )}
          </Card>

          {(() => {
            const exp = (experience.data ?? []) as Experience[];
            const edu = (education.data ?? []) as Education[];
            const hasText = ((docs.data ?? []) as { parse_status: string }[]).some((d) => d.parse_status !== 'failed');
            if (!exp.length && !edu.length && !(canUpdate && hasText)) return null;
            const monthYear = (d: string | null) => (d ? `${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
            return (
              <Card>
                <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                  <h2 className="text-lg font-bold tracking-tight">Досвід роботи та освіта</h2>
                  {canUpdate && hasText && <RefillFromResume candidateId={c.id} hasLists={exp.length + edu.length > 0} />}
                </div>
                {!exp.length && !edu.length && (
                  <p className="text-sm text-ink-soft">Ще не заповнено. Натисніть «Заповнити з резюме» — система візьме дані з останнього резюме.</p>
                )}
                {exp.length > 0 && (
                  <ul className="mb-4 space-y-3 text-sm">
                    {exp.map((e) => (
                      <li key={e.id} className="border-l-2 border-accent pl-3">
                        <div className="font-medium">{e.position ?? 'Посада не вказана'}</div>
                        {e.company && <div>{e.company}</div>}
                        <div className="text-xs text-ink-soft">
                          {e.start_date ? `${monthYear(e.start_date)} — ${e.end_date ? monthYear(e.end_date) : 'дотепер'}` : ''}
                        </div>
                        {e.description && <p className="mt-1 whitespace-pre-wrap text-ink-soft">{e.description}</p>}
                      </li>
                    ))}
                  </ul>
                )}
                {edu.length > 0 && (
                  <>
                    <h3 className="mb-2 text-sm font-medium">Освіта</h3>
                    <ul className="space-y-2 text-sm">
                      {edu.map((e) => (
                        <li key={e.id}>
                          <div>{e.institution}</div>
                          <div className="text-xs text-ink-soft">
                            {[e.speciality, e.degree, e.year_end ? `${e.year_end}` : null].filter(Boolean).join(' · ')}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </Card>
            );
          })()}

          {canMail && (
            <Card>
              <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
                <h2 className="text-lg font-bold tracking-tight">Листування</h2>
                {mailReady && c.email && <SyncEmailsButton candidateId={id} />}
              </div>
              {canSend && (
                <div className="mb-4">
                  {!c.email ? (
                    <p className="text-sm text-ink-soft">Щоб написати кандидату, додайте email у картку.</p>
                  ) : !mailReady ? (
                    <p className="text-sm text-ink-soft">
                      Щоб надсилати листи зі свого Gmail, підключіть Google у{' '}
                      <Link href="/profile" className="underline">
                        профілі
                      </Link>
                      .
                    </p>
                  ) : (
                    <details>
                      <summary className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-on-accent hover:bg-accent-strong">
                        <Mail className="h-4 w-4" aria-hidden /> Написати лист
                      </summary>
                      <div className="mt-4">
                        <EmailComposer
                          candidateId={id}
                          candidateEmail={c.email}
                          fromEmail={account!.google_email}
                          templates={(tplRes.data ?? []) as { id: string; name: string }[]}
                          applications={apps.map((a) => ({ id: a.id, name: vacancyTitle.get(a.vacancy_id) ?? 'Вакансія' }))}
                        />
                      </div>
                    </details>
                  )}
                </div>
              )}
              <ul className="space-y-2">
                {mails.map((m) => (
                  <li key={m.id} className={`rounded-lg border p-3 text-sm ${m.direction === 'in' ? 'border-accent/40 bg-accent-soft/30' : 'border-line'}`}>
                    <details>
                      <summary className="cursor-pointer list-none">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
                          {m.direction === 'in' ? <MailOpen className="h-3.5 w-3.5" aria-hidden /> : <Mail className="h-3.5 w-3.5" aria-hidden />}
                          <span>{m.direction === 'in' ? `Від кандидата` : `Надіслав(-ла) ${m.sent_by ? names.get(m.sent_by) ?? '' : m.from_email ?? ''}`}</span>
                          <span>· {formatDate(m.sent_at ?? m.received_at ?? m.created_at, true)}</span>
                          {m.status === 'failed' && <Badge tone="danger">не надіслано</Badge>}
                          {m.status === 'queued' && <Badge tone="warn">надсилається</Badge>}
                        </div>
                        <div className="mt-1 font-medium">{m.subject || '(без теми)'}</div>
                        <div className="truncate text-xs text-ink-soft">{m.snippet}</div>
                      </summary>
                      <p className="mt-3 whitespace-pre-wrap border-t border-line pt-3">{m.body_text}</p>
                      {m.error && <p className="mt-2 text-xs text-danger">{m.error}</p>}
                    </details>
                  </li>
                ))}
                {mails.length === 0 && <li className="text-sm text-ink-soft">Листів ще немає</li>}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="mb-3 text-lg font-bold tracking-tight">Нотатки</h2>
            {!deleted && <NoteForm candidateId={id} />}
            <ul className="mt-4 space-y-3">
              {((notes.data ?? []) as Note[]).map((n) => (
                <li key={n.id} className="rounded-lg bg-surface p-3 text-sm">
                  <div className="mb-1 text-xs text-ink-soft">
                    {names.get(n.author_id) ?? '—'} · {formatDate(n.created_at, true)}
                  </div>
                  <p className="whitespace-pre-wrap">{n.body}</p>
                </li>
              ))}
              {(notes.data ?? []).length === 0 && <li className="text-sm text-ink-soft">Нотаток ще немає</li>}
            </ul>
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <h2 className="mb-3 text-lg font-bold tracking-tight">Резюме</h2>
            <ul className="mb-4 divide-y divide-line">
              {docList.map((d) => (
                <li key={d.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 text-sm ${viewing?.id === d.id ? 'bg-accent-soft/50' : ''}`}>
                  <div className="min-w-0">
                    <Link href={`/candidates/${id}?view=${d.id}`} scroll={false} className="block truncate font-medium hover:underline" title={`Оригінальна назва: ${d.original_name}`}>
                      {docName(d)}
                    </Link>
                    <div className="text-xs text-ink-soft">
                      {formatBytes(d.size_bytes)} · {formatDate(d.created_at)} · {PARSE_STATUS_LABELS[d.parse_status] ?? d.parse_status}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Link href={`/candidates/${id}?view=${d.id}`} scroll={false} className="rounded-lg p-2 hover:bg-surface" title="Переглянути поруч">
                      <Eye className="h-4 w-4" aria-label="Переглянути поруч" />
                    </Link>
                    <a href={`/api/documents/${d.id}?download=1`} className="rounded-lg p-2 hover:bg-surface" title="Завантажити">
                      <Download className="h-4 w-4" aria-label="Завантажити" />
                    </a>
                    {canDelete && !deleted && <DeleteDocumentButton id={d.id} candidateId={id} name={docName(d)} />}
                  </div>
                </li>
              ))}
              {(docs.data ?? []).length === 0 && <li className="py-2 text-sm text-ink-soft">Файлів резюме немає</li>}
            </ul>
            {canUpload && <UploadResumeForm candidateId={id} />}
          </Card>

          {canApps && (interviews.length > 0 || schedulable.length > 0) && (
            <Card>
              <h2 className="mb-3 text-lg font-bold tracking-tight">Співбесіди</h2>
              <ul className="mb-4 space-y-3">
                {interviews.map((iv) => {
                  const st = STATUS_LABELS[iv.status] ?? { label: iv.status, tone: 'neutral' as const };
                  const local = dateToKyiv(iv.starts_at);
                  const duration = Math.round((new Date(iv.ends_at).getTime() - new Date(iv.starts_at).getTime()) / 60000);
                  const past = new Date(iv.ends_at).getTime() < Date.now();
                  return (
                    <li key={iv.id} className="rounded-lg border border-line p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">
                          {formatInterviewDate(iv.starts_at)}, {formatTime(iv.starts_at)}–{formatTime(iv.ends_at)}
                        </span>
                        <Badge tone={st.tone}>{st.label}</Badge>
                      </div>
                      <div className="mt-1 text-xs text-ink-soft">
                        {KIND_LABELS[iv.kind] ?? iv.kind} · {appVacancy.get(iv.application_id)}
                        {iv.organizer_id ? ` · організатор ${names.get(iv.organizer_id) ?? ''}` : ''}
                      </div>
                      {(iv.location || iv.meet_link) && (
                        <div className="mt-1 text-xs">
                          {iv.location}
                          {iv.meet_link && (
                            <>
                              {iv.location ? ' · ' : ''}
                              <a href={iv.meet_link} target="_blank" rel="noopener noreferrer" className="underline">
                                Google Meet
                              </a>
                            </>
                          )}
                        </div>
                      )}
                      {participants.filter((p) => p.interview_id === iv.id).length > 0 && (
                        <ul className="mt-2 space-y-0.5 text-xs text-ink-soft">
                          {participants
                            .filter((p) => p.interview_id === iv.id)
                            .map((p) => (
                              <li key={p.id}>
                                {p.display_name ?? p.email} — {RESPONSE_LABELS[p.response_status] ?? p.response_status}
                              </li>
                            ))}
                        </ul>
                      )}
                      {(iv.result || iv.result_comment) && (
                        <p className="mt-2 whitespace-pre-wrap rounded bg-surface p-2 text-xs">
                          {iv.result && <strong>{iv.result}. </strong>}
                          {iv.result_comment}
                        </p>
                      )}
                      {schedulable.some((a) => a.id === iv.application_id) && (
                        <InterviewActions id={iv.id} status={iv.status} date={local.date} time={local.time} duration={duration} location={iv.location} past={past} />
                      )}
                    </li>
                  );
                })}
                {interviews.length === 0 && <li className="text-sm text-ink-soft">Співбесід ще не було</li>}
              </ul>
              {schedulable.length > 0 && !deleted && (
                mailReady ? (
                  <details>
                    <summary className="inline-flex cursor-pointer items-center rounded-xl bg-accent px-5 py-2.5 text-sm font-medium text-on-accent hover:bg-accent-strong">
                      Призначити співбесіду
                    </summary>
                    <div className="mt-4">
                      <ScheduleInterview
                        applications={schedulable.map((a) => ({ id: a.id, name: vacancyTitle.get(a.vacancy_id) ?? 'Вакансія' }))}
                        users={((usersRes.data ?? []) as { id: string; full_name: string }[])
                          .filter((u) => u.id !== session.userId)
                          .map((u) => ({ id: u.id, name: u.full_name }))}
                        candidateId={id}
                        candidateEmail={c.email}
                        fromEmail={account!.google_email}
                        templates={(tplRes.data ?? []) as { id: string; name: string }[]}
                        inviteTemplateId={inviteTemplate?.id}
                        sites={sites}
                        defaultSiteId={vacancyOf.get(schedulable[0]?.vacancy_id ?? '')?.site_id ?? null}
                      />
                    </div>
                  </details>
                ) : (
                  <p className="text-sm text-ink-soft">
                    Щоб призначати співбесіди у своєму Google Календарі, підключіть Google у{' '}
                    <Link href="/profile" className="underline">
                      профілі
                    </Link>
                    .
                  </p>
                )
              )}
            </Card>
          )}

          {canApps && (
            <Card>
              <h2 className="mb-3 text-lg font-bold tracking-tight">Відгуки на вакансії</h2>
              <ul className="mb-4 space-y-3">
                {apps.map((a) => {
                  const st = stageById.get(a.stage_id);
                  const hist = history.filter((h) => h.application_id === a.id);
                  return (
                    <li key={a.id} className="rounded-lg border border-line p-3 text-sm">
                      <Link href={`/vacancies/${a.vacancy_id}`} className="font-medium hover:underline">
                        {vacancyTitle.get(a.vacancy_id) ?? 'Вакансія'}
                      </Link>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-3 w-3 rounded-full border-2 bg-transparent" style={{ borderColor: st?.color ?? '#9CA3AF' }} aria-hidden />
                          {st?.name ?? '—'}
                        </span>
                        <span className="text-ink-soft">з {formatDate(a.stage_changed_at)}</span>
                      </div>
                      {(() => {
                        const v = vacancyOf.get(a.vacancy_id);
                        if (!v || deleted || !canOn(session.permissions, 'applications.update', v.recruiter_id === session.userId || v.hiring_manager_id === session.userId)) return null;
                        return (
                          <ApplicationStage
                            applicationId={a.id}
                            candidateName={c.full_name}
                            currentStageId={a.stage_id}
                            stages={allStages.filter((s) => s.pipeline_id === v.pipeline_id && (s.is_active || s.id === a.stage_id))}
                            reasons={allReasons}
                            sites={sites}
                            defaultSiteId={v.site_id}
                            googleReady={mailReady}
                            mail={
                              mailReady && c.email
                                ? { candidateId: id, candidateEmail: c.email, fromEmail: account!.google_email, templates: (tplRes.data ?? []) as { id: string; name: string }[], inviteTemplateId: inviteTemplate?.id }
                                : null
                            }
                          />
                        );
                      })()}
                      {a.hired_at && (() => {
                        const v = vacancyOf.get(a.vacancy_id);
                        const canEdit = !deleted && !!v && canOn(session.permissions, 'applications.update', v.recruiter_id === session.userId || v.hiring_manager_id === session.userId);
                        if (!canEdit && !a.dismissed_on) return null;
                        return <CandidateDismissal applicationId={a.id} candidateId={id} hiredAt={a.hired_at} initial={a} canEdit={canEdit} />;
                      })()}
                      {a.rejection_reason_id && (
                        <div className="mt-1 text-xs text-danger">
                          {reasonById.get(a.rejection_reason_id)}
                          {a.rejection_comment ? ` — ${a.rejection_comment}` : ''}
                        </div>
                      )}
                      {hist.length > 0 && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs text-ink-soft">Історія етапів ({hist.length})</summary>
                          <ol className="mt-2 space-y-1 border-l border-line pl-3 text-xs">
                            {hist.map((h) => (
                              <li key={h.id}>
                                <span className="text-ink-soft">{formatDate(h.changed_at, true)}</span> · {stageById.get(h.to_stage_id)?.name ?? '—'}
                                {h.changed_by ? <span className="text-ink-soft"> · {names.get(h.changed_by) ?? ''}</span> : null}
                                {h.comment ? <div className="text-ink-soft">«{h.comment}»</div> : null}
                              </li>
                            ))}
                          </ol>
                        </details>
                      )}
                    </li>
                  );
                })}
                {apps.length === 0 && <li className="text-sm text-ink-soft">Кандидат ще не бере участі у відборі</li>}
              </ul>
              {can(session.permissions, 'applications.create') && !deleted && (
                <AddToVacancyForm candidateId={id} vacancies={openVacancies.map((v) => ({ id: v.id, title: v.title }))} />
              )}
            </Card>
          )}

          <Card>
            <h2 className="mb-1 text-lg font-bold tracking-tight">Персональні дані</h2>
            <p className="mb-3 text-xs text-ink-soft">Підстави обробки даних кандидата (ЗУ «Про захист персональних даних», GDPR)</p>
            <ul className="mb-4 space-y-2">
              {((consents.data ?? []) as Consent[]).map((x) => (
                <li key={x.id} className="rounded-lg border border-line p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{LEGAL_BASIS_LABELS[x.legal_basis] ?? x.legal_basis}</span>
                    {x.withdrawn_at ? (
                      <Badge tone="danger">відкликано {formatDate(x.withdrawn_at)}</Badge>
                    ) : x.expires_at && new Date(x.expires_at) <= new Date() ? (
                      <Badge tone="warn">строк минув</Badge>
                    ) : (
                      <Badge tone="ok">чинна</Badge>
                    )}
                  </div>
                  <div className="mt-1 text-xs text-ink-soft">
                    {x.source} · з {formatDate(x.given_at)}
                    {x.expires_at ? ` до ${formatDate(x.expires_at)}` : ''}
                  </div>
                  {!x.withdrawn_at && canUpdate && <WithdrawConsentButton id={x.id} candidateId={id} />}
                </li>
              ))}
            </ul>
            {canUpdate && (
              <details>
                <summary className="cursor-pointer text-sm underline">Додати підставу</summary>
                <div className="mt-3">
                  <ConsentForm candidateId={id} />
                </div>
              </details>
            )}
          </Card>
        </div>
      </div>
      {preview}
      </div>
    </>
  );
}
