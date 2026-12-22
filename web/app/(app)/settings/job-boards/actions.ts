'use server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireSession } from '@/lib/auth';
import { can } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getWorkspaces } from '@/lib/workspace-server';
import { decryptToken, encryptToken } from '@/lib/google';
import { WorkuaError, workuaDiagnose, workuaProbe } from '@/lib/workua';
import { attachPending, checkRobotaLogin, checkWorkuaLogin, syncJobBoards, type Provider } from '@/lib/job-boards';
import { uuidSchema } from '@/lib/validation';
import type { FormState } from '@/lib/form-state';

const PATH = '/settings/job-boards';

async function guard(): Promise<{ workspaceId: string } | { error: string }> {
  const session = await requireSession();
  if (!can(session.permissions, 'settings.manage')) return { error: 'Немає доступу' };
  const { current } = await getWorkspaces();
  if (!current) return { error: 'Не визначено робочий простір' };
  return { workspaceId: current.id };
}

const accountSchema = z.object({
  provider: z.enum(['robota_ua', 'work_ua'], { message: 'Оберіть сайт' }),
  label: z.string().trim().min(1, 'Вкажіть назву кабінету').max(100, 'Задовга назва'),
  login: z.string().trim().min(3, 'Вкажіть логін (email) кабінету').max(200, 'Задовгий логін'),
  password: z.string().min(1, 'Вкажіть пароль кабінету').max(200, 'Задовгий пароль'),
});

