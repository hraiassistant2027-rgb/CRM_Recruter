// «Мої задачі» — персональний планінг рекрутера (спільне для сервера і браузера)
import { kyivToDate } from '@/lib/time';

export type Task = {
  id: string;
  body: string;
  due_date: string | null;
  due_at: string | null;
  duration_min: number;
  remind_before_min: number | null;
  remind_at: string | null;
  reminded_at: string | null;
  done_at: string | null;
  created_at: string;
};

export const TASK_COLUMNS = 'id, body, due_date, due_at, duration_min, remind_before_min, remind_at, reminded_at, done_at, created_at';

// Варіанти нагадування (хвилин до початку задачі)
export const REMIND_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'Без нагадування' },
  { value: '0', label: 'У час задачі' },
  { value: '5', label: 'За 5 хвилин' },
  { value: '15', label: 'За 15 хвилин' },
  { value: '30', label: 'За 30 хвилин' },
  { value: '60', label: 'За годину' },
  { value: '1440', label: 'За день' },
];

// Задача без часу нагадується о 9:00 у свій день (або за день — о 9:00 напередодні)
export const DAY_REMIND_TIME = '09:00';

export function computeRemindAt(date: string | null, time: string | null, before: number | null): Date | null {
  if (!date || before === null) return null;
  if (time) {
    const at = kyivToDate(date, time);
    return at ? new Date(at.getTime() - before * 60_000) : null;
  }
  const morning = kyivToDate(date, DAY_REMIND_TIME);
  if (!morning) return null;
  return before >= 1440 ? new Date(morning.getTime() - 1440 * 60_000) : morning;
}

// Подія для оновлення нагадувань після змін у задачах
export const TASKS_CHANGED = 'kt-tasks-changed';

const DAY = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
const TIME = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Kyiv' });

// «пн, 8 грудня, 12:00» — коли задача
export function taskWhen(t: Pick<Task, 'due_date' | 'due_at'>): string | null {
  if (!t.due_date) return null;
  const day = DAY.format(new Date(`${t.due_date}T00:00:00Z`));
  return t.due_at ? `${day}, ${TIME.format(new Date(t.due_at))}` : day;
}
