// «Розвиток і комунікації»: заходи для розвитку HR і рекрутингу (спільне для сервера і браузера)
import { z } from 'zod';

export type LearningFormat = 'online' | 'offline' | 'hybrid';
export type LearningRegion = 'ua' | 'intl';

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
  url: string;
  region: LearningRegion;
  topic: string | null;
  summary: string | null;
  origin: 'auto' | 'manual';
  created_by: string | null;
  found_at: string;
};

export const LEARNING_COLUMNS = 'id, title, provider, starts_on, ends_on, dates_text, format, city, price, is_free, url, region, topic, summary, origin, created_by, found_at';

export const FORMAT_LABELS: Record<LearningFormat, string> = { online: 'Онлайн', offline: 'Офлайн', hybrid: 'Онлайн + офлайн' };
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
  }));
export type FoundEvent = z.output<typeof foundEventSchema>;

// Відібрати нові заходи: правильні, ще не минулі, без повторів (за посиланням і за назвою + датою)
export function pickNewEvents(
  raw: unknown[],
  known: { title: string; url: string; starts_on: string | null }[],
  today: string,
): FoundEvent[] {
  const keys = new Set(known.map((k) => urlKey(k.url)));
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
export function eventDates(e: Pick<LearningEvent, 'starts_on' | 'ends_on' | 'dates_text'>): string {
  if (!e.starts_on) return e.dates_text ?? 'Дату уточнюйте';
  if (!e.ends_on || e.ends_on === e.starts_on) return DAY_MONTH_YEAR.format(utc(e.starts_on));
  const [y1, m1] = e.starts_on.split('-');
  const [y2, m2] = e.ends_on.split('-');
  if (y1 === y2 && m1 === m2) return `${Number(e.starts_on.slice(8))}–${DAY_MONTH_YEAR.format(utc(e.ends_on))}`;
  if (y1 === y2) return `${DAY_MONTH.format(utc(e.starts_on))} – ${DAY_MONTH_YEAR.format(utc(e.ends_on))}`;
  return `${DAY_MONTH_YEAR.format(utc(e.starts_on))} – ${DAY_MONTH_YEAR.format(utc(e.ends_on))}`;
}

export function isPast(e: Pick<LearningEvent, 'starts_on' | 'ends_on'>, today: string): boolean {
  const last = e.ends_on ?? e.starts_on;
  return !!last && last < today;
}

export function priceLabel(e: Pick<LearningEvent, 'price' | 'is_free'>): string {
  if (e.price) return e.price;
  if (e.is_free) return 'Безкоштовно';
  return 'Уточнюйте';
}

// Текст задачі в «Моїх задачах» / «Календарі задач»
export function taskBody(e: Pick<LearningEvent, 'title' | 'provider' | 'starts_on' | 'ends_on' | 'dates_text' | 'format' | 'city' | 'url'>): string {
  const fmt = FORMAT_LABELS[e.format].toLowerCase();
  const where = e.format !== 'online' && e.city ? `${fmt}, ${e.city}` : fmt;
  const parts = [`Навчання: ${e.title}`, e.provider ? `(${e.provider})` : '', `— ${eventDates(e)}, ${where}.`, e.url];
  return parts.filter(Boolean).join(' ').slice(0, 2000);
}

// День, на який захід ставиться в календар: дата початку; якщо вже почався — сьогодні
export function calendarDay(e: Pick<LearningEvent, 'starts_on' | 'ends_on'>, today: string): string | null {
  if (!e.starts_on) return null;
  if (e.starts_on < today && (e.ends_on ?? e.starts_on) >= today) return today;
  return e.starts_on;
}
