import 'server-only';
import { RESUME_TYPES } from '@/lib/validation';
import { dispositionName } from '@/lib/workua';

// ---------------------------------------------------------------------
// Офіційне API для роботодавців robota.ua (employer-api.robota.ua).
// Вхід — логін і пароль кабінету роботодавця, далі токен (діє близько доби).
// ---------------------------------------------------------------------
const AUTH_URL = 'https://auth-api.robota.ua';
const API_URL = 'https://employer-api.robota.ua';
const TIMEOUT = 15000;
const FILE_TIMEOUT = 30000;
export const PAGE_SIZE = 20;

export class RobotaError extends Error {
  constructor(message: string, readonly authFailed = false) {
    super(message);
  }
}

export type RobotaVacancy = { id: number; name: string; state: string | null; city: string | null };
export type RobotaFile = { name: string; ext: string; bytes: Buffer };

export type RobotaApply = {
  id: number;
  resumeId?: number | null;
  name?: string | null;
  eMail?: string | null;
  email?: string | null;
  phone?: string | null;
  phones?: { value?: string | null }[] | null;
  contacts?: { phones?: { value?: string | null }[] | null; emails?: { value?: string | null }[] | null } | null;
  speciality?: string | null;
  cityId?: number | null;
  cityName?: string | null;
  resumeType?: string | number | null;
  resumeFile?: { summary?: string | null } | null; // резюме-файлом із профілю пошукача
  salary?: number | null;
  skillsSummary?: string | null;
  experiences?: { position?: string | null; company?: string | null; description?: string | null; dateFrom?: string | null; dateTo?: string | null }[] | null;
  fileName?: string | null;
};

async function call<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT), cache: 'no-store' });
  } catch {
    throw new RobotaError('robota.ua не відповідає — спробуємо пізніше');
  }
  if (res.status === 401 || res.status === 403) throw new RobotaError('robota.ua не прийняв вхід — перевірте логін і пароль кабінету', true);
  if (res.status === 204) return undefined as T;
  if (!res.ok) throw new RobotaError(`robota.ua відповів помилкою (HTTP ${res.status})`);
  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

function findToken(data: unknown, depth = 0): string | null {
  if (typeof data === 'string') {
    const t = data.trim().replace(/^"|"$/g, '');
    return /^[\w-]+\.[\w-]+\.[\w-]+$/.test(t) || (t.length >= 20 && !/\s/.test(t) && !t.startsWith('<')) ? t : null;
  }
  if (!data || typeof data !== 'object' || depth > 2) return null;
  const o = data as Record<string, unknown>;
  for (const k of ['token', 'access_token', 'accessToken', 'jwt', 'Token']) {
    if (typeof o[k] === 'string') return findToken(o[k], depth + 1);
  }
  for (const k of ['data', 'result']) {
    const t = findToken(o[k], depth + 1);
    if (t) return t;
  }
  return null;
}

// Пояснення з відповіді: { message } або { "model.Password": ["…"] }
function loginMessage(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const o = data as Record<string, unknown>;
  const direct = o.message ?? o.error ?? o.detail ?? o.title;
  const first = Object.values((o.errors as object | undefined) ?? o).find((v) => Array.isArray(v) && typeof v[0] === 'string') as string[] | undefined;
  return String((typeof direct === 'string' && direct) || first?.[0] || '').slice(0, 150);
}

