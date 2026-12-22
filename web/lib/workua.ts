import 'server-only';

// ---------------------------------------------------------------------
// Офіційне API Work.ua для роботодавців (https://api.work.ua/).
// Вхід — HTTP Basic: email і пароль користувача компанії на Work.ua, у кожному запиті.
// Важливо: після 10 невдалих входів Work.ua блокує доступ на добу, і кожна нова невдала
// спроба продовжує блок — тому при 401 CRM зупиняє кабінет до введення нового пароля.
// Ліміт — 50 запитів на секунду (інакше IP блокується на 1 хвилину, код 429).
// ---------------------------------------------------------------------
const API_URL = 'https://api.work.ua';
const TIMEOUT = 30000;
export const RESPONSES_LIMIT = 50;
const JOBS_LIMIT = 100;

export type WorkuaErrorKind = 'auth' | 'blocked' | 'rate' | 'temporary' | 'other';

export class WorkuaError extends Error {
  constructor(
    message: string,
    readonly kind: WorkuaErrorKind = 'other',
  ) {
    super(message);
  }
}

export type WorkuaCreds = { login: string; password: string };

export type WorkuaJob = {
  id: number;
  name: string;
  active: boolean;
  blocked: boolean;
  dateExpire: string | null;
  region: number | null;
};

export type WorkuaResponse = {
  id: number;
  job_id?: number | null;
  candidate_id?: number | null;
  date?: string | null;
  fio?: string | null;
  from_type?: string | null;
  birth_date?: string | null;
  email?: string | null;
  phone?: string | null;
  photo?: string | null;
  type?: string | null;
  with_file?: number | string | null;
  text?: string | null;
  cover?: string | null;
};

export type WorkuaQuota = {
  publications: { id: string; total: number }[];
  contacts: { region: string | null; in_stock: number; expire_date: string | null }[];
};

const headers = (c: WorkuaCreds, extra: Record<string, string> = {}) => ({
  Authorization: `Basic ${Buffer.from(`${c.login}:${c.password}`, 'utf8').toString('base64')}`,
  // Work.ua просить назву компанії і контактний email — щоб попередити, перш ніж блокувати
  'User-Agent': `KAN-CRM (${c.login})`,
  'X-Locale': 'uk_UA',
  Accept: 'application/json',
  ...extra,
});

// Зрозуміле пояснення для коду відповіді (без пароля)
export function describeStatus(status: number): WorkuaError | null {
  if (status === 401)
    return new WorkuaError(
      'Work.ua не прийняв логін або пароль. CRM зупинила цей кабінет, щоб Work.ua не заблокував вхід на добу: перевірте пароль на сайті й введіть його тут знову',
      'auth',
    );
  if (status === 403) return new WorkuaError('Work.ua заблокував компанію — зверніться до свого менеджера Work.ua', 'blocked');
  if (status === 429)
    return new WorkuaError('Work.ua тимчасово обмежив запити (забагато запитів або спроб входу). CRM спробує пізніше', 'rate');
  if (status >= 500) return new WorkuaError(`Work.ua тимчасово не відповідає (код ${status}). CRM спробує пізніше`, 'temporary');
  return null;
}

async function request(c: WorkuaCreds, path: string, init: RequestInit = {}, timeout = TIMEOUT): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, {
      ...init,
      headers: { ...headers(c), ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(timeout),
      cache: 'no-store',
    });
  } catch {
    throw new WorkuaError('Work.ua не відповідає — спробуємо пізніше', 'temporary');
  }
}

// GET з JSON-відповіддю; 404 у Work.ua означає «даних немає» — повертаємо null
async function getJson(c: WorkuaCreds, path: string, timeout = TIMEOUT): Promise<unknown> {
  const res = await request(c, path, {}, timeout);
  const known = describeStatus(res.status);
  if (known) throw known;
  if (res.status === 404) return null;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* не JSON */
  }
  if (!res.ok) throw new WorkuaError(`Work.ua відповів помилкою (код ${res.status})${errorText(data)}`);
  return data;
}

function errorText(data: unknown): string {
  const errors = (data as { errors?: { message?: string }[] } | null)?.errors;
  const msg = Array.isArray(errors) ? errors.map((e) => e?.message).filter(Boolean).join('; ') : '';
  return msg ? `: ${msg.slice(0, 200)}` : '';
}

