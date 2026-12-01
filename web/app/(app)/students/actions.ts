'use server';
import { revalidatePath } from 'next/cache';
import { randomUUID } from 'node:crypto';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';
import { translateError } from '@/lib/errors';
import { readCsv, readXlsx } from '@/lib/xlsx-read';
import { IMPORT_HEADERS, INTERESTS, STUDENT_STATUSES, UNIVERSITIES, interestCode, universityCode, type Student } from '@/lib/students';
import type { FormState } from '@/lib/form-state';

const str = (v: FormDataEntryValue | null, max: number) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const int = (v: FormDataEntryValue | string | null, min: number, max: number) => {
  const n = Number(String(v ?? '').trim());
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export async function saveStudent(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  const id = String(fd.get('id') ?? '');
  const full_name = str(fd.get('full_name'), 200);
  if (!full_name || full_name.length < 2) return { error: 'Вкажіть ПІБ студента' };
  const university = String(fd.get('university') ?? 'knuba');
  const interest = String(fd.get('interest') ?? 'job');
  const status = String(fd.get('status') ?? 'new');
  if (!(university in UNIVERSITIES) || !(interest in INTERESTS) || !(status in STUDENT_STATUSES)) return { error: 'Перевірте поля' };
  const email = str(fd.get('email'), 200);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'Невірний email' };
  const row = {
    full_name,
    university,
    university_other: university === 'other' ? str(fd.get('university_other'), 200) : null,
    faculty: str(fd.get('faculty'), 200),
    specialty: str(fd.get('specialty'), 200),
    course: int(fd.get('course'), 1, 7),
    graduation_year: int(fd.get('graduation_year'), 2000, 2100),
    phone: str(fd.get('phone'), 32),
    email,
    interest,
    status,
    notes: str(fd.get('notes'), 5000),
  };
  const supabase = await createClient();
  const { error } = id && uuidSchema.safeParse(id).success ? await supabase.from('students').update(row).eq('id', id) : await supabase.from('students').insert(row);
  if (error) return { error: translateError(error) };
  revalidatePath('/students');
  return { ok: id ? 'Збережено' : 'Студента додано' };
}

export async function setStudentStatus(id: string, status: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success || !(status in STUDENT_STATUSES)) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { error } = await supabase.from('students').update({ status }).eq('id', id);
  if (error) return { error: translateError(error) };
  revalidatePath('/students');
  return { ok: 'Статус змінено' };
}

export async function deleteStudent(id: string): Promise<FormState> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { error } = await supabase.from('students').update({ deleted_at: new Date().toISOString() }).eq('id', id);
  if (error) return { error: translateError(error) };
  revalidatePath('/students');
  return { ok: 'Видалено' };
}

