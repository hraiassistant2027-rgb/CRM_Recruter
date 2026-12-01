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
  event: string | null;
  submitted_at: string | null;
  messenger: string | null;
  resume_url: string | null;
  consent_given: boolean;
  course_raw: string | null;
  remarks: string | null;
};
export const STUDENT_COLUMNS =
  'id, full_name, university, university_other, faculty, specialty, course, graduation_year, phone, email, interest, status, notes, candidate_id, created_at, event, submitted_at, messenger, resume_url, consent_given, course_raw, remarks';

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
// Порядок важливий: перший збіг з ще не зайнятим полем
export const IMPORT_HEADERS: [RegExp, keyof Student][] = [
  [/зауваж/i, 'remarks'],
  [/згода/i, 'consent_given'],
  [/месенджер|messenger/i, 'messenger'],
  [/резюме|cv|resume/i, 'resume_url'],
  [/ярмар|подія|захід|event/i, 'event'],
  [/позначка часу|отметка времени|дата заповнення|timestamp/i, 'submitted_at'],
  [/піб|прізвище|фио|ім.?я|name/i, 'full_name'],
  [/університет|вуз|заклад|джерело|university/i, 'university'],
  [/факультет|інститут|faculty/i, 'faculty'],
  [/спеціальн|напрям|specialty|major/i, 'specialty'],
  [/курс|course/i, 'course'],
  [/рік випуску|випуск|graduat/i, 'graduation_year'],
  [/телефон|phone|тел/i, 'phone'],
  [/e-?mail|пошта/i, 'email'],
  [/інтерес|мета|цікавить|interest/i, 'interest'],
  [/нотат|коментар|примітк|про себе|notes?/i, 'notes'],
];

// Курс: «2», «2 курс», «Першому», «2 курс магістратури» → число 1–7 (магістратура = 4 + курс)
const WORD_COURSE: Record<string, number> = { перш: 1, друг: 2, трет: 3, четв: 4, пʼят: 5, "п'ят": 5, пят: 5, шост: 6 };
export function parseCourse(v: string): { course: number | null; raw: string | null } {
  const s = v.trim();
  if (!s) return { course: null, raw: null };
  if (/^[1-7](\.0+)?(\s*-?\s*(й|ий))?(\s*курс)?$/i.test(s)) return { course: Number.parseInt(s, 10), raw: null };
  const low = s.toLowerCase();
  let n: number | null = null;
  const d = /([1-7])/.exec(low);
  if (d) n = Number(d[1]);
  else for (const [w, k] of Object.entries(WORD_COURSE)) if (low.includes(w)) n = k;
  if (n && /магіст|магист/.test(low) && n <= 2) n += 4;
  if (/не навча|закінч|законч|випускни/.test(low) && !/курс/.test(low)) n = null;
  return { course: n, raw: s.slice(0, 100) };
}

// Дата з Excel (серійне число) або текст → ISO
export function parseDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const ms = Math.round((Number(s) - 25569) * 86400000);
    const d = new Date(ms - 2 * 3600000); // анкети заповнювались за київським часом
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) {
    const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], +(m[4] ?? 12) - 2, +(m[5] ?? 0), +(m[6] ?? 0)));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

// Телефон: 9 цифр без нуля на початку (Excel «з'їв» 0) → додаємо 0
export function normalizePhone(v: string): { phone: string | null; fixed: boolean } {
  const s = v.trim().replace(/\.0+$/, '');
  if (!s) return { phone: null, fixed: false };
  const digits = s.replace(/\D/g, '');
  if (digits.length === 9 && /^[3-9]/.test(digits)) return { phone: `0${digits}`, fixed: true };
  return { phone: s.slice(0, 32), fixed: false };
}

// «Кук Юрій - приз навушники!» → ім'я + примітка
export function splitNameNote(v: string): { name: string; note: string | null } {
  const m = /^(.*?)\s+[-–—]\s*(приз.*)$/i.exec(v.trim());
  return m ? { name: m[1].trim(), note: m[2].replace(/!+$/, '').trim() } : { name: v.trim(), note: null };
}