export async function addJobBoardAccount(_prev: FormState, formData: FormData): Promise<FormState> {
  const g = await guard();
  if ('error' in g) return g;
  const parsed = accountSchema.safeParse({
    provider: formData.get('provider') ?? 'robota_ua',
    label: formData.get('label'),
    login: formData.get('login'),
    password: formData.get('password'),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Перевірте дані' };
  const issue = await checkLogin(parsed.data.provider, parsed.data.login, parsed.data.password);
  if (issue) return { error: issue };
  const admin = createAdminClient();
  const { error } = await admin.from('job_board_accounts').insert({
    workspace_id: g.workspaceId,
    provider: parsed.data.provider,
    label: parsed.data.label,
    login: parsed.data.login.toLowerCase(),
    password_encrypted: encryptToken(parsed.data.password),
    created_by: (await requireSession()).userId,
  });
  if (error) return { error: error.code === '23505' ? 'Цей кабінет уже підключено' : 'Не вдалося зберегти кабінет' };
  revalidatePath(PATH);
  return { ok: 'Кабінет підключено. Натисніть «Отримати відгуки зараз», щоб забрати вакансії та відгуки.' };
}

function checkLogin(provider: Provider, login: string, password: string): Promise<string | null> {
  return provider === 'work_ua' ? checkWorkuaLogin(login, password) : checkRobotaLogin(login, password);
}

// Кабінет має належати поточному простору (перевіряємо через права користувача)
async function ownAccount(id: string): Promise<boolean> {
  const supabase = await createClient();
  const { data } = await supabase.from('job_board_accounts').select('id').eq('id', id).maybeSingle();
  return !!data;
}

export async function updateJobBoardPassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const g = await guard();
  if ('error' in g) return g;
  const id = uuidSchema.safeParse(formData.get('id'));
  const password = String(formData.get('password') ?? '');
  if (!id.success || !(await ownAccount(id.data))) return { error: 'Кабінет не знайдено' };
  if (!password || password.length > 200) return { error: 'Вкажіть новий пароль' };
  const admin = createAdminClient();
  const { data: acc } = await admin.from('job_board_accounts').select('login, provider').eq('id', id.data).single();
  const issue = await checkLogin(acc!.provider as Provider, acc!.login, password);
  if (issue) return { error: issue };
  await admin
    .from('job_board_accounts')
    .update({ password_encrypted: encryptToken(password), token_encrypted: null, status: 'active', last_error: null })
    .eq('id', id.data);
  revalidatePath(PATH);
  return { ok: 'Пароль оновлено' };
}

export async function deleteJobBoardAccount(id: string): Promise<FormState> {
  const g = await guard();
  if ('error' in g) return g;
  if (!uuidSchema.safeParse(id).success || !(await ownAccount(id))) return { error: 'Кабінет не знайдено' };
  const { error } = await createAdminClient().from('job_board_accounts').delete().eq('id', id);
  if (error) return { error: 'Не вдалося відключити кабінет' };
  revalidatePath(PATH);
  return { ok: 'Кабінет відключено. Уже імпортовані кандидати залишились у CRM.' };
}

export async function linkJobBoardVacancy(accountId: string, externalId: number, vacancyId: string | null): Promise<FormState> {
  const g = await guard();
  if ('error' in g) return g;
  if (!uuidSchema.safeParse(accountId).success || !Number.isSafeInteger(externalId)) return { error: 'Невірні дані' };
  if (vacancyId !== null && !uuidSchema.safeParse(vacancyId).success) return { error: 'Невірна вакансія' };
  const supabase = await createClient();
  const { data: row } = await supabase
    .from('job_board_vacancies')
    .select('external_id')
    .eq('account_id', accountId)
    .eq('external_id', externalId)
    .maybeSingle();
  if (!row) return { error: 'Вакансію сайту не знайдено' };
  if (vacancyId) {
    const { data: v } = await supabase.from('vacancies').select('id').eq('id', vacancyId).maybeSingle();
    if (!v) return { error: 'Вакансію CRM не знайдено' };
  }
  await createAdminClient().from('job_board_vacancies').update({ vacancy_id: vacancyId }).eq('account_id', accountId).eq('external_id', externalId);
  const n = vacancyId ? await attachPending(supabase, accountId, externalId, vacancyId) : 0;
  revalidatePath(PATH);
  return { ok: vacancyId ? `Пов'язано${n ? `, у вакансію додано кандидатів: ${n}` : ''}` : 'Зв\'язок прибрано' };
}

export async function syncJobBoardsNow(): Promise<FormState> {
  const g = await guard();
  if ('error' in g) return g;
  const r = await syncJobBoards(await createClient(), g.workspaceId, { force: true });
  revalidatePath(PATH);
  revalidatePath('/candidates');
  const head = r.imported ? `Нових відгуків: ${r.imported}${r.attached ? ` (у вакансії CRM: ${r.attached})` : ''}` : 'Нових відгуків немає';
  return r.errors.length ? { error: `${head}. ${r.errors.join('; ')}` } : { ok: head };
}

// Work.ua: що бачить цей вхід (кількість вакансій і відгуків, без персональних даних)
export type DiagnoseRow = {
  date: string | null;
  fio: string;
  kind: string;
  jobId: number | null;
  vacancy: string | null;
  inCrm: boolean;
  candidateId: string | null;
  candidateName: string | null;
};

export async function diagnoseJobBoard(id: string): Promise<FormState & { rows?: DiagnoseRow[] }> {
  const g = await guard();
  if ('error' in g) return g;
  if (!uuidSchema.safeParse(id).success || !(await ownAccount(id))) return { error: 'Кабінет не знайдено' };
  const { data: acc } = await createAdminClient().from('job_board_accounts').select('provider, login, password_encrypted, status').eq('id', id).single();
  if (!acc || acc.provider !== 'work_ua') return { error: 'Перевірка доступна для кабінетів Work.ua' };
  if (acc.status === 'auth_error') return { error: 'Спершу оновіть пароль кабінету' };
  try {
    const d = await workuaDiagnose({ login: acc.login, password: decryptToken(acc.password_encrypted) });
    const r = d.responses;
    const lines = [
      `Вакансії цього користувача: ${d.jobsOwn}; вакансії всієї компанії: ${d.jobsCompany}.`,
      `Останні відгуки: з резюме ${r.send ?? 0}, відкрили телефон ${r.phonecall ?? 0}, написали в чат ${r.messenger ?? 0}.`,
    ];
    if (d.jobsCompany === 0)
      lines.push(
        'Work.ua не показує цьому користувачу жодної вакансії. Найімовірніше, він не адміністратор компанії або вакансії розміщені від іншої компанії. Дайте йому права адміністратора в кабінеті Work.ua або підключіть вхід, з якого публікуються вакансії.',
      );
    else if (d.jobsOwn === 0 && d.jobsCompany > 0)
      lines.push('Вакансії розміщені від інших менеджерів компанії — CRM бачить їх завдяки правам адміністратора.');
    lines.push(`(Технічно: відповідь відгуків — ${d.shape}.)`);
    try {
      const p = await workuaProbe({ login: acc.login, password: decryptToken(acc.password_encrypted) });
      const day = (v: string | null) => (v ? new Date(v).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) : '—');
      lines.push(
        `Найновіший відгук у загальному списку: без сортування ${day(p.sortDefault)}, sort=0 ${day(p.sort0)}, sort=1 ${day(p.sort1)}; перший у списку — ${p.firstIsNewest === null ? '?' : p.firstIsNewest ? 'найновіший' : 'найстаріший'}.`,
      );
      if (p.jobs.length)
        lines.push(
          `Свіжі вакансії і їхні відгуки: ${p.jobs.map((j) => `«${j.name}» (${day(j.date)}): ${j.responses}, найновіший ${day(j.newest)}`).join('; ')}.`,
        );
      lines.push(
        p.candidates
          ? `Кандидати в новому кабінеті Work.ua: ${p.candidates.total}, остання активність ${day(p.candidates.newest)}.`
          : `Кандидати в новому кабінеті Work.ua: недоступні (${p.candidatesError}).`,
      );
    } catch (e) {
      lines.push(`Глибша перевірка не вдалася: ${e instanceof Error ? e.message : 'помилка'}.`);
    }

    // Останні відгуки з Work.ua: чи є вони в CRM і в якій картці
    const admin = createAdminClient();
    const ids = d.latest.map((r) => r.id);
    const jobIds = [...new Set(d.latest.map((r) => r.jobId).filter((x): x is number => !!x))];
    const [{ data: applies }, { data: vacs }] = await Promise.all([
      ids.length
        ? admin.from('job_board_applies').select('external_id, kind, candidate_id').eq('account_id', id).in('external_id', ids)
        : Promise.resolve({ data: [] }),
      jobIds.length
        ? admin.from('job_board_vacancies').select('external_id, name').eq('account_id', id).in('external_id', jobIds)
        : Promise.resolve({ data: [] }),
    ]);
    const done = new Map(((applies ?? []) as { external_id: number; kind: string; candidate_id: string | null }[]).map((a) => [`${a.external_id}:${a.kind}`, a.candidate_id]));
    const vacName = new Map(((vacs ?? []) as { external_id: number; name: string }[]).map((v) => [Number(v.external_id), v.name]));
    const candIds = [...new Set([...done.values()].filter((x): x is string => !!x))];
    const { data: cands } = candIds.length
      ? await (await createClient()).from('candidates').select('id, full_name').in('id', candIds)
      : { data: [] };
    const names = new Map(((cands ?? []) as { id: string; full_name: string }[]).map((c) => [c.id, c.full_name]));
    const rows: DiagnoseRow[] = d.latest.map((r) => {
      const key = `${r.id}:${r.kind}`;
      const candidateId = done.get(key) ?? null;
      return {
        date: r.date,
        fio: r.fio,
        kind: r.kind,
        jobId: r.jobId,
        vacancy: r.jobId ? (vacName.get(r.jobId) ?? null) : null,
        inCrm: done.has(key),
        candidateId,
        candidateName: candidateId ? (names.get(candidateId) ?? null) : null,
      };
    });
    return { ok: lines.join(' '), rows };
  } catch (e) {
    return { error: e instanceof WorkuaError ? e.message : 'Не вдалося перевірити кабінет' };
  }
}