// Імпорт з Excel (.xlsx) або CSV: перший рядок — заголовки (ПІБ, Університет, Факультет, Спеціальність, Курс, Рік випуску, Телефон, Email, Інтерес, Нотатки)
export async function importStudents(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireSession();
  const file = fd.get('file');
  if (!(file instanceof File) || file.size === 0) return { error: 'Оберіть файл .xlsx або .csv' };
  if (file.size > 10 * 1024 * 1024) return { error: 'Файл завеликий (до 10 МБ)' };
  const ext = file.name.split('.').pop()?.toLowerCase();
  let rows: string[][];
  try {
    const buf = Buffer.from(await file.arrayBuffer());
    rows = ext === 'csv' ? readCsv(buf.toString('utf8')) : ext === 'xlsx' ? readXlsx(buf) : [];
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'Не вдалося прочитати файл' };
  }
  if (ext !== 'csv' && ext !== 'xlsx') return { error: 'Підтримуються файли .xlsx і .csv (у Excel: «Зберегти як» → «Книга Excel» або «CSV UTF-8»)' };
  if (rows.length < 2) return { error: 'У файлі немає даних (перший рядок — заголовки, далі — студенти)' };
  const header = rows[0];
  const map = new Map<keyof Student, number>();
  header.forEach((h, i) => {
    const hit = IMPORT_HEADERS.find(([re, key]) => re.test(h) && !map.has(key));
    if (hit) map.set(hit[1], i);
  });
  if (!map.has('full_name')) return { error: 'Не знайдено стовпця «ПІБ» у першому рядку файлу' };
  const get = (r: string[], k: keyof Student) => (map.has(k) ? (r[map.get(k)!] ?? '').trim() : '');

  const supabase = await createClient();
  const { data: existing } = await supabase.from('students').select('full_name, phone, email').is('deleted_at', null).limit(20000);
  const seen = new Set(((existing ?? []) as { full_name: string; phone: string | null; email: string | null }[]).flatMap((s) => [s.full_name.toLowerCase(), s.email?.toLowerCase(), s.phone?.replace(/\D/g, '')].filter(Boolean) as string[]));
  const batch: Record<string, unknown>[] = [];
  let skipped = 0;
  for (const r of rows.slice(1)) {
    const name = get(r, 'full_name').slice(0, 200);
    if (name.length < 2) continue;
    const email = get(r, 'email').toLowerCase().slice(0, 200);
    const phone = get(r, 'phone').slice(0, 32);
    if (seen.has(name.toLowerCase()) && (!email || seen.has(email) || !phone || seen.has(phone.replace(/\D/g, '')))) {
      skipped++;
      continue;
    }
    seen.add(name.toLowerCase());
    const u = universityCode(get(r, 'university'));
    batch.push({
      full_name: name,
      university: u.code,
      university_other: u.other,
      faculty: get(r, 'faculty').slice(0, 200) || null,
      specialty: get(r, 'specialty').slice(0, 200) || null,
      course: int(get(r, 'course').replace(/\D/g, ''), 1, 7),
      graduation_year: int(get(r, 'graduation_year').replace(/\D/g, '').slice(0, 4), 2000, 2100),
      phone: phone || null,
      email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
      interest: interestCode(get(r, 'interest')),
      notes: get(r, 'notes').slice(0, 5000) || null,
    });
    if (batch.length >= 2000) break;
  }
  if (!batch.length) return { error: skipped ? `Усі ${skipped} студентів уже є в базі` : 'Не знайдено жодного студента для імпорту' };
  for (let i = 0; i < batch.length; i += 500) {
    const { error } = await supabase.from('students').insert(batch.slice(i, i + 500));
    if (error) return { error: `Імпортовано ${i}, далі помилка: ${translateError(error)}` };
  }
  revalidatePath('/students');
  return { ok: `Імпортовано студентів: ${batch.length}${skipped ? `, пропущено дублікатів: ${skipped}` : ''}` };
}

// Перевести студента в базу кандидатів
export async function studentToCandidate(id: string): Promise<FormState & { candidateId?: string }> {
  await requireSession();
  if (!uuidSchema.safeParse(id).success) return { error: 'Невірні дані' };
  const supabase = await createClient();
  const { data: s } = await supabase.from('students').select('*').eq('id', id).maybeSingle();
  if (!s) return { error: 'Студента не знайдено' };
  const st = s as Student;
  if (st.candidate_id) return { ok: 'Вже в кандидатах', candidateId: st.candidate_id };
  const { data: src } = await supabase.from('sources').select('id').eq('name', 'Університети (студенти)').maybeSingle();
  const uni = st.university === 'other' ? (st.university_other ?? 'інший університет') : UNIVERSITIES[st.university];
  const candidateId = randomUUID();
  const { error } = await supabase.from('candidates').insert({
    id: candidateId,
    full_name: st.full_name,
    phone: st.phone,
    email: st.email,
    current_position: `Студент${st.course ? ` ${st.course} курсу` : ''}${st.specialty ? `, ${st.specialty}` : ''}`.slice(0, 200),
    source_id: (src as { id: string } | null)?.id ?? null,
    source_channel: 'search',
    tags: ['студент', uni.toLowerCase().slice(0, 40)],
    summary: [
      `${uni}${st.faculty ? `, ${st.faculty}` : ''}${st.specialty ? `, ${st.specialty}` : ''}`,
      st.course ? `Курс: ${st.course}` : null,
      st.graduation_year ? `Рік випуску: ${st.graduation_year}` : null,
      `Цікавить: ${INTERESTS[st.interest] ?? st.interest}`,
      st.notes,
    ]
      .filter(Boolean)
      .join('\n'),
    review_status: 'reviewed',
  });
  if (error) return { error: translateError(error) };
  await supabase.from('consents').insert({ candidate_id: candidateId, legal_basis: 'consent', source: `База студентів (${uni})` });
  await supabase.from('students').update({ candidate_id: candidateId, status: 'candidate' }).eq('id', id);
  revalidatePath('/students');
  return { ok: 'Переведено в кандидати', candidateId };
}
