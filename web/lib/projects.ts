// «Проєкти участі»: участь команди в заході, матеріали, учасники, вуз, студенти-контакти
import { z } from 'zod';

export type GrowthProject = {
  id: string;
  title: string;
  university_id: string | null;
  event_id: string | null;
  starts_on: string | null;
  ends_on: string | null;
  participant_ids: string[];
  participants_note: string | null;
  student_event: string | null;
  summary: string | null;
  created_by: string | null;
  created_at: string;
};
export const PROJECT_COLUMNS = 'id, title, university_id, event_id, starts_on, ends_on, participant_ids, participants_note, student_event, summary, created_by, created_at';

const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];

// Позначка для бази «Студенти» за замовчуванням: «КНУБА, березень 2025» (як при імпорті студентів)
export function defaultStudentEvent(uniShort: string | null, startsOn: string | null): string | null {
  if (!uniShort) return null;
  if (!startsOn) return uniShort;
  const [y, m] = startsOn.split('-').map(Number);
  return `${uniShort}, ${MONTHS[m - 1]} ${y}`;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const optDate = z
  .string()
  .trim()
  .transform((v) => (DATE.test(v) ? v : null));
const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null);
const optUuid = z.union([z.literal(''), z.string().uuid()]).transform((v) => v || null);

export const projectFormSchema = z
  .object({
    title: z.string().trim().min(3, 'Вкажіть назву проєкту').max(300),
    university_id: optUuid,
    event_id: optUuid,
    starts_on: optDate,
    ends_on: optDate,
    participant_ids: z.array(z.string().uuid()).max(50),
    participants_note: optText(500),
    student_event: optText(200),
    summary: optText(3000),
  })
  .refine((p) => !p.starts_on || !p.ends_on || p.ends_on >= p.starts_on, { message: 'Дата завершення раніше за початок' });
export type ProjectForm = z.output<typeof projectFormSchema>;
