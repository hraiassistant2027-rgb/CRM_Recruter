// «Звіт замовнику»: підсумок воронки вакансії для листа замовнику.
// Лише обчислення і текст — без бази, щоб легко перевіряти тестами.
import { formatInterviewDate, formatTime } from '@/lib/time';

export type ReportStage = { id: string; code: string; name: string; sort_order: number; kind: string; contact_kind: string | null };
export type ReportApp = {
  id: string;
  candidate_id: string;
  full_name: string;
  stage_id: string;
  rejection_reason: string | null;
  // Етапи, на яких кандидат був раніше (історія переходів)
  past_stage_ids: string[];
};
export type ReportMeeting = { application_id: string; starts_at: string; kind: string; location: string | null; meet_link: string | null };

export type ReasonCount = { reason: string; count: number };
export type ClientReportStats = {
  total: number;
  called: number;
  notCalled: number;
  inWork: number;
  rejectedByCompany: { count: number; reasons: ReasonCount[] };
  withdrew: { count: number; reasons: ReasonCount[] };
  meetings: { application_id: string; candidate_id: string; full_name: string; starts_at: string; kind: string; place: string | null }[];
  // Кандидати, яких варто одразу відмітити для резюме у вкладенні
  suggested: string[];
};

// Етапи-зустрічі для замовника (з керівником, повторна); телефонна співбесіда з рекрутером — внутрішня
const CLIENT_MEETING_KINDS = new Set(['manager', 'repeat']);
export const MEETING_LABEL: Record<string, string> = { manager: 'співбесіда з керівником', repeat: 'повторна співбесіда' };

// Межа «прозвонено»: перший етап контакту з кандидатом. Усе, що до нього
// («Новий кандидат», «Резюме опрацьовано»), вважається ще не прозвоненим.
function contactThreshold(stages: ReportStage[]): number {
  const sorted = [...stages].sort((a, b) => a.sort_order - b.sort_order);
  const first =
    sorted.find((s) => s.code === 'first_contact') ??
    sorted.find((s) => s.contact_kind === 'call' || s.contact_kind === 'phone') ??
    sorted.find((s) => s.code === 'phone_interview');
  return first ? first.sort_order : (sorted[2]?.sort_order ?? Number.POSITIVE_INFINITY);
}

function countReasons(list: (string | null)[]): ReasonCount[] {
  const m = new Map<string, number>();
  for (const r of list) {
    const key = r?.trim() || 'причину не вказано';
    m.set(key, (m.get(key) ?? 0) + 1);
  }
  return [...m.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, 'uk'));
}