const items = (data: unknown): Record<string, unknown>[] => {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  const v = (data as { items?: unknown } | null)?.items;
  return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
};

const num = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Перевірка входу: 200 або 404 («вакансій немає») — вхід правильний
export async function workuaCheck(c: WorkuaCreds): Promise<void> {
  await getJson(c, `/jobs/my?page=1&limit=10`);
}

// Вакансії компанії (з all=1 — усіх користувачів, якщо вхід адміністратора компанії)
export async function workuaJobs(c: WorkuaCreds, maxPages = 10): Promise<WorkuaJob[]> {
  const all: WorkuaJob[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await getJson(c, `/jobs/my?all=1&page=${page}&limit=${JOBS_LIMIT}`);
    const list = items(data);
    for (const v of list) {
      const id = num(v.id);
      if (!id) continue;
      all.push({
        id,
        name: String(v.name ?? '').trim(),
        active: Number(v.active) === 1,
        blocked: Number(v.blocked) === 1,
        dateExpire: typeof v.date_expire === 'string' ? v.date_expire : null,
        region: num(v.region),
      });
    }
    const last = Number((data as { pagination?: { last_page?: unknown } } | null)?.pagination?.last_page);
    if (!list.length || (Number.isFinite(last) ? page >= last : list.length < JOBS_LIMIT)) break;
  }
  return all;
}

// Назви міст за id (довідник town)
export async function workuaTowns(c: WorkuaCreds): Promise<Map<number, string>> {
  const data = await getJson(c, '/dictionaries/town');
  const list = Array.isArray(data) ? data : Array.isArray((data as { town?: unknown })?.town) ? (data as { town: unknown[] }).town : items(data);
  const map = new Map<number, string>();
  for (const t of list as Record<string, unknown>[]) {
    const id = num(t?.id);
    const name = String(t?.name_ua ?? t?.name ?? '').trim();
    if (id && name) map.set(id, name);
  }
  return map;
}

export type ResponsesQuery = { lastId?: number | null; beforeId?: number | null; sort?: 0 | 1; types?: string[] };

// Відгуки всіх вакансій компанії (у кожному є job_id). 404 — відгуків немає.
export async function workuaResponses(c: WorkuaCreds, q: ResponsesQuery = {}): Promise<WorkuaResponse[]> {
  const p = new URLSearchParams({ limit: String(RESPONSES_LIMIT) });
  if (q.lastId) p.set('last_id', String(q.lastId));
  if (q.beforeId) p.set('before_id', String(q.beforeId));
  if (q.sort !== undefined) p.set('sort', String(q.sort));
  for (const t of q.types ?? []) p.append('from_type[]', t);
  const data = await getJson(c, `/jobs/responses?${p.toString()}`);
  return items(data)
    .map((r) => ({ ...r, id: Number(r.id) }) as WorkuaResponse)
    .filter((r) => Number.isSafeInteger(r.id) && r.id > 0);
}

// Залишки публікацій і відкриттів контактів
export async function workuaQuota(c: WorkuaCreds): Promise<WorkuaQuota> {
  const [pubs, contacts] = await Promise.all([getJson(c, '/available-publications'), getJson(c, '/contacts/quota')]);
  return {
    publications: (Array.isArray(pubs) ? pubs : items(pubs))
      .map((p) => ({ id: String((p as Record<string, unknown>).id ?? ''), total: Number((p as Record<string, unknown>).total) || 0 }))
      .filter((p) => p.id),
    contacts: (Array.isArray(contacts) ? contacts : items(contacts)).map((x) => {
      const o = x as Record<string, unknown>;
      return {
        region: typeof o.region === 'string' && o.region ? o.region : null,
        in_stock: Number(o.in_stock) || 0,
        expire_date: typeof o.expire_date === 'string' ? o.expire_date : null,
      };
    }),
  };
}

// Ім'я файлу з Content-Disposition (filename*=UTF-8''… або filename="…")
export function dispositionName(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* далі звичайне ім'я */
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : null;
}

