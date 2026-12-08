// Нагадування поверх усіх екранів CRM: особисті задачі та зустрічі/співбесіди/дзвінки

export type Reminder = {
  key: string; // унікальний ключ показу (щоб звук і системне сповіщення спрацювали один раз)
  source: 'task' | 'meeting';
  id: string;
  title: string;
  body: string;
  when: string | null;
  remind_at: string;
  starts_at: string | null; // для зустрічей — час, на який вона призначена
  link: string;
  meet_link: string | null;
};

// За скільки хвилин до початку нагадувати: дзвінок — за 5 хв, зустріч чи співбесіда — за 15 хв
export const MEETING_LEAD_MIN: Record<string, number> = { call: 5 };
export const DEFAULT_MEETING_LEAD_MIN = 15;

export function meetingRemindAt(kind: string, startsAt: string): Date {
  const lead = MEETING_LEAD_MIN[kind] ?? DEFAULT_MEETING_LEAD_MIN;
  return new Date(new Date(startsAt).getTime() - lead * 60_000);
}
