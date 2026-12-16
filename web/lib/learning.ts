// «Розвиток і комунікації»: заходи для розвитку HR і рекрутингу (спільне для сервера і браузера)
import { z } from 'zod';

export type LearningFormat = 'online' | 'offline' | 'hybrid';
export type LearningRegion = 'ua' | 'intl';
export type LearningKind = 'training' | 'career';
export type ItemType = 'event' | 'course' | 'research' | 'case' | 'template' | 'tool' | 'article';

export const ITEM_TYPE_LABELS: Record<ItemType, string> = {
  event: 'Захід',
  course: 'Курс',
  research: 'Дослідження',
  case: 'Кейс',
  template: 'Шаблон / чекліст',
  tool: 'Інструмент',
  article: 'Стаття / методика',
};
export const isMaterial = (t: ItemType) => t !== 'event' && t !== 'course';

// Тематичні напрями моніторингу (Анна, 14.12.2026)
export const LEARNING_TOPICS = [
  'Рекрутинг і сорсинг',
  'HR-менеджмент і культура',
  'Адаптація та онбординг',
  'AI і автоматизація HR',
  'HR-аналітика',
  'Бренд роботодавця',
  'Масовий рекрутинг і будівництво',
  'Студенти й молоді спеціалісти',
] as const;

export type LearningEvent = {
  id: string;
  title: string;
  provider: string | null;
  starts_on: string | null;
  ends_on: string | null;
  dates_text: string | null;
  format: LearningFormat;
  city: string | null;
  price: string | null;
  is_free: boolean | null;
  url: string | null;
  region: LearningRegion;
  kind: LearningKind;
  university_id: string | null;
  item_type: ItemType;
  published_on: string | null;
  value: string | null;
  topic: string | null;
  summary: string | null;
  origin: 'auto' | 'manual';
  created_by: string | null;
  found_at: string;
};

export const LEARNING_COLUMNS = 'id, title, provider, starts_on, ends_on, dates_text, format, city, price, is_free, url, region, kind, university_id, item_type, published_on, value, topic, summary, origin, created_by, found_at';

export const FORMAT_LABELS: Record<LearningFormat, string> = { online: 'Онлайн', offline: 'Офлайн', hybrid: 'Онлайн + офлайн' };
// Два підрозділи заходів у групі «Розвиток і комунікації»
export const KIND_INFO: Record<LearningKind, { title: string; path: string; description: string; provider: string; task: string }> = {
  training: {
    title: 'Навчання HR/Рекрутмент',
    path: '/learning',
    description: 'Конференції, курси, вебінари і тренінги для розвитку HR і рекрутингу. Відмітьте захід галочкою — він стане у ваш календар, а напередодні прийде нагадування.',
    provider: 'Хто надає навчання',
    task: 'Навчання',
  },
  career: {
    title: 'Кар’єрні заходи / Ярмарки вакансій',
    path: '/career-events',
    description: 'Дні кар’єри в університетах, ярмарки вакансій, зустрічі зі студентами і випускниками. Відмітьте захід галочкою — він стане у ваш календар, а напередодні прийде нагадування.',
    provider: 'Хто організовує',
    task: 'Кар’єрний захід',
  },
};
export const isKind = (v: string): v is LearningKind => v === 'training' || v === 'career';

export const REGION_LABELS: Record<LearningRegion, string> = { ua: 'Україна', intl: 'Світ' };