// Файл, прикріплений до відгуку. Work.ua повертає 302 на тимчасове посилання (діє 5 хвилин) —
// одразу завантажуємо байти; саме посилання не зберігаємо. null — файлу немає.
export async function workuaResponseFile(
  c: WorkuaCreds,
  jobId: number,
  responseId: number,
): Promise<{ name: string; bytes: Buffer; mime: string | null } | null> {
  const res = await request(c, `/response_files/${jobId}/${responseId}`, { redirect: 'manual' });
  const known = describeStatus(res.status);
  if (known) throw known;
  if (res.status === 404 || res.status === 400) return null;
  let fileRes = res;
  if (res.status >= 300 && res.status < 400) {
    const location = res.headers.get('location');
    if (!location || !/^https:\/\//i.test(location)) return null;
    try {
      // Підписане посилання на сховище — без нашого пароля
      fileRes = await fetch(location, { signal: AbortSignal.timeout(TIMEOUT), cache: 'no-store' });
    } catch {
      throw new WorkuaError('Не вдалося завантажити файл відгуку з Work.ua', 'temporary');
    }
  }
  if (!fileRes.ok) return null;
  const bytes = Buffer.from(await fileRes.arrayBuffer());
  if (!bytes.length) return null;
  const name = dispositionName(fileRes.headers.get('content-disposition')) ?? `resume-${responseId}`;
  return { name, bytes, mime: fileRes.headers.get('content-type') };
}

// Публічна сторінка вакансії на Work.ua
export function jobUrl(jobId: number | null | undefined): string | null {
  return jobId ? `https://www.work.ua/jobs/${jobId}/` : null;
}

const plain = (html: string | null | undefined) =>
  (html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|li|h\d|div)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

export const KIND_LABEL: Record<string, string> = {
  send: 'відгук на вакансію',
  phonecall: 'відкрив телефон у вакансії',
  messenger: 'написав у чат Work.ua',
};

// Дані відгуку → поля картки кандидата (рядки — як з форми)
export function responseToCandidate(r: WorkuaResponse) {
  const phone = (r.phone ?? '').replace(/[^+\d\s()-]/g, '').trim();
  const email = (r.email ?? '').trim();
  const fio = (r.fio ?? '').replace(/\s+/g, ' ').trim();
  const confidential = !fio;
  const easy = r.type === 'easy';
  const cover = plain(r.cover);
  const text = plain(r.text);
  const notes = [
    confidential ? 'Конфіденційне резюме: ім’я кандидат приховав, заповніть вручну.' : null,
    easy ? 'Відгук без резюме.' : null,
    r.from_type && r.from_type !== 'send' ? `Кандидат ${KIND_LABEL[r.from_type] ?? r.from_type}.` : null,
  ].filter(Boolean);
  const summary = [
    notes.join(' ') || null,
    cover ? `Супровідний лист:\n${cover}` : null,
    text && r.type === 'resume' ? `Резюме з Work.ua:\n${text}` : null,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 5000);
  return {
    raw: {
      full_name: fio.slice(0, 200) || 'Конфіденційне резюме (Work.ua)',
      phone: phone.slice(0, 32),
      email: email.slice(0, 200),
      city: '',
      linkedin_url: '',
      current_position: '',
      experience_years: '',
      desired_salary: '',
      salary_currency: 'UAH',
      available_from: '',
      skills: '',
      summary,
    } as Record<string, string>,
    // Текст резюме (з сайту або з файлу) — для пошуку по базі
    resumeText: text || null,
    confidential,
  };
}

export type WorkuaLatest = { id: number; jobId: number | null; date: string | null; fio: string; kind: string };

export type WorkuaDiagnosis = {
  jobsOwn: number;
  jobsCompany: number;
  responses: Record<string, number>;
  order: Record<string, string>;
  shape: string;
  latest: WorkuaLatest[];
};

// Відгуки одного виду до найновішого, незалежно від того, в якому порядку Work.ua їх віддає.
// За документацією без sort список іде від нових до старих, але кабінет КАН Девелопмент
// на першій сторінці віддав найстаріші (жовтень–листопад), тож порядок визначаємо за номерами:
// - від нових до старих — гортаємо назад через before_id, доки не дійдемо до `sinceMs` або `afterId`;
// - від старих до нових — гортаємо вперед через last_id до кінця списку.
export type TypeWalk = { list: WorkuaResponse[]; order: 'newest-first' | 'oldest-first' | 'single'; pages: number; complete: boolean };

export async function workuaResponsesOfType(
  c: WorkuaCreds,
  type: string,
  opts: { afterId?: number | null; sinceMs?: number | null; maxPages: number },
): Promise<TypeWalk> {
  const tag = (l: WorkuaResponse[]) => l.map((r) => ({ ...r, from_type: r.from_type || type }));
  const time = (r: WorkuaResponse) => Date.parse(r.date ?? '') || Date.now();
  let page = await workuaResponses(c, { types: [type], lastId: opts.afterId ?? null });
  let pages = 1;
  const out = tag(page);
  if (page.length < 2) return { list: out, order: 'single', pages, complete: true };
  const newestFirst = page[0].id > page[page.length - 1].id;
  if (newestFirst) {
    while (page.length >= RESPONSES_LIMIT && pages < opts.maxPages) {
      const oldest = Math.min(...page.map((r) => r.id));
      if (opts.sinceMs && Math.min(...page.map(time)) < opts.sinceMs) break;
      if (opts.afterId && oldest <= opts.afterId) break;
      page = await workuaResponses(c, { types: [type], beforeId: oldest });
      pages++;
      if (!page.length || Math.min(...page.map((r) => r.id)) >= oldest) break;
      out.push(...tag(page));
    }
    return { list: out, order: 'newest-first', pages, complete: true };
  }
  let complete = true;
  while (page.length >= RESPONSES_LIMIT) {
    if (pages >= opts.maxPages) {
      complete = false;
      break;
    }
    const newest = Math.max(...page.map((r) => r.id));
    page = await workuaResponses(c, { types: [type], lastId: newest });
    pages++;
    if (!page.length || Math.max(...page.map((r) => r.id)) <= newest) break;
    out.push(...tag(page));
  }
  return { list: out, order: 'oldest-first', pages, complete };
}

// Діагностика кабінету без персональних даних: скільки вакансій і відгуків бачить цей вхід
export async function workuaDiagnose(c: WorkuaCreds): Promise<WorkuaDiagnosis> {
  const count = (d: unknown) => {
    const total = Number((d as { pagination?: { total?: unknown } } | null)?.pagination?.total);
    return Number.isFinite(total) && total > 0 ? total : items(d).length;
  };
  const own = await getJson(c, '/jobs/my?page=1&limit=100');
  const company = await getJson(c, '/jobs/my?all=1&page=1&limit=100');
  const responses: Record<string, number> = {};
  const latest: WorkuaLatest[] = [];
  let shape = '';
  const order: Record<string, string> = {};
  for (const t of ['send', 'phonecall', 'messenger']) {
    const d = await getJson(c, `/jobs/responses?limit=50&from_type[]=${t}`);
    if (!shape && d !== null) shape = Array.isArray(d) ? 'масив' : `ключі: ${Object.keys(d as object).slice(0, 6).join(', ')}`;
    // До найновішого відгуку цього виду, хоч би в якому порядку їх віддає Work.ua
    const walk = await workuaResponsesOfType(c, t, { maxPages: 20 });
    responses[t] = walk.list.length;
    order[t] = `${walk.order === 'oldest-first' ? 'від старих до нових' : walk.order === 'newest-first' ? 'від нових до старих' : '—'}, сторінок ${walk.pages}${walk.complete ? '' : '+'}`;
    const newestTen = [...walk.list].sort((a, b) => (Date.parse(b.date ?? '') || 0) - (Date.parse(a.date ?? '') || 0)).slice(0, 10);
    for (const r of newestTen) {
      latest.push({
        id: r.id,
        jobId: num(r.job_id),
        date: typeof r.date === 'string' ? r.date : null,
        fio: String(r.fio ?? '').trim(),
        kind: r.from_type || t,
      });
    }
  }
  latest.sort((a, b) => (Date.parse(b.date ?? '') || 0) - (Date.parse(a.date ?? '') || 0));
  return { jobsOwn: count(own), jobsCompany: count(company), responses, order, shape: shape || 'порожньо (404)', latest: latest.slice(0, 15) };
}

// Глибша перевірка, звідки Work.ua віддає свіжі відгуки (без персональних даних, лише дати і кількості).
// Кожен запит — окремий крок: якщо один не відповів, видно, який саме, а решта виконуються.
export type ProbeStep = { label: string; ok: boolean; info: string; ms: number };

const maxDate = (list: Record<string, unknown>[], ...fields: string[]): string | null => {
  let best: string | null = null;
  for (const r of list) {
    for (const f of fields.length ? fields : ['date']) {
      const v = typeof r[f] === 'string' ? (r[f] as string) : null;
      if (v && Number.isFinite(Date.parse(v)) && (!best || Date.parse(v) > Date.parse(best))) best = v;
    }
  }
  return best;
};

const shortDate = (v: string | null) =>
  v ? new Date(v).toLocaleString('uk-UA', { timeZone: 'Europe/Kyiv', dateStyle: 'short', timeStyle: 'short' }) : 'немає';

const PROBE_TIMEOUT = 15000;
const PROBE_BUDGET = 45000;

export async function workuaProbe(c: WorkuaCreds, extraJobIds: number[] = []): Promise<ProbeStep[]> {
  const started = Date.now();
  const steps: ProbeStep[] = [];
  async function step(label: string, path: string, describe: (data: unknown) => string): Promise<unknown> {
    if (Date.now() - started > PROBE_BUDGET) {
      steps.push({ label, ok: false, info: 'пропущено — перевірка й так триває задовго', ms: 0 });
      return null;
    }
    const t = Date.now();
    try {
      const data = await getJson(c, path, PROBE_TIMEOUT);
      steps.push({ label, ok: true, info: data === null ? 'порожньо (404)' : describe(data), ms: Date.now() - t });
      return data;
    } catch (e) {
      const ms = Date.now() - t;
      const msg = e instanceof WorkuaError && e.kind === 'temporary' && ms >= PROBE_TIMEOUT - 500 ? `немає відповіді за ${Math.round(ms / 1000)} с` : e instanceof Error ? e.message : 'помилка';
      steps.push({ label, ok: false, info: msg, ms });
      return null;
    }
  }
  const resp = (d: unknown) => {
    const list = items(d);
    const first = list.length ? shortDate(typeof list[0].date === 'string' ? (list[0].date as string) : null) : '—';
    return `${list.length} шт., найновіший ${shortDate(maxDate(list))}, перший у списку ${first}`;
  };
  const cands = (d: unknown) => {
    const list = items(d);
    const total = Number((d as { pagination?: { total?: unknown } } | null)?.pagination?.total);
    return `${Number.isFinite(total) ? total : list.length} шт., остання активність ${shortDate(maxDate(list, 'updated_datetime', 'created_datetime'))}`;
  };

  await step('Загальний список відгуків, без сортування', '/jobs/responses?limit=50', resp);
  await step('Загальний список відгуків, sort=1', '/jobs/responses?limit=50&sort=1', resp);
  await step('Кандидати нового кабінету Work.ua (/candidates)', '/candidates?page=1', cands);

  const jobsData = await step('Активні вакансії компанії', '/jobs/my?all=1&active=1&page=1&limit=100', (d) => `${items(d).length} шт.`);
  const names = new Map<number, string>();
  const active = items(jobsData)
    .map((j) => ({ id: num(j.id), name: String(j.name ?? '').trim(), date: typeof j.date === 'string' ? j.date : null }))
    .filter((j): j is { id: number; name: string; date: string | null } => !!j.id);
  for (const j of active) names.set(j.id, j.name);
  const newest = active.sort((a, b) => (Date.parse(b.date ?? '') || 0) - (Date.parse(a.date ?? '') || 0)).map((j) => j.id);
  const ids = [...new Set([...extraJobIds, ...newest.slice(0, 3)])].slice(0, 5);
  for (const id of ids) {
    const name = names.get(id) ?? `№${id}`;
    await step(`«${name}»: відгуки вакансії`, `/jobs/${id}/responses?limit=50&from_type[]=send&from_type[]=phonecall&from_type[]=messenger`, resp);
    await step(`«${name}»: кандидати вакансії в новому кабінеті`, `/candidates?job_id=${id}&page=1`, cands);
  }
  return steps;
}