const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];
export function eventLabel(university: string, iso: string | null): string {
  if (!iso) return university;
  const d = new Date(new Date(iso).getTime() + 2 * 3600000);
  return `${university}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export const isServiceRecord = (name: string, remarks: string) =>
  /^(тест|test)\b/i.test(name.trim()) || /тестовий запис|службовий запис/i.test(remarks);

export const universityLabel = (s: Pick<Student, 'university' | 'university_other'>) =>
  s.university === 'other' ? (s.university_other ?? 'Інший') : (UNIVERSITIES[s.university] ?? s.university);

export type StudentImportRow = {
  full_name: string;
  university: string;
  university_other: string | null;
  faculty: string | null;
  specialty: string | null;
  course: number | null;
  course_raw: string | null;
  graduation_year: number | null;
  phone: string | null;
  email: string | null;
  interest: string;
  notes: string | null;
  event: string | null;
  submitted_at: string | null;
  messenger: string | null;
  resume_url: string | null;
  consent_given: boolean;
  remarks: string | null;
};

const intIn = (v: string, min: number, max: number) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const joinText = (a: string | null, b: string | null, max: number) => {
  const parts = [...new Set([a, b].filter(Boolean) as string[])];
  return parts.length ? parts.join('\n').slice(0, max) : null;
};

// Таблиця (перший рядок — заголовки) → записи студентів. Службові/тестові рядки пропускаються,
// дублі всередині файлу (той самий телефон або email) зливаються в одну картку.
export function prepareStudentImport(rows: string[][]): { items: StudentImportRow[]; service: number; merged: number; error?: string } {
  const header = rows[0] ?? [];
  const map = new Map<keyof Student, number>();
  header.forEach((h, i) => {
    const hit = IMPORT_HEADERS.find(([re, key]) => re.test(h) && !map.has(key));
    if (hit) map.set(hit[1], i);
  });
  if (!map.has('full_name')) return { items: [], service: 0, merged: 0, error: 'Не знайдено стовпця «ПІБ» у першому рядку файлу' };
  const get = (r: string[], k: keyof Student) => (map.has(k) ? (r[map.get(k)!] ?? '').trim() : '');
  const items: StudentImportRow[] = [];
  const byKey = new Map<string, StudentImportRow>();
  let service = 0;
  let merged = 0;
  for (const r of rows.slice(1)) {
    const { name: rawName, note } = splitNameNote(get(r, 'full_name'));
    const name = rawName.replace(/\s+/g, ' ').slice(0, 200);
    if (name.length < 2) continue;
    const remarksIn = get(r, 'remarks');
    if (isServiceRecord(name, remarksIn)) {
      service++;
      continue;
    }
    const uniRaw = get(r, 'university');
    const u = universityCode(uniRaw);
    const ph = normalizePhone(get(r, 'phone'));
    const c = parseCourse(get(r, 'course'));
    const emailRaw = get(r, 'email').toLowerCase().slice(0, 200);
    const email = emailRaw && /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(emailRaw) ? emailRaw : null;
    const submitted = parseDate(get(r, 'submitted_at'));
    const resume = get(r, 'resume_url');
    const consent = get(r, 'consent_given');
    const remarks = [
      ...remarksIn
        .split(';')
        .map((x) => x.trim())
        .filter((x) => x && !/можливий дубль|примітка про приз/i.test(x) && !(ph.fixed && /9 цифр/.test(x)) && !(emailRaw && !email && /email/i.test(x))),
      ph.fixed ? 'Телефон доповнено 0 на початку — перевірте' : '',
      emailRaw && !email ? `Email некоректний: ${emailRaw}` : '',
    ]
      .filter(Boolean)
      .join('; ');
    const label = u.code === 'other' ? (u.other ?? 'Інший заклад') : UNIVERSITIES[u.code];
    const item: StudentImportRow = {
      full_name: name,
      university: u.code,
      university_other: u.other,
      faculty: get(r, 'faculty').slice(0, 200) || null,
      specialty: get(r, 'specialty').slice(0, 200) || null,
      course: c.course,
      course_raw: c.raw,
      graduation_year: intIn(get(r, 'graduation_year').replace(/\D/g, '').slice(0, 4), 2000, 2100),
      phone: ph.phone,
      email,
      interest: interestCode(get(r, 'interest')),
      notes: joinText(get(r, 'notes').slice(0, 4000) || null, note ? `Отримав(ла) ${note} на заході` : null, 5000),
      event: (get(r, 'event') || eventLabel(label, submitted)).slice(0, 200),
      submitted_at: submitted,
      messenger: get(r, 'messenger').slice(0, 40) || null,
      resume_url: /^https?:\/\//i.test(resume) ? resume.slice(0, 1000) : null,
      consent_given: consent.length > 0 && !/^(ні|no|false|0)$/i.test(consent),
      remarks: remarks ? remarks.slice(0, 2000) : null,
    };
    const keys = [item.phone?.replace(/\D/g, '').slice(-9), item.email].filter((k): k is string => !!k && k.length >= 6);
    const prev = keys.map((k) => byKey.get(k)).find(Boolean);
    if (prev) {
      merged++;
      if (item.full_name.length > prev.full_name.length) prev.full_name = item.full_name;
      for (const k of ['faculty', 'specialty', 'course', 'course_raw', 'graduation_year', 'email', 'messenger', 'submitted_at'] as const) {
        if (prev[k] == null && item[k] != null) (prev as Record<string, unknown>)[k] = item[k];
      }
      if (item.resume_url) prev.resume_url = item.resume_url; // найсвіжіше резюме
      prev.notes = joinText(prev.notes, item.notes, 5000);
      prev.consent_given = prev.consent_given || item.consent_given;
      prev.remarks = joinText(prev.remarks, 'Анкету заповнено кілька разів — об’єднано в одну картку', 2000);
      for (const k of keys) byKey.set(k, prev);
      continue;
    }
    items.push(item);
    for (const k of keys) byKey.set(k, item);
  }
  return { items, service, merged };
}
