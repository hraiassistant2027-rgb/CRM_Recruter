// «Доробки»: помилки і пропозиції від команди зі скріном області екрана.
import { z } from 'zod';

export const FEEDBACK_KINDS = { bug: 'Помилка', idea: 'Пропозиція' } as const;
export type FeedbackKind = keyof typeof FEEDBACK_KINDS;

// Статуси: нова (ще не розібрана) → термінова / не термінова → виконано
export const FEEDBACK_STATUSES = { new: 'Нова', urgent: 'Термінова', normal: 'Не термінова', done: 'Виконано' } as const;
export type FeedbackStatus = keyof typeof FEEDBACK_STATUSES;
export const FEEDBACK_STATUS_ORDER: FeedbackStatus[] = ['urgent', 'new', 'normal', 'done'];

export const SHOT_MAX_BYTES = 5 * 1024 * 1024;

export const feedbackSchema = z.object({
  kind: z.enum(['bug', 'idea']).catch('bug'),
  comment: z.string().trim().min(1, 'Напишіть, що треба виправити або додати').max(4000, 'Коментар задовгий (до 4000 символів)'),
  page_path: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (/^\/(?!\/)/.test(v) ? v : null))
    .catch(null),
  page_title: z
    .string()
    .trim()
    .max(300)
    .transform((v) => v || null)
    .catch(null),
});

export const feedbackStatusSchema = z.enum(['new', 'urgent', 'normal', 'done']);

// Тип картинки — за першими байтами файлу, а не за тим, що надіслав браузер
export function imageMime(bytes: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (
    bytes.length > 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  )
    return 'image/webp';
  return null;
}

// Прямокутник виділення в координатах картинки: нормалізований, у межах кадру, не менший за 8 px.
// Якщо виділення замале (просто клік) — увесь кадр.
export type Rect = { x: number; y: number; w: number; h: number };
export function normalizeRect(a: { x: number; y: number }, b: { x: number; y: number }, maxW: number, maxH: number): Rect {
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max);
  const x1 = clamp(Math.min(a.x, b.x), maxW);
  const y1 = clamp(Math.min(a.y, b.y), maxH);
  const x2 = clamp(Math.max(a.x, b.x), maxW);
  const y2 = clamp(Math.max(a.y, b.y), maxH);
  if (x2 - x1 < 8 || y2 - y1 < 8) return { x: 0, y: 0, w: maxW, h: maxH };
  return { x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
}