export async function robotaLogin(login: string, password: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(`${AUTH_URL}/Login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/plain, */*' },
      body: JSON.stringify({ username: login, password, remember: true }),
      signal: AbortSignal.timeout(TIMEOUT),
      cache: 'no-store',
    });
  } catch {
    throw new RobotaError('robota.ua не відповідає — спробуйте за хвилину');
  }
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* відповідь не JSON */
  }
  const token = res.ok ? findToken(data) : null;
  if (token) return token;

  // Діагностика в журнал сервера (без пароля і без токена)
  const shape = data && typeof data === 'object' ? `keys: ${Object.keys(data as object).join(',')}` : `text: ${text.slice(0, 120)}`;
  console.error('robota.ua login failed', res.status, shape);
  const serverMsg = loginMessage(data);
  if (res.status === 400 || res.status === 401)
    throw new RobotaError(`robota.ua не прийняв логін або пароль (код ${res.status}${serverMsg ? `: ${serverMsg}` : ''})`, true);
  if (res.status === 403 || res.status === 429) {
    // 403 буває двох різних видів: захист Cloudflare не пустив сервер CRM (сторінка HTML)
    // або сам robota.ua відмовив цьому користувачу. Код запиту — для підтримки robota.ua.
    const ray = res.headers.get('cf-ray');
    const trace = res.headers.get('x-trace-id');
    const ref = [trace ? `trace ${trace}` : null, ray ? `cf-ray ${ray}` : null].filter(Boolean).join(', ');
    const tail = `(код ${res.status}${serverMsg ? `: ${serverMsg}` : ''}${ref ? `; ${ref}` : ''})`;
    if (res.status === 429) throw new RobotaError(`robota.ua тимчасово обмежив кількість спроб входу — спробуйте за кілька хвилин ${tail}`);
    if (res.headers.has('cf-mitigated') || (!trace && /html/i.test(res.headers.get('content-type') ?? '')))
      throw new RobotaError(`Захист сайту robota.ua не пропустив сервер CRM — надішліть цей текст менеджеру robota.ua ${tail}`);
    throw new RobotaError(`robota.ua відмовив у вході цьому користувачу — перевірте, чи це акаунт роботодавця і чи він активний ${tail}`);
  }
  if (!res.ok) throw new RobotaError(`robota.ua відповів помилкою (код ${res.status}${serverMsg ? `: ${serverMsg}` : ''})`);
  throw new RobotaError(`robota.ua відповів, але без ключа доступу (${shape.slice(0, 120)}). Надішліть цей текст розробнику`, true);
}

const auth = (token: string) => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });

function pickList(data: unknown, keys: string[]): unknown[] {
  if (Array.isArray(data)) return data;
  for (const k of keys) {
    const v = (data as Record<string, unknown> | null)?.[k];
    if (Array.isArray(v)) return v;
  }
  return [];
}

// Довідник міст (id → назва українською). Відкритий, змінюється рідко — тримаємо в пам'яті добу.
let cityCache: { at: number; map: Map<number, string> } | null = null;
export async function robotaCities(): Promise<Map<number, string>> {
  if (cityCache && Date.now() - cityCache.at < 864e5) return cityCache.map;
  const data = await call<unknown>(`${API_URL}/values/citylist`, { method: 'GET', headers: { Accept: 'application/json' } });
  const map = new Map<number, string>();
  for (const c of pickList(data, ['items', 'data']) as Record<string, unknown>[]) {
    const id = Number(c?.id);
    const name = String(c?.nameUkr ?? c?.name ?? '').trim();
    if (id > 0 && name) map.set(id, name);
  }
  if (map.size) cityCache = { at: Date.now(), map };
  return map;
}

export async function robotaVacancies(token: string, cities: Map<number, string> = new Map(), maxPages = 15): Promise<RobotaVacancy[]> {
  const all: RobotaVacancy[] = [];
  for (let page = 0; page < maxPages; page++) {
    const data = await call<unknown>(`${API_URL}/vacancy/list`, { method: 'POST', headers: auth(token), body: JSON.stringify({ page }) });
    const list = pickList(data, ['vacancies', 'items', 'data']) as Record<string, unknown>[];
    for (const v of list) {
      const id = Number(v.id ?? v.vacancyId);
      if (!Number.isFinite(id) || id <= 0) continue;
      all.push({
        id,
        name: String(v.name ?? v.title ?? v.vacancyName ?? '').trim(),
        state: (v.state ?? v.status ?? null) as string | null,
        city: ((v.cityName ?? v.city) as string | null | undefined) || cities.get(Number(v.cityId)) || null,
      });
    }
    if (list.length < PAGE_SIZE) break;
  }
  return all;
}

export async function robotaApplies(token: string, vacancyId: number, page: number): Promise<RobotaApply[]> {
  const data = await call<unknown>(`${API_URL}/apply/list`, {
    method: 'POST',
    headers: auth(token),
    body: JSON.stringify({
      vacancyId,
      folderId: 0,
      page,
      filter: '',
      candidateTypes: ['Application', 'ApplicationWithResume', 'ApplicationWithFile', 'VacancyInteraction'],
    }),
  });
  return (pickList(data, ['applies', 'items', 'data']) as RobotaApply[]).filter((a) => Number.isFinite(Number(a?.id)));
}

// Тип резюме для завантаження файлу. Без резюме (NoCvApply) і взаємодії — файлу немає.
export function applyFileType(a: RobotaApply): 'AttachedFile' | 'Notepad' | null {
  const t = String(a.resumeType ?? '');
  if (t === 'AttachedFile' || t === '1') return 'AttachedFile';
  if (t === 'Notepad' || t === '2') return 'Notepad';
  return !t && a.fileName ? 'AttachedFile' : null;
}

const extOf = (name: string) => (name.includes('.') ? name.split('.').pop()!.toLowerCase() : '');

// Формат за першими байтами: robota.ua віддає файли як application/octet-stream
function sniffExt(b: Buffer): string | null {
  const head = b.subarray(0, 8).toString('latin1');
  if (head.startsWith('%PDF')) return 'pdf';
  if (head.startsWith('{\\rtf')) return 'rtf';
  if (head.startsWith('PK\x03\x04')) return 'docx';
  if (head.startsWith('\xd0\xcf\x11\xe0')) return 'doc';
  if (head.startsWith('\xff\xd8\xff')) return 'jpg';
  if (head.startsWith('\x89PNG')) return 'png';
  return null;
}

// Файл резюме з відгуку. null — файлу немає або формат CRM не зберігає.
// Тимчасовий збій — помилка: відгук не позначаємо імпортованим і повторимо наступного разу.
export async function robotaApplyFile(token: string, a: RobotaApply): Promise<RobotaFile | null> {
  const type = applyFileType(a);
  if (!type) return null;
  let res: Response;
  let bytes: Buffer;
  try {
    res = await fetch(`${API_URL}/apply/getfile/${Number(a.id)}?resumeType=${type}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(FILE_TIMEOUT),
      cache: 'no-store',
    });
    bytes = Buffer.from(await res.arrayBuffer());
  } catch {
    throw new RobotaError('файл резюме не завантажився — спробуємо пізніше');
  }
  if (res.status === 401) throw new RobotaError('robota.ua не прийняв вхід — перевірте логін і пароль кабінету', true);
  if ([429, 502, 503, 504].includes(res.status)) throw new RobotaError(`файл резюме не завантажився (HTTP ${res.status}) — спробуємо пізніше`);
  if (!res.ok || !bytes.length || /json|html/i.test(res.headers.get('content-type') ?? '')) return null;

  const name = (dispositionName(res.headers.get('content-disposition')) || a.fileName || `resume-${a.id}`).replace(/[\\/]/g, '_').slice(-200);
  const named = extOf(name);
  const ext = sniffExt(bytes) ?? (named === 'txt' ? 'txt' : null);
  if (!ext) return null;
  const sameFormat = named in RESUME_TYPES && RESUME_TYPES[named] === RESUME_TYPES[ext];
  return { name: sameFormat ? name : `${name}.${ext}`, ext: sameFormat ? named : ext, bytes };
}

