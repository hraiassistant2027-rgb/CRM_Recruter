export const UNIVERSITIES: Record<string, string> = {
  knuba: 'КНУБА',
  eu: 'Європейський університет',
  other: 'Інший',
};
export const INTERESTS: Record<string, string> = {
  practice: 'Практика',
  internship: 'Стажування',
  job: 'Робота',
  other: 'Інше',
};
export const STUDENT_STATUSES: Record<string, string> = {
  new: 'Новий',
  contacted: 'Зв’язались',
  interested: 'Зацікавлений',
  candidate: 'Переведено в кандидати',
  not_interested: 'Не зацікавлений',
};
export type Student = {
  id: string;
  full_name: string;
  university: string;
  university_other: string | null;
  faculty: string | null;
  specialty: string | null;
  course: number | null;
  graduation_year: number | null;
  phone: string | null;
  email: string | null;
  interest: string;
  status: string;
  notes: string | null;
  candidate_id: string | null;
  created_at: string;
};
export const STUDENT_COLUMNS =
  'id, full_name, university, university_other, faculty, specialty, course, graduation_year, phone, email, interest, status, notes, candidate_id, created_at';

// Розпізнавання назви університету з таблиці імпорту
export function universityCode(v: string): { code: string; other: string | null } {
  const s = v.trim().toLowerCase();
  if (!s) return { code: 'knuba', other: null };
  if (/кнуба|knuba|будівництва і архітектури|будівництва та архітектури/.test(s)) return { code: 'knuba', other: null };
  if (/європейськ|европейск|european|\beu\b/.test(s)) return { code: 'eu', other: null };
  return { code: 'other', other: v.trim().slice(0, 200) };
}

export function interestCode(v: string): string {
  const s = v.trim().toLowerCase();
  if (/практ/.test(s)) return 'practice';
  if (/стаж/.test(s)) return 'internship';
  if (/робот|работ|job/.test(s)) return 'job';
  return s ? 'other' : 'job';
}

// Заголовки стовпців таблиці імпорту → поля
export const IMPORT_HEADERS: [RegExp, keyof Student][] = [
  [/піб|прізвище|фио|ім.?я|name/i, 'full_name'],
  [/університет|вуз|заклад|university/i, 'university'],
  [/факультет|інститут|faculty/i, 'faculty'],
  [/спеціальн|напрям|specialty|major/i, 'specialty'],
  [/курс|course/i, 'course'],
  [/рік випуску|випуск|graduat/i, 'graduation_year'],
  [/телефон|phone|тел/i, 'phone'],
  [/e-?mail|пошта/i, 'email'],
  [/інтерес|мета|цікавить|interest/i, 'interest'],
  [/нотат|коментар|примітк|notes?/i, 'notes'],
];