// Той самий ключ, що й у базі (learning_events.url_key): без http(s), www і кінцевих «/?#»
export function urlKey(url: string): string {
  return url.replace(/^https?:\/\/(www\.)?/, '').replace(/[/?#]+$/, '').toLowerCase();
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const opt = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const date = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v && DATE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null));

// Захід, який повернув автопошук (поля приходять від моделі — перевіряємо все)
export const foundEventSchema = z
  .object({
    title: z.string().trim().min(3).max(300),
    provider: opt(200),
    start_date: date,
    end_date: date,
    dates_text: opt(200),
    format: z.enum(['online', 'offline', 'hybrid']).catch('online'),
    city: opt(100),
    price: opt(100),
    is_free: z.boolean().nullish().transform((v) => v ?? null),
    url: z
      .string()
      .trim()
      .max(1000)
      .regex(/^https?:\/\/[^\s]+$/),
    region: z.enum(['ua', 'intl']).catch('ua'),
    topic: opt(100),
    summary: opt(1000),
    university: opt(300),
    item_type: z.enum(['event', 'course', 'research', 'case', 'template', 'tool', 'article']).catch('event'),
    published_date: date,
    value: opt(1000),
  })
  .transform((e) => ({
    title: e.title,
    provider: e.provider,
    starts_on: e.start_date,
    // кінець раніше початку — помилка моделі, лишаємо один день
    ends_on: e.end_date && e.start_date && e.end_date < e.start_date ? null : e.end_date,
    dates_text: e.dates_text,
    format: e.format,
    city: e.city,
    price: e.price,
    is_free: e.is_free,
    url: e.url,
    region: e.region,
    topic: e.topic,
    summary: e.summary,
    university: e.university,
    item_type: e.item_type,
    published_on: e.published_date,
    value: e.value,
  }));
export type FoundEvent = z.output<typeof foundEventSchema>;

// Відібрати нові заходи: правильні, ще не минулі, без повторів (за посиланням і за назвою + датою)
export function pickNewEvents(
  raw: unknown[],
  known: { title: string; url: string | null; starts_on: string | null }[],
  today: string,
): FoundEvent[] {
  const keys = new Set(known.flatMap((k) => (k.url ? [urlKey(k.url)] : [])));
  const titles = new Set(known.map((k) => `${k.title.trim().toLowerCase()}|${k.starts_on ?? ''}`));
  const out: FoundEvent[] = [];
  for (const r of raw) {
    const p = foundEventSchema.safeParse(r);
    if (!p.success) continue;
    const e = p.data;
    if ((e.ends_on ?? e.starts_on) && (e.ends_on ?? e.starts_on)! < today) continue;
    const k = urlKey(e.url);
    const t = `${e.title.toLowerCase()}|${e.starts_on ?? ''}`;
    if (keys.has(k) || titles.has(t)) continue;
    keys.add(k);
    titles.add(t);
    out.push(e);
  }
  return out;
}

const DAY_MONTH = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const utc = (d: string) => new Date(`${d}T00:00:00Z`);

// «12 січня 2027», «12–14 січня 2027», «30 січня – 2 лютого 2027» або текст із сайту («щочетверга»)
export function eventDates(e: Pick<LearningEvent, 'starts_on' | 'ends_on' | 'dates_text'> & { published_on?: string | null }): string {
  if (!e.starts_on && e.published_on) return `опубліковано ${DAY_MONTH_YEAR.format(utc(e.published_on))}`;
  if (!e.starts_on) return e.dates_text ?? 'Дату уточнюйте';
  if (!e.ends_on || e.ends_on === e.starts_on) return DAY_MONTH_YEAR.format(utc(e.starts_on));
  const [y1, m1] = e.starts_on.split('-');
  const [y2, m2] = e.ends_on.split('-');
  if (y1 === y2 && m1 === m2) return `${Number(e.starts_on.slice(8))}–${DAY_MONTH_YEAR.format(utc(e.ends_on))}`;
  if (y1 === y2) return `${DAY_MONTH.format(utc(e.starts_on))} – ${DAY_MONTH_YEAR.format(utc(e.ends_on))}`;
  return `${DAY_MONTH_YEAR.format(utc(e.starts_on))} – ${DAY_MONTH_YEAR.format(utc(e.ends_on))}`;
}

// Минулий: захід уже закінчився; матеріал (без дат заходу) опубліковано понад 60 днів тому
export function isPast(e: Pick<LearningEvent, 'starts_on' | 'ends_on'> & { published_on?: string | null }, today: string): boolean {
  const last = e.ends_on ?? e.starts_on;
  if (last) return last < today;
  if (!e.published_on) return false;
  const cut = new Date(Date.parse(`${today}T00:00:00Z`) - 60 * 86400_000).toISOString().slice(0, 10);
  return e.published_on < cut;
}

export function priceLabel(e: Pick<LearningEvent, 'price' | 'is_free'>): string {
  if (e.price) return e.price;
  if (e.is_free) return 'Безкоштовно';
  return 'Уточнюйте';
}

// Текст задачі в «Моїх задачах» / «Календарі задач»
export function taskBody(e: Pick<LearningEvent, 'title' | 'provider' | 'starts_on' | 'ends_on' | 'dates_text' | 'format' | 'city' | 'url'> & { kind?: LearningKind }): string {
  const fmt = FORMAT_LABELS[e.format].toLowerCase();
  const where = e.format !== 'online' && e.city ? `${fmt}, ${e.city}` : fmt;
  const parts = [`${KIND_INFO[e.kind ?? 'training'].task}: ${e.title}`, e.provider ? `(${e.provider})` : '', `— ${eventDates(e)}, ${where}.`, e.url ?? ''];
  return parts.filter(Boolean).join(' ').slice(0, 2000);
}

// Знайти вуз за назвою, яку повернув автопошук (повна назва або скорочення, без регістру)
export function matchUniversity(text: string | null, unis: { id: string; name: string; short_name: string | null }[]): string | null {
  if (!text) return null;
  const t = text.toLowerCase();
  const hit = unis.find((u) => t.includes(u.name.toLowerCase()) || (u.short_name && u.short_name.length >= 3 && new RegExp(`(^|[^\\p{L}])${u.short_name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(t)));
  return hit?.id ?? null;
}

// День, на який захід ставиться в календар: дата початку; якщо вже почався — сьогодні
export function calendarDay(e: Pick<LearningEvent, 'starts_on' | 'ends_on'>, today: string): string | null {
  if (!e.starts_on) return null;
  if (e.starts_on < today && (e.ends_on ?? e.starts_on) >= today) return today;
  return e.starts_on;
}

// ---- Матеріали до курсів і заходів ----
export type LearningMaterial = {
  id: string;
  event_id: string | null;
  project_id: string | null;
  title: string;
  url: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size: number | null;
  mime_type: string | null;
  note: string | null;
  created_by: string | null;
  created_at: string;
};
export const MATERIAL_COLUMNS = 'id, event_id, project_id, title, url, file_path, file_name, file_size, mime_type, note, created_by, created_at';
export const MATERIAL_MAX_BYTES = 20 * 1024 * 1024;
export const MATERIAL_MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  csv: 'text/csv',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  zip: 'application/zip',
};
export const MATERIAL_ACCEPT = Object.keys(MATERIAL_MIME)
  .map((e) => `.${e}`)
  .join(',');

// Тип файлу визначаємо за розширенням (браузери по-різному називають тип Office-файлів)
export function materialMime(fileName: string): string | null {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  return MATERIAL_MIME[ext] ?? null;
}

// Безпечне ім'я для сховища: латиниця/цифри, решта — «_», зі збереженням розширення
export function storageName(fileName: string): string {
  const ext = (fileName.toLowerCase().split('.').pop() ?? '').replace(/[^a-z0-9]/g, '');
  const base = fileName
    .replace(/\.[^.]*$/, '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60);
  return `${base || 'file'}${ext ? `.${ext}` : ''}`;
}

export function fileSizeLabel(bytes: number | null): string {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`;
}

// ---- План на пів року ----
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10);

// Перші дні місяців плану: поточний і ще count-1 наперед
export function planMonths(today: string, count = 6): string[] {
  const [y, m] = today.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 + i, 1));
    return d.toISOString().slice(0, 10);
  });
}