export function clientReportStats(stages: ReportStage[], apps: ReportApp[], meetings: ReportMeeting[], now: Date = new Date()): ClientReportStats {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const threshold = contactThreshold(stages);
  const managerStage = stages.find((s) => s.code === 'manager_interview' || s.contact_kind === 'manager');
  const reached = (stageId: string) => {
    const s = byId.get(stageId);
    return !!s && s.kind !== 'rejected' && s.kind !== 'withdrawn' && s.sort_order >= threshold;
  };

  let called = 0;
  let inWork = 0;
  const company: (string | null)[] = [];
  const candidate: (string | null)[] = [];
  const suggested = new Set<string>();
  for (const a of apps) {
    const s = byId.get(a.stage_id);
    const kind = s?.kind ?? 'open';
    const closed = kind === 'rejected' || kind === 'withdrawn';
    // Відмова теж означає, що з кандидатом працювали: відмовитися сам він міг лише після розмови,
    // а відмова компанії рахується як «прозвонено», якщо кандидат дійшов до етапу контакту.
    const wasCalled = reached(a.stage_id) || a.past_stage_ids.some(reached) || kind === 'withdrawn';
    if (wasCalled) called++;
    if (kind === 'rejected') company.push(a.rejection_reason);
    else if (kind === 'withdrawn') candidate.push(a.rejection_reason);
    else if (kind !== 'hired') inWork++;
    if (!closed && kind !== 'hired' && managerStage && s && s.sort_order >= managerStage.sort_order) suggested.add(a.id);
  }

  const appById = new Map(apps.map((a) => [a.id, a]));
  const from = now.getTime() - 2 * 3600_000; // зустрічі, що вже почалися сьогодні, теж показуємо
  const seen = new Set<string>();
  const list = meetings
    .filter((m) => CLIENT_MEETING_KINDS.has(m.kind) && new Date(m.starts_at).getTime() >= from && appById.has(m.application_id))
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .filter((m) => {
      // Одна найближча зустріч на кандидата
      if (seen.has(m.application_id)) return false;
      seen.add(m.application_id);
      return true;
    })
    .map((m) => {
      const a = appById.get(m.application_id)!;
      suggested.add(a.id);
      return {
        application_id: a.id,
        candidate_id: a.candidate_id,
        full_name: a.full_name,
        starts_at: m.starts_at,
        kind: m.kind,
        place: m.location?.trim() || (m.meet_link ? `онлайн, Google Meet: ${m.meet_link}` : null),
      };
    });

  return {
    total: apps.length,
    called,
    notCalled: apps.length - called,
    inWork,
    rejectedByCompany: { count: company.length, reasons: countReasons(company) },
    withdrew: { count: candidate.length, reasons: countReasons(candidate) },
    meetings: list,
    suggested: apps.filter((a) => suggested.has(a.id)).map((a) => a.id),
  };
}

function reasonsLine(reasons: ReasonCount[]): string {
  return reasons.map((r) => `   – ${r.reason}: ${r.count}`).join('\n');
}

export function clientReportSubject(vacancyTitle: string, dateLabel: string): string {
  return `Звіт по вакансії «${vacancyTitle}» станом на ${dateLabel}`;
}

// Текст листа. Порожній рядок — новий абзац (як у решті листів CRM).
export function clientReportBody(input: {
  vacancyTitle: string;
  dateLabel: string;
  stats: ClientReportStats;
  attachedCount: number;
  clientName?: string | null;
  recruiterName?: string | null;
  recruiterPhone?: string | null;
}): string {
  const { stats } = input;
  const greet = input.clientName?.trim() ? `Добрий день, ${input.clientName.trim()}!` : 'Добрий день!';
  const parts: string[] = [greet, `Надсилаю звіт по вакансії «${input.vacancyTitle}» станом на ${input.dateLabel}.`];

  const nums = [`Прозвонено кандидатів: ${stats.called}`];
  const rejected = stats.rejectedByCompany.count + stats.withdrew.count;
  nums.push(`Відмов: ${rejected}`);
  parts.push(nums.join('\n'));

  if (stats.rejectedByCompany.count) parts.push(`Не підійшли за нашими вимогами — ${stats.rejectedByCompany.count}:\n${reasonsLine(stats.rejectedByCompany.reasons)}`);
  if (stats.withdrew.count) parts.push(`Кандидати відмовилися самі — ${stats.withdrew.count}:\n${reasonsLine(stats.withdrew.reasons)}`);

  if (stats.meetings.length) {
    const lines = stats.meetings.map((m, i) => {
      const when = `${formatInterviewDate(m.starts_at)} о ${formatTime(m.starts_at)}`;
      return `${i + 1}. ${m.full_name} — ${when}${m.place ? `, ${m.place}` : ''}`;
    });
    parts.push(`Запрошені на зустріч — ${stats.meetings.length}:\n${lines.join('\n')}`);
  } else {
    parts.push('Зустрічі з кандидатами ще не призначені.');
  }

  if (stats.inWork) parts.push(`Ще в роботі: ${stats.inWork} канд.`);
  if (input.attachedCount) parts.push(`У вкладенні — резюме відібраних кандидатів (${input.attachedCount}).`);

  const sign = ['З повагою,', input.recruiterName?.trim(), input.recruiterPhone?.trim()].filter(Boolean).join('\n');
  parts.push(sign);
  return parts.join('\n\n');
}
