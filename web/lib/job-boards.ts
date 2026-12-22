import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import type { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { decryptToken, encryptToken } from '@/lib/google';
import { RESUME_TYPES, candidateSchema, resumeFileIssue, safeFileName } from '@/lib/validation';
import { insertApplication } from '@/lib/applications';
import { translateError } from '@/lib/errors';
import { extractResumeText } from '@/lib/resume-text';
import {
  PAGE_SIZE,
  RobotaError,
  applyToCandidate,
  inactiveState,
  robotaApplies,
  robotaApplyFile,
  robotaCities,
  robotaLogin,
  robotaVacancies,
  type RobotaApply,
} from '@/lib/robota';
import {
  RESPONSES_LIMIT,
  WorkuaError,
  responseToCandidate,
  workuaCheck,
  workuaJobs,
  workuaQuota,
  workuaResponseFile,
  workuaResponsesOfType,
  workuaTowns,
  type WorkuaCreds,
  type WorkuaResponse,
} from '@/lib/workua';

export type Provider = 'robota_ua' | 'work_ua';
export const PROVIDER_LABEL: Record<Provider, string> = { robota_ua: 'robota.ua', work_ua: 'Work.ua' };

type Supa = Awaited<ReturnType<typeof createClient>>;

export const SYNC_EVERY_MIN = 15;
const MAX_IMPORTS_PER_RUN = 60;
const MAX_APPLY_PAGES = 10;

type Account = {
  id: string;
  workspace_id: string;
  provider: Provider;
  status: string;
  cursor_id: number | string | null;
  recheck_at: string | null;
  quota_at: string | null;
  label: string;
  login: string;
  password_encrypted: string;
  token_encrypted: string | null;
  token_expires_at: string | null;
  last_sync_at: string | null;
  imported_total: number;
};

export type SyncResult = { imported: number; attached: number; errors: string[]; skipped: boolean };

const norm = (s: string) => s.toLowerCase().replace(/[«»"'’`]/g, '').replace(/\s+/g, ' ').trim();

async function tokenFor(acc: Account): Promise<string> {
  const admin = createAdminClient();
  if (acc.token_encrypted && acc.token_expires_at && new Date(acc.token_expires_at).getTime() > Date.now() + 10 * 60_000) {
    try {
      return decryptToken(acc.token_encrypted);
    } catch {
      /* перевипускаємо */
    }
  }
  const token = await robotaLogin(acc.login, decryptToken(acc.password_encrypted));
  await admin
    .from('job_board_accounts')
    .update({ token_encrypted: encryptToken(token), token_expires_at: new Date(Date.now() + 20 * 3600_000).toISOString() })
    .eq('id', acc.id);
  return token;
}

// Перевірка входу під час додавання кабінету
export async function checkRobotaLogin(login: string, password: string): Promise<string | null> {
  try {
    await robotaLogin(login, password);
    return null;
  } catch (e) {
    return e instanceof RobotaError ? e.message : 'Не вдалося перевірити вхід на robota.ua';
  }
}

// Перевірка входу на Work.ua під час додавання кабінету або зміни пароля
export async function checkWorkuaLogin(login: string, password: string): Promise<string | null> {
  try {
    await workuaCheck({ login, password });
    return null;
  } catch (e) {
    return e instanceof WorkuaError ? e.message : 'Не вдалося перевірити вхід на Work.ua';
  }
}

const sourceIds = new Map<Provider, string | null>();
async function sourceId(supabase: Supa, provider: Provider): Promise<string | null> {
  if (sourceIds.has(provider)) return sourceIds.get(provider)!;
  const { data } = await supabase.from('sources').select('id, name');
  const re = provider === 'work_ua' ? /work\.?ua/i : /robota/i;
  const id = ((data ?? []) as { id: string; name: string }[]).find((s) => re.test(s.name))?.id ?? null;
  sourceIds.set(provider, id);
  return id;
}

type Experience = { position: string | null; company: string | null; start: string | null; end: string | null; description: string | null }[];

// Дані відгуку → картка кандидата (або наявна: та сама людина з цього кабінету, або точний збіг телефону/email)
async function saveCandidate(
  supabase: Supa,
  provider: Provider,
  raw: Record<string, string>,
  opts: { experience?: Experience; months?: number | null; knownCandidateId?: string | null },
): Promise<{ candidateId: string; created: boolean } | { error: string }> {
  raw.source_id = (await sourceId(supabase, provider)) ?? '';
  let parsed = candidateSchema.safeParse(raw);
  if (!parsed.success) {
    for (const i of parsed.error.issues) if (i.path[0] && i.path[0] !== 'full_name') raw[String(i.path[0])] = '';
    parsed = candidateSchema.safeParse(raw);
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Невірні дані відгуку' };
  }
  const c = parsed.data;
  const experience = opts.experience ?? [];
  const months = opts.months ?? null;

  if (opts.knownCandidateId) {
    const { data: known } = await supabase.from('candidates').select('id').eq('id', opts.knownCandidateId).is('deleted_at', null).maybeSingle();
    if (known) return { candidateId: known.id as string, created: false };
  }
  let candidateId: string | null = null;
  if (c.phone || c.email) {
    const { data: dups } = await supabase.rpc('describe_duplicates', {
      p_phone: c.phone,
      p_email: c.email,
      p_linkedin: null,
      p_full_name: c.full_name,
      p_city: c.city,
      p_exclude: null,
    });
    const exact = ((dups ?? []) as { candidate_id: string; match_type: string; accessible: boolean }[]).find((d) => d.match_type === 'exact' && d.accessible);
    candidateId = exact?.candidate_id ?? null;
  }
  if (candidateId) return { candidateId, created: false };

  {
    candidateId = randomUUID();
    const { error } = await supabase.from('candidates').insert({
      id: candidateId,
      full_name: c.full_name,
      phone: c.phone,
      email: c.email,
      city: c.city,
      current_position: c.current_position,
      source_id: c.source_id,
      source_channel: 'apply',
      total_experience_months: months,
      desired_salary: c.desired_salary,
      salary_currency: c.salary_currency,
      summary: c.summary,
      review_status: 'unreviewed',
    });
    if (error) return { error: translateError(error) };
    await supabase.from('consents').insert({
      candidate_id: candidateId,
      legal_basis: 'pre_contract',
      source: `Відгук на вакансію на ${PROVIDER_LABEL[provider]}`,
    });
    if (experience.length) {
      await supabase.from('candidate_experience').insert(
        experience.map((e, i) => ({
          candidate_id: candidateId,
          position: e.position,
          company: e.company,
          start_date: e.start,
          end_date: e.end && e.start && e.end < e.start ? null : e.end,
          description: e.description,
          sort_order: i,
        })),
      );
    }
  }
  return { candidateId, created: true };
}

// robota.ua: один відгук → кандидат + участь у вакансії
async function importApply(
  supabase: Supa,
  token: string,
  apply: RobotaApply,
  vacancyId: string | null,
  cities: Map<number, string>,
): Promise<{ candidateId: string; applicationId: string | null } | { error: string }> {
  // Спершу файл: якщо стався тимчасовий збій, картку ще не створено — відгук повториться цілим
  const file = await robotaApplyFile(token, apply).catch((e) => {
    if (e instanceof RobotaError && !e.authFailed) return e;
    throw e;
  });
  if (file instanceof RobotaError) return { error: file.message };
  const { raw, experience, months } = applyToCandidate(apply, { cities, fileSaved: !!file && !resumeFileIssue(file.name, file.bytes.length) });
  const r = await saveCandidate(supabase, 'robota_ua', raw, { experience, months });
  if ('error' in r) return r;
  if (file) {
    const text = await extractResumeText(new Uint8Array(file.bytes), file.ext).catch(() => null);
    await storeFile(supabase, r.candidateId, { ...file, text, sourceRef: `robota.ua:${apply.id}` }).catch((e) =>
      console.error('robota.ua apply file', apply.id, e instanceof Error ? e.message : e),
    );
  }
  return { candidateId: r.candidateId, applicationId: vacancyId ? await attach(supabase, vacancyId, r.candidateId) : null };
}

// Файл резюме → документ у картці кандидата (текст — для пошуку по базі)
async function storeFile(
  supabase: Supa,
  candidateId: string,
  f: { name: string; ext: string; bytes: Buffer; text: string | null; sourceRef: string },
): Promise<void> {
  if (resumeFileIssue(f.name, f.bytes.length)) return;
  const sha256 = createHash('sha256').update(f.bytes).digest('hex');
  const admin = createAdminClient();
  const { data: same } = await admin.from('documents').select('id').eq('sha256', sha256).is('deleted_at', null).maybeSingle();
  if (same) return; // такий самий файл уже є в базі
  const path = `candidates/${candidateId}/${randomUUID()}-${safeFileName(f.name)}`;
  const text = (f.text ?? '').trim() || null;
  const docId = randomUUID();
  const { error } = await supabase.from('documents').insert({
    id: docId,
    candidate_id: candidateId,
    storage_path: path,
    original_name: f.name,
    mime_type: RESUME_TYPES[f.ext],
    size_bytes: f.bytes.length,
    sha256,
    extracted_text: text,
    source_ref: f.sourceRef,
    parse_status: text ? 'indexed_only' : 'failed',
  });
  if (error) return;
  const { error: uploadError } = await admin.storage.from('resumes').upload(path, f.bytes, { contentType: RESUME_TYPES[f.ext], upsert: false });
  if (uploadError) await admin.from('documents').delete().eq('id', docId);
}

async function attach(supabase: Supa, vacancyId: string, candidateId: string): Promise<string | null> {
  await insertApplication(supabase, vacancyId, candidateId); // уже доданий — не помилка
  const { data } = await supabase
    .from('applications')
    .select('id')
    .eq('vacancy_id', vacancyId)
    .eq('candidate_id', candidateId)
    .is('deleted_at', null)
    .maybeSingle();
  return data?.id ?? null;
}

// Відгуки, імпортовані до того, як вакансію пов'язали, — додаємо у вакансію CRM
export async function attachPending(supabase: Supa, accountId: string, externalVacancyId: number, vacancyId: string): Promise<number> {
  const admin = createAdminClient();
  const { data } = await admin
    .from('job_board_applies')
    .select('external_id, kind, candidate_id')
    .eq('account_id', accountId)
    .eq('external_vacancy_id', externalVacancyId)
    .is('application_id', null)
    .not('candidate_id', 'is', null)
    .limit(200);
  let n = 0;
  for (const row of (data ?? []) as { external_id: number; kind: string; candidate_id: string }[]) {
    const appId = await attach(supabase, vacancyId, row.candidate_id);
    if (appId) {
      n++;
      await admin
        .from('job_board_applies')
        .update({ application_id: appId })
        .eq('account_id', accountId)
        .eq('external_id', row.external_id)
        .eq('kind', row.kind);
    }
  }
  return n;
}

type RemoteVacancy = { id: number; name: string; state: string | null; city: string | null };

// Вакансії кабінету: оновлюємо список, нові — пробуємо пов'язати з вакансією CRM за назвою.
// Повертає зв'язки «вакансія сайту → вакансія CRM».
async function refreshVacancies(supabase: Supa, acc: Account, remote: RemoteVacancy[]): Promise<Map<number, string | null>> {
  const admin = createAdminClient();
  const { data: known } = await admin.from('job_board_vacancies').select('external_id, vacancy_id').eq('account_id', acc.id);
  const links = new Map(((known ?? []) as { external_id: number; vacancy_id: string | null }[]).map((r) => [Number(r.external_id), r.vacancy_id]));
  const { data: crm } = await supabase.from('vacancies').select('id, title').in('status', ['open', 'on_hold', 'draft']).is('deleted_at', null);
  const byTitle = new Map<string, string | null>();
  for (const v of (crm ?? []) as { id: string; title: string }[]) {
    const k = norm(v.title);
    byTitle.set(k, byTitle.has(k) ? null : v.id); // дві однакові назви — не вгадуємо
  }
  const now = new Date().toISOString();
  const rows = remote.map((v) => {
    const isNew = !links.has(v.id);
    const vacancyId = isNew ? (byTitle.get(norm(v.name)) ?? null) : (links.get(v.id) ?? null);
    links.set(v.id, vacancyId);
    return {
      account_id: acc.id,
      external_id: v.id,
      workspace_id: acc.workspace_id,
      name: v.name,
      state: v.state,
      city: v.city,
      vacancy_id: vacancyId,
      last_seen_at: now,
    };
  });
  if (rows.length) await admin.from('job_board_vacancies').upsert(rows, { onConflict: 'account_id,external_id' });
  return links;
}

async function syncRobota(supabase: Supa, acc: Account, budget: { left: number }): Promise<{ imported: number; attached: number; failed: string[] }> {
  const admin = createAdminClient();
  const token = await tokenFor(acc);
  const cities = await robotaCities().catch(() => new Map<number, string>()); // без довідника — просто без міста
  const remote = await robotaVacancies(token, cities);
  const links = await refreshVacancies(supabase, acc, remote);

  let imported = 0;
  let attached = 0;
  const failed: string[] = [];
  for (const v of remote) {
    if (budget.left <= 0) break;
    if (inactiveState(v.state)) continue;
    const vacancyId = links.get(v.id) ?? null;
    for (let page = 0; page < MAX_APPLY_PAGES && budget.left > 0; page++) {
      const applies = await robotaApplies(token, v.id, page);
      if (!applies.length) break;
      const ids = applies.map((a) => Number(a.id));
      const { data: done } = await admin.from('job_board_applies').select('external_id').eq('account_id', acc.id).in('external_id', ids);
      const seen = new Set(((done ?? []) as { external_id: number }[]).map((r) => Number(r.external_id)));
      const fresh = applies.filter((a) => !seen.has(Number(a.id)));
      for (const a of fresh) {
        if (budget.left <= 0) break;
        const r = await importApply(supabase, token, a, vacancyId, cities);
        if ('error' in r) {
          failed.push(`відгук «${a.name ?? a.id}» не імпортовано: ${r.error}`);
          continue; // спробуємо знову наступного разу
        }
        await admin.from('job_board_applies').insert({
          account_id: acc.id,
          external_id: Number(a.id),
          external_vacancy_id: v.id,
          workspace_id: acc.workspace_id,
          candidate_id: r.candidateId,
          application_id: r.applicationId,
        });
        imported++;
        if (r.applicationId) attached++;
        budget.left--;
      }
      // Сторінка вже вся відома — далі старіші відгуки, їх ми вже бачили
      if (fresh.length === 0 || applies.length < PAGE_SIZE) break;
    }
  }
  return { imported, attached, failed };
}

// ---------------------------------------------------------------------
// Work.ua
// ---------------------------------------------------------------------
const WORKUA_FIRST_DAYS = 60; // відгуки, старші за 60 днів, не імпортуються
// Усі види відгуків, як у кабінеті Work.ua: резюме, відкритий телефон, повідомлення в чаті
// (без параметра Work.ua віддає лише ті, де кандидат надіслав резюме)
const WORKUA_TYPES = ['send', 'phonecall', 'messenger'];
// Кожна синхронізація бере відгуки кожного виду, новіші за найбільший номер цього виду в CRM
// (у різних видів номери з різних рядів), але не старші за 60 днів, і імпортує ті, яких ще немає.
const WORKUA_MAX_PAGES = 40;
const DAY = 864e5;

const kindOf = (r: WorkuaResponse): 'send' | 'phonecall' | 'messenger' =>
  r.from_type === 'phonecall' || r.from_type === 'messenger' ? r.from_type : 'send';

const responseTime = (r: WorkuaResponse) => {
  const t = Date.parse(r.date ?? '');
  return Number.isFinite(t) ? t : null;
};

// Відгуки кожного виду за вікно днів, до найновішого. Порядок, у якому Work.ua віддає список,
// визначається за номерами (див. workuaResponsesOfType): кабінет КАН Девелопмент віддає від старих до нових,
// тож раніше CRM бачила лише першу сторінку з найстарішими відгуками.
// Якщо відгуки цього виду вже є в CRM, починаємо з найбільшого номера — менше сторінок.
async function responsesSince(admin: ReturnType<typeof createAdminClient>, accId: string, creds: WorkuaCreds, sinceMs: number): Promise<WorkuaResponse[]> {
  const out: WorkuaResponse[] = [];
  for (const type of WORKUA_TYPES) {
    const { data: last } = await admin
      .from('job_board_applies')
      .select('external_id')
      .eq('account_id', accId)
      .eq('kind', type)
      .order('external_id', { ascending: false })
      .limit(1)
      .maybeSingle();
    const afterId = Number((last as { external_id?: unknown } | null)?.external_id) || null;
    const walk = await workuaResponsesOfType(creds, type, { afterId, sinceMs, maxPages: WORKUA_MAX_PAGES });
    out.push(...walk.list.filter((r) => (responseTime(r) ?? Date.now()) >= sinceMs));
  }
  return out;
}

// Файл, який кандидат прикріпив до відгуку, — у картку кандидата (текст — для пошуку по базі)
async function storeResponseFile(supabase: Supa, creds: WorkuaCreds, candidateId: string, r: WorkuaResponse): Promise<void> {
  if (Number(r.with_file) !== 1 || !r.job_id) return;
  const file = await workuaResponseFile(creds, Number(r.job_id), r.id);
  if (!file) return;
  let name = file.name.replace(/[\\/]/g, '_').slice(0, 200);
  let ext = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
  if (!(ext in RESUME_TYPES)) {
    const byMime = Object.entries(RESUME_TYPES).find(([, m]) => m === (file.mime ?? '').split(';')[0].trim())?.[0];
    if (!byMime) return; // формат, який CRM не зберігає
    ext = byMime;
    name = `${name}.${ext}`;
  }
  await storeFile(supabase, candidateId, { name, ext, bytes: file.bytes, text: r.text ?? null, sourceRef: `work.ua:${r.job_id}:${r.id}` });
}

async function syncWorkua(supabase: Supa, acc: Account, budget: { left: number }): Promise<{ imported: number; attached: number; failed: string[] }> {
  const admin = createAdminClient();
  const creds: WorkuaCreds = { login: acc.login, password: decryptToken(acc.password_encrypted) };
  const now = Date.now();

  // 1. Вакансії компанії і назви міст
  const jobs = await workuaJobs(creds);
  const towns = await workuaTowns(creds).catch(() => new Map<number, string>());
  const links = await refreshVacancies(
    supabase,
    acc,
    jobs.map((j) => ({
      id: j.id,
      name: j.name,
      state: j.blocked ? 'blocked' : j.active ? 'active' : 'closed',
      city: j.region ? (towns.get(j.region) ?? null) : null,
    })),
  );

  // 2. Залишки публікацій і контактів — не частіше ніж раз на годину
  if (!acc.quota_at || now - Date.parse(acc.quota_at) > 3600_000) {
    try {
      const quota = await workuaQuota(creds);
      await admin.from('job_board_accounts').update({ quota, quota_at: new Date().toISOString() }).eq('id', acc.id);
    } catch (e) {
      if (e instanceof WorkuaError && (e.kind === 'auth' || e.kind === 'blocked')) throw e;
    }
  }

  // 3. Відгуки за останні дні (перша синхронізація — за 60 днів); у CRM лише ті, яких там ще немає
  const firstSync = !acc.cursor_id;
  const fetched = await responsesSince(admin, acc.id, creds, now - WORKUA_FIRST_DAYS * DAY);
  const key = (id: number, kind: string) => `${id}:${kind}`;
  const byKey = new Map(fetched.map((r) => [key(r.id, kindOf(r)), r]));
  const ids = [...new Set(fetched.map((r) => r.id))];
  const seen = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await admin
      .from('job_board_applies')
      .select('external_id, kind')
      .eq('account_id', acc.id)
      .in('external_id', ids.slice(i, i + 200));
    for (const row of (data ?? []) as { external_id: number; kind: string }[]) seen.add(key(Number(row.external_id), row.kind));
  }
  const fresh = [...byKey.entries()]
    .filter(([k]) => !seen.has(k))
    .map(([, r]) => r)
    .sort((x, y) => (responseTime(x) ?? 0) - (responseTime(y) ?? 0) || x.id - y.id);

  // Вакансії, яких немає у списку кабінету (наприклад, іншого менеджера), — теж показуємо для зв'язування
  const unknownJobs = [...new Set(fresh.map((r) => Number(r.job_id)).filter((id) => id > 0 && !links.has(id)))];
  if (unknownJobs.length) {
    await admin.from('job_board_vacancies').upsert(
      unknownJobs.map((id) => ({ account_id: acc.id, external_id: id, workspace_id: acc.workspace_id, name: `Вакансія Work.ua №${id}`, vacancy_id: null })),
      { onConflict: 'account_id,external_id', ignoreDuplicates: true },
    );
    for (const id of unknownJobs) links.set(id, null);
  }

  let imported = 0;
  let attached = 0;
  const failed: string[] = [];
  if (!jobs.length && !fetched.length)
    failed.push(
      'Work.ua не показує цьому користувачу жодної вакансії і жодного відгуку. Найімовірніше, у нього немає прав адміністратора компанії — натисніть «Перевірити, що бачить CRM»',
    );
  for (const r of fresh) {
    if (budget.left <= 0) break; // решту заберемо наступного разу — вони ще у вікні
    const jobId = Number(r.job_id) || 0;
    const vacancyId = jobId ? (links.get(jobId) ?? null) : null;
    const extCandidate = Number(r.candidate_id) || null;
    let knownCandidateId: string | null = null;
    if (extCandidate) {
      const { data: prev } = await admin
        .from('job_board_applies')
        .select('candidate_id')
        .eq('account_id', acc.id)
        .eq('external_candidate_id', extCandidate)
        .not('candidate_id', 'is', null)
        .limit(1)
        .maybeSingle();
      knownCandidateId = (prev?.candidate_id as string | undefined) ?? null;
    }
    const { raw } = responseToCandidate(r);
    const saved = await saveCandidate(supabase, 'work_ua', raw, { knownCandidateId });
    if ('error' in saved) {
      failed.push(`відгук «${r.fio || r.id}» не імпортовано: ${saved.error}`);
      continue; // повторимо під час щоденної перевірки
    }
    await storeResponseFile(supabase, creds, saved.candidateId, r).catch((e) => {
      if (e instanceof WorkuaError && (e.kind === 'auth' || e.kind === 'blocked')) throw e;
      console.error('work.ua response file', acc.id, r.id, e instanceof Error ? e.message : e);
    });
    const applicationId = vacancyId ? await attach(supabase, vacancyId, saved.candidateId) : null;
    await admin.from('job_board_applies').insert({
      account_id: acc.id,
      external_id: r.id,
      external_vacancy_id: jobId,
      external_candidate_id: extCandidate,
      kind: kindOf(r),
      workspace_id: acc.workspace_id,
      candidate_id: saved.candidateId,
      application_id: applicationId,
    });
    imported++;
    if (applicationId) attached++;
    budget.left--;
  }

  // Позначка, що перша синхронізація відбулась (далі — лише вікно останніх днів)
  const maxFetched = ids.length ? Math.max(...ids) : 0;
  if (firstSync || maxFetched > (Number(acc.cursor_id) || 0))
    await admin
      .from('job_board_accounts')
      .update({ cursor_id: Math.max(maxFetched, Number(acc.cursor_id) || 0, 1), recheck_at: new Date().toISOString() })
      .eq('id', acc.id);
  return { imported, attached, failed };
}

// Синхронізація всіх кабінетів поточного простору.
// force=false — лише якщо з минулого разу минуло SYNC_EVERY_MIN хвилин (і не запущено паралельно).
export async function syncJobBoards(supabase: Supa, workspaceId: string, opts: { force?: boolean; accountId?: string } = {}): Promise<SyncResult> {
  const admin = createAdminClient();
  let q = admin
    .from('job_board_accounts')
    .select(
      'id, workspace_id, provider, status, label, login, password_encrypted, token_encrypted, token_expires_at, last_sync_at, imported_total, cursor_id, recheck_at, quota_at',
    )
    .eq('workspace_id', workspaceId);
  if (opts.accountId) q = q.eq('id', opts.accountId);
  const { data } = await q;
  const result: SyncResult = { imported: 0, attached: 0, errors: [], skipped: true };
  const budget = { left: MAX_IMPORTS_PER_RUN };
  const threshold = new Date(Date.now() - SYNC_EVERY_MIN * 60_000).toISOString();

  for (const acc of (data ?? []) as Account[]) {
    // Work.ua: невірний пароль або блокування — не пробуємо, доки адміністратор не оновить пароль
    if (acc.provider === 'work_ua' && (acc.status === 'auth_error' || acc.status === 'blocked')) continue;
    // «Займаємо» кабінет: одночасно його синхронізує лише один запит
    let claim = admin.from('job_board_accounts').update({ last_sync_at: new Date().toISOString() }).eq('id', acc.id);
    if (!opts.force) claim = claim.or(`last_sync_at.is.null,last_sync_at.lt.${threshold}`);
    const { data: claimed } = await claim.select('id');
    if (!claimed?.length) continue;
    result.skipped = false;
    try {
      const r = acc.provider === 'work_ua' ? await syncWorkua(supabase, acc, budget) : await syncRobota(supabase, acc, budget);
      result.imported += r.imported;
      result.attached += r.attached;
      result.errors.push(...r.failed.slice(0, 3).map((f) => `${acc.label}: ${f}`));
      await admin
        .from('job_board_accounts')
        .update({ status: 'active', last_error: r.failed[0]?.slice(0, 500) ?? null, imported_total: acc.imported_total + r.imported })
        .eq('id', acc.id);
    } catch (e) {
      const known = e instanceof RobotaError || e instanceof WorkuaError;
      const message = known ? (e as Error).message : 'Неочікувана помилка синхронізації';
      if (!known) console.error('job board sync', acc.id, e);
      result.errors.push(`${acc.label}: ${message}`);
      const status = e instanceof WorkuaError && e.kind === 'auth' ? 'auth_error' : e instanceof WorkuaError && e.kind === 'blocked' ? 'blocked' : 'error';
      await admin
        .from('job_board_accounts')
        .update({ status, last_error: message.slice(0, 500), ...(e instanceof RobotaError && e.authFailed ? { token_encrypted: null } : {}) })
        .eq('id', acc.id);
    }
  }
  return result;
}