// Клітинки календаря місяця (тиждень з понеділка): null — порожні клітинки до 1-го числа
export function monthCells(monthStart: string): (string | null)[] {
  const d = new Date(`${monthStart}T00:00:00Z`);
  const lead = (d.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => addDays(monthStart, i))];
}

// Чи йде захід у цей день (від початку до кінця включно)
export function coversDay(e: Pick<LearningEvent, 'starts_on' | 'ends_on'>, day: string): boolean {
  if (!e.starts_on) return false;
  return e.starts_on <= day && day <= (e.ends_on ?? e.starts_on);
}

// Чи потрапляє захід у місяць (хоч одним днем)
export function inMonth(e: Pick<LearningEvent, 'starts_on' | 'ends_on'>, monthStart: string): boolean {
  if (!e.starts_on) return false;
  const d = new Date(`${monthStart}T00:00:00Z`);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
  return e.starts_on <= last && (e.ends_on ?? e.starts_on) >= monthStart;
}

// Кольори заходів у сітці (по черзі; читаються на світлих і темних темах)
export const PLAN_COLORS = ['#e8590c', '#1c7ed6', '#2f9e44', '#ae3ec9', '#f08c00', '#0c8599', '#d6336c', '#5c7cfa'];

// Платно / безкоштовно / невідомо — для фільтра за вартістю
export function priceKind(e: Pick<LearningEvent, 'price' | 'is_free'>): 'free' | 'paid' | 'unknown' {
  const p = (e.price ?? '').trim();
  if (e.is_free || /безкошт|free|^0\s*(грн|₴|uah|\$|€)?$/i.test(p)) return 'free';
  if (e.is_free === false || /\d/.test(p) || /платн|paid|донат/i.test(p)) return 'paid';
  return 'unknown';
}