// Стан вакансії, за якою вже не варто перевіряти відгуки
export function inactiveState(state: string | null): boolean {
  return !!state && /closed|deleted|archiv/i.test(state);
}

const validDate = (v: string | null | undefined): string | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v ?? '');
  return m && m[1] !== '0001' ? `${m[1]}-${m[2]}-${m[3]}` : null;
};
const plain = (html: string | null | undefined) =>
  (html ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

export function resumeUrl(a: RobotaApply): string | null {
  return a.resumeId ? `https://robota.ua/candidates/${a.resumeId}` : null;
}

// Дані відгуку → поля картки кандидата (рядки — як з форми)
export function applyToCandidate(a: RobotaApply, opts: { cities?: Map<number, string>; fileSaved?: boolean } = {}) {
  const phone = ([...(a.phones ?? []), ...(a.contacts?.phones ?? [])].find((p) => p?.value)?.value ?? a.phone ?? '').replace(/[^+\d\s()-]/g, '').trim();
  const email = (a.eMail || a.email || a.contacts?.emails?.find((e) => e?.value)?.value || '').trim();
  const city = (a.cityName || opts.cities?.get(Number(a.cityId)) || '').trim();
  const experience = (a.experiences ?? [])
    .map((e) => ({
      position: (e.position ?? '').trim().slice(0, 200) || null,
      company: (e.company ?? '').trim().slice(0, 200) || null,
      start: validDate(e.dateFrom),
      end: validDate(e.dateTo),
      description: plain(e.description).slice(0, 4000) || null,
    }))
    .filter((e) => e.position || e.company);
  const months = experience.reduce((sum, e) => {
    if (!e.start) return sum;
    const from = new Date(e.start).getTime();
    const to = e.end ? new Date(e.end).getTime() : Date.now();
    return to > from ? sum + Math.round((to - from) / (30.44 * 864e5)) : sum;
  }, 0);
  const link = resumeUrl(a);
  const summary = [plain(a.skillsSummary), plain(a.resumeFile?.summary), link ? `Резюме на robota.ua: ${link}` : null, a.fileName && !opts.fileSaved ? `Кандидат прикріпив файл резюме «${a.fileName}» — він доступний у кабінеті robota.ua` : null]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 5000);
  return {
    raw: {
      full_name: (a.name ?? '').trim().slice(0, 200) || 'Без імені (robota.ua)',
      phone: phone.slice(0, 32),
      email: email.slice(0, 200),
      city: city.slice(0, 100),
      linkedin_url: '',
      current_position: (a.speciality ?? '').trim().slice(0, 200),
      experience_years: '',
      desired_salary: a.salary && a.salary > 0 ? String(a.salary) : '',
      salary_currency: 'UAH',
      available_from: '',
      skills: '',
      summary,
    } as Record<string, string>,
    experience,
    months: months > 0 ? months : null,
  };
}
