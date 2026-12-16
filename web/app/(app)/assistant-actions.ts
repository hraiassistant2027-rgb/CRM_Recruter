'use server';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { uuidSchema } from '@/lib/validation';
import { aiConfigured, planWithAI, type RecruiterMemory } from '@/lib/assistant/ai';
import {
  isCompound,
  isReplayable,
  normalizePhrase,
  planSchema,
  bestMatchScore,
  ruleCommand,
  similarity,
  stepSchema,
  stripName,
  type PageContext,
  type Plan,
  type Step,
} from '@/lib/assistant/plan';
import { quickSearch, type QuickResult } from './search-actions';
import { createTask } from './tasks/actions';
import { addQuickNote } from './pipeline/actions';
import { moveApplication } from './vacancies/actions';
import { insertApplication } from '@/lib/applications';
import { revalidatePath } from 'next/cache';
import { candidateSchema } from '@/lib/validation';
import { CANDIDATE_MAIL_BLOCKED } from '@/lib/candidate-mail';
import { INVITE_BY_DEFAULT } from '@/lib/interviews';

type Supa = Awaited<ReturnType<typeof createClient>>;

export type InterpretResult = { plan?: Plan; source?: 'memory' | 'rules' | 'ai'; error?: string };

function trimPage(p: PageContext): PageContext {
  return {
    path: String(p?.path ?? '/').slice(0, 300),
    title: String(p?.title ?? '').slice(0, 200),
    headings: (p?.headings ?? []).slice(0, 15).map((h) => String(h).slice(0, 120)),
    menu: (p?.menu ?? []).slice(0, 40).map((m) => ({ label: String(m.label).slice(0, 60), href: String(m.href).slice(0, 200) })),
    elements: (p?.elements ?? []).slice(0, 180),
    text: String(p?.text ?? '').slice(0, 3000),
  };
}

async function loadMemory(supabase: Supa): Promise<RecruiterMemory> {
  const { data } = await supabase
    .from('assistant_memory')
    .select('kind, phrase, meaning, uses')
    .order('uses', { ascending: false })
    .order('last_used_at', { ascending: false })
    .limit(80);
  const rows = (data ?? []) as { kind: string; phrase: string; meaning: string; uses: number }[];
  return {
    aliases: rows.filter((r) => r.kind === 'alias').slice(0, 40).map((r) => ({ phrase: r.phrase, meaning: r.meaning })),
    history: rows.filter((r) => r.kind === 'phrase').slice(0, 30).map((r) => ({ phrase: r.phrase, meaning: r.meaning, uses: r.uses })),
  };
}

// Розібрати команду: спершу вивчена фраза цього рекрутера, потім прості правила, потім AI
export async function interpretCommand(command: string, pageIn: PageContext, done: string[] = []): Promise<InterpretResult> {
  await requireSession();
  const text = stripName(String(command ?? '')).slice(0, 500);
  if (!text) return { error: 'Не почула команду. Спробуйте ще раз.' };
  const page = trimPage(pageIn);
  const supabase = await createClient();

  if (!done.length && !isCompound(text)) {
    const norm = normalizePhrase(text);
    const { data: learned } = await supabase
      .from('assistant_memory')
      .select('plan, meaning')
      .eq('kind', 'phrase')
      .eq('phrase', norm)
      .not('plan', 'is', null)
      .maybeSingle();
    if (learned?.plan) {
      const parsed = planSchema.safeParse({ say: '', steps: learned.plan });
      if (parsed.success && parsed.data.steps.length) return { plan: parsed.data, source: 'memory' };
    }
    const rule = ruleCommand(text, page);
    if (rule) return { plan: rule, source: 'rules' };
  }

  const memory = await loadMemory(supabase);
  const ai = await planWithAI({ command: text, page, memory, done: done.slice(0, 10) });
  if (ai.plan) return { plan: ai.plan, source: 'ai' };
  if (ai.error !== 'no-key') return { error: ai.error };

  // AI не підключено: «відкрий Мельник Анжела» — шукаємо кандидата або вакансію
  const m = text.match(/^(відкрий|відкрити|покажи|знайди|перейди до|перейди на)\s+(.{2,100})$/i);
  if (m) return { plan: { say: '', steps: [{ type: 'search', query: m[2], open: 'any' }] }, source: 'rules' };
  return {
    error: aiConfigured()
      ? 'Не зрозуміла команду.'
      : 'Цю команду я поки не розумію: потрібен AI-ключ (ANTHROPIC_API_KEY). Без нього працюють переходи по меню, пошук, «назад» і прокрутка.',
  };
}

// ---------- Пошук кандидатів і вакансій за ім'ям (з урахуванням відмінків і порядку слів) ----------

function stemWord(w: string): string {
  return w.length > 5 ? w.slice(0, -2) : w.length > 3 ? w.slice(0, -1) : w;
}

async function searchSmart(query: string): Promise<QuickResult> {
  const q = query.trim().replace(/\s+/g, ' ');
  let r = await quickSearch(q);
  if (r.candidates.length || r.vacancies.length) return r;
  const parts = q.split(' ').filter((w) => w.length > 1);
  if (parts.length > 1) {
    r = await quickSearch(parts.slice().reverse().join(' '));
    if (r.candidates.length || r.vacancies.length) return r;
  }
  // «Анжелу Мельник» → шукаємо за найдовшою основою і відбираємо, де є всі основи
  const stems = parts.map((w) => stemWord(w.toLowerCase()));
  const longest = stems.slice().sort((a, b) => b.length - a.length)[0];
  if (!longest || longest.length < 2) return r;
  r = await quickSearch(longest);
  const hasAll = (s: string) => stems.every((st) => s.toLowerCase().includes(st));
  return {
    candidates: r.candidates.filter((c) => hasAll(`${c.name} ${c.position ?? ''} ${c.city ?? ''}`)),
    vacancies: r.vacancies.filter((v) => hasAll(v.title)),
    skills: r.skills,
  };
}

function candidateFromPath(path: string): string | null {
  const m = path.match(/^\/candidates\/([0-9a-f-]{36})/i);
  return m && uuidSchema.safeParse(m[1]).success ? m[1] : null;
}

async function resolveCandidate(name: string | null | undefined, path: string): Promise<{ id?: string; name?: string; error?: string }> {
  if (!name) {
    const id = candidateFromPath(path);
    return id ? { id } : { error: 'Скажіть, якому кандидату, або відкрийте його картку.' };
  }
  const r = await searchSmart(name);
  if (!r.candidates.length) return { error: `Не знайшла кандидата «${name}». Повторіть прізвище, будь ласка.` };
  if (r.candidates.length > 1) {
    const exact = r.candidates.filter((c) => similarity(name, c.name) >= 0.99);
    if (exact.length !== 1) return { error: `Знайшла кількох: ${r.candidates.slice(0, 3).map((c) => c.name).join(', ')}. Уточніть, кого саме.` };
    return { id: exact[0].id, name: exact[0].name };
  }
  return { id: r.candidates[0].id, name: r.candidates[0].name };
}

async function resolveVacancy(supabase: Supa, name: string): Promise<{ id?: string; title?: string; error?: string }> {
  const { data } = await supabase.from('vacancies').select('id, title, status').is('deleted_at', null).limit(500);
  const rows = (data ?? []) as { id: string; title: string; status: string }[];
  const open = (s: string) => ['open', 'on_hold', 'draft'].includes(s);
  const best = rows
    .map((v) => ({ v, s: bestMatchScore(name, v.title) + (open(v.status) ? 0.5 : 0) }))
    .sort((a, b) => b.s - a.s);
  if (!best.length || best[0].s < 6) return { error: `Не знайшла вакансію «${name}». Повторіть назву, будь ласка.` };
  if (best[1] && best[1].s === best[0].s && best[1].v.title !== best[0].v.title)
    return { error: `Знайшла кілька вакансій: ${best.slice(0, 3).map((b) => b.v.title).join(', ')}. Уточніть, яку саме.` };
  return { id: best[0].v.id, title: best[0].v.title };
}

const FIELD_LABELS: Record<string, string> = {
  full_name: 'ПІБ', phone: 'Телефон', email: 'Email', city: 'Місто', current_position: 'Посада', linkedin_url: 'LinkedIn',
  desired_salary: 'Бажана зарплата', experience_years: 'Досвід', available_from: 'Готовий вийти', skills: 'Навички', summary: 'Про себе',
};

export type StepResult = {
  ok?: boolean;
  say?: string;
  navigate?: string;
  results?: { label: string; sub?: string; href: string }[];
  error?: string;
  // Крок чекає «Підтвердити» від рекрутера (перенесення на етап з листом кандидату)
  needConfirm?: string;
  // Набрати номер: клієнт відкриває tel:
  dial?: { phone: string; name: string };
  // Чернетка листа: клієнт відкриває форму листа на картці і вписує тему й текст
  draft?: { subject: string; body: string };
};

export async function runAssistantStep(stepIn: Step, path: string): Promise<StepResult> {
  try {
    return await runStepInner(stepIn, path);
  } catch (e) {
    // redirect() з дій Next — не помилка
    if (e && typeof e === 'object' && 'digest' in e && String((e as { digest?: string }).digest).startsWith('NEXT_')) throw e;
    console.error('[KIRA] step failed', stepIn?.type, e);
    return { error: 'Вибачте, не вийшло. Повторіть, будь ласка.' };
  }
}

async function runStepInner(stepIn: Step, path: string): Promise<StepResult> {
  const session = await requireSession();
  const parsed = stepSchema.safeParse(stepIn);
  if (!parsed.success) return { error: 'Невірна команда' };
  const step = parsed.data;
  const supabase = await createClient();
  path = String(path ?? '/');

  switch (step.type) {
    case 'search': {
      const r = await searchSmart(step.query);
      const results = [
        ...r.candidates.map((c) => ({ label: c.name, sub: [c.position, c.city].filter(Boolean).join(' · '), href: `/candidates/${c.id}` })),
        ...r.vacancies.map((v) => ({ label: v.title, sub: 'Вакансія', href: `/vacancies/${v.id}` })),
      ];
      if (!results.length) return { ok: true, say: `Нічого не знайшла за запитом «${step.query}».` };
      const open = step.open ?? 'any';
      if (open === 'candidate' && r.candidates.length) return { ok: true, navigate: `/candidates/${r.candidates[0].id}`, say: r.candidates[0].name };
      if (open === 'vacancy' && r.vacancies.length) return { ok: true, navigate: `/vacancies/${r.vacancies[0].id}`, say: r.vacancies[0].title };
      if (results.length === 1) return { ok: true, navigate: results[0].href, say: results[0].label };
      return { ok: true, results: results.slice(0, 10), say: `Знайшла ${results.length}. Оберіть потрібне.` };
    }
    case 'create_task': {
      const fd = new FormData();
      fd.set('body', step.body);
      fd.set('date', step.date ?? '');
      fd.set('time', step.time ?? '');
      fd.set('remind', step.remind == null ? '' : String(step.remind));
      const r = await createTask({}, fd);
      return r.error ? { error: r.error } : { ok: true };
    }
    case 'add_note': {
      const c = await resolveCandidate(step.candidate, path);
      if (!c.id) return { error: c.error };
      const r = await addQuickNote(c.id, null, step.body, step.key === true);
      return r.error ? { error: r.error } : { ok: true };
    }
    case 'add_to_vacancy': {
      const c = await resolveCandidate(step.candidate, path);
      if (!c.id) return { error: c.error };
      const v = await resolveVacancy(supabase, step.vacancy);
      if (!v.id) return { error: v.error };
      const { data: existing } = await supabase.from('applications').select('id').eq('candidate_id', c.id).eq('vacancy_id', v.id).is('deleted_at', null).maybeSingle();
      if (existing) return { ok: true, say: `Кандидат уже у вакансії «${v.title}».` };
      const r = await insertApplication(supabase, v.id, c.id);
      if (r.error) return { error: r.error };
      revalidatePath(`/vacancies/${v.id}`);
      revalidatePath(`/candidates/${c.id}`);
      revalidatePath('/pipeline');
      return { ok: true, say: `Додала${c.name ? ` ${c.name}` : ''} у вакансію «${v.title}».` };
    }
    case 'move_stage': {
      const c = await resolveCandidate(step.candidate, path);
      if (!c.id) return { error: c.error };
      const { data: apps, error } = await supabase
        .from('applications')
        .select('id, stage_id, updated_at, vacancies!inner(id, title, pipeline_id)')
        .eq('candidate_id', c.id)
        .is('deleted_at', null)
        .order('updated_at', { ascending: false });
      if (error) return { error: translateError(error) };
      type App = { id: string; stage_id: string; vacancies: { id: string; title: string; pipeline_id: string } };
      let list = (apps ?? []) as unknown as App[];
      if (!list.length) return { error: 'Кандидат ще не доданий у жодну вакансію. Скажіть, у яку додати.' };
      if (step.vacancy) {
        const best = list.map((a) => ({ a, s: bestMatchScore(step.vacancy!, a.vacancies.title) })).sort((x, y) => y.s - x.s)[0];
        if (!best || best.s < 5) return { error: `Кандидат не у вакансії «${step.vacancy}». Спершу додайте його туди.` };
        list = [best.a];
      } else if (list.length > 1) {
        // На сторінці вакансії — беремо саме її
        const vid = path.match(/^\/vacancies\/([0-9a-f-]{36})/i)?.[1];
        const onPage = vid ? list.filter((a) => a.vacancies.id === vid) : [];
        if (onPage.length === 1) list = onPage;
      }
      const app = list[0];
      const { data: stages } = await supabase
        .from('pipeline_stages')
        .select('id, name, kind, contact_kind')
        .eq('pipeline_id', app.vacancies.pipeline_id)
        .eq('is_active', true)
        .order('sort_order');
      type Stage = { id: string; name: string; kind: string; contact_kind: string | null };
      const all = (stages ?? []) as Stage[];
      let best = all.map((s) => ({ s, score: bestMatchScore(step.stage, s.name) })).sort((x, y) => y.score - x.score)[0];
      // «Співбесіда» без уточнення — перший етап співбесіди з датою
      if ((!best || best.score < 6) && /співбес|інтерв/i.test(step.stage)) {
        const first = all.find((s) => s.contact_kind === 'phone' || s.contact_kind === 'manager');
        if (first) best = { s: first, score: 10 };
      }
      if (!best || best.score < 6) return { error: `Не знайшла етап «${step.stage}».` };
      const stage = best.s;
      if (stage.id === app.stage_id) return { ok: true, say: `Кандидат уже на етапі «${stage.name}».` };

      let contact: Parameters<typeof moveApplication>[0]['contact'] = null;
      if (stage.contact_kind) {
        if (!step.date || !step.time) return { error: `Для етапу «${stage.name}» скажіть дату і час, наприклад: «на 10 грудня о 14:00».` };
        const { data: g } = await supabase.from('email_accounts').select('status').eq('user_id', session.userId).maybeSingle();
        const google = g?.status === 'active';
        // Етап, на якому кандидату надсилається лист-запрошення, — лише після «Підтвердити»
        const mailStage = INVITE_BY_DEFAULT.includes(stage.contact_kind) || step.online === true;
        if (mailStage && !step.confirmed) {
          const when = `${step.date.slice(8, 10)}.${step.date.slice(5, 7)} о ${step.time}`;
          const who = c.name ?? 'кандидата';
          const mail = CANDIDATE_MAIL_BLOCKED
            ? 'На цьому етапі кандидату надсилається лист, але зараз листи кандидатам вимкнено.'
            : google
              ? 'Кандидату буде надіслано лист-запрошення на email.'
              : 'Лист кандидату не піде: Google не підключено.';
          return { ok: true, needConfirm: `Перенести ${who} на етап «${stage.name}» на ${when}? ${mail} Підтвердити?` };
        }
        contact = {
          date: step.date,
          time: step.time,
          duration: step.duration ?? 60,
          location: null,
          meet: step.online === true,
          google,
          inviteCandidate: google && mailStage && step.confirmed === true,
        };
      }
      let reasonId: string | null = null;
      if (stage.kind === 'rejected' || stage.kind === 'withdrawn') {
        const { data: reasons } = await supabase.from('rejection_reasons').select('id, name').eq('is_active', true).eq('side', stage.kind === 'withdrawn' ? 'candidate' : 'company');
        const rs = (reasons ?? []) as { id: string; name: string }[];
        const r = step.reason ? rs.map((x) => ({ x, s: bestMatchScore(step.reason!, x.name) })).sort((a, b) => b.s - a.s)[0] : null;
        reasonId = (r && r.s >= 5 ? r.x : rs.find((x) => /інша/i.test(x.name)))?.id ?? null;
        if (!reasonId) return { error: 'Скажіть причину відмови.' };
      }
      const comment = [step.comment, step.reason && stage.kind !== 'open' ? `Причина: ${step.reason}` : null].filter(Boolean).join('. ') || null;
      const r = await moveApplication({ applicationId: app.id, stageId: stage.id, reasonId, comment, contact });
      if (r.error) return { error: r.error };
      const extra = r.ok && r.ok !== 'Етап змінено.' ? ` ${r.ok.replace('Етап змінено.', '').trim()}` : '';
      const said = contact
        ? `Призначила: ${stage.name.toLowerCase()} на ${step.date!.slice(8, 10)}.${step.date!.slice(5, 7)} о ${step.time}, вакансія «${app.vacancies.title}».`
        : `Перемістила на етап «${stage.name}», вакансія «${app.vacancies.title}».`;
      return { ok: true, say: `${said}${extra}` };
    }
    case 'call': {
      const c = await resolveCandidate(step.candidate, path);
      if (!c.id) return { error: c.error };
      const { data: cand } = await supabase.from('candidates').select('full_name, phone').eq('id', c.id).maybeSingle();
      const name = (cand?.full_name as string | undefined) ?? c.name ?? 'кандидат';
      const phone = String(cand?.phone ?? '').replace(/[^\d+]/g, '');
      if (phone.replace(/\D/g, '').length < 7) return { error: `У картці «${name}» немає номера телефону.` };
      return { ok: true, dial: { phone, name }, say: `Набираю ${name}.` };
    }
    case 'edit_candidate': {
      const c = await resolveCandidate(step.candidate, path);
      if (!c.id) return { error: c.error };
      const label = FIELD_LABELS[step.field];
      let patch: Record<string, unknown>;
      if (step.field === 'skills') {
        const { data: cur } = await supabase.from('candidates').select('skills').eq('id', c.id).maybeSingle();
        const add = step.value.split(/[,;]/).map((x) => x.trim()).filter((x) => x && x.length <= 60);
        patch = { skills: Array.from(new Set([...(((cur?.skills as string[] | null) ?? [])), ...add])).slice(0, 50) };
      } else {
        const shape = candidateSchema.shape[step.field as keyof typeof candidateSchema.shape];
        const parsed = shape.safeParse(step.value);
        if (!parsed.success) return { error: `${label}: ${parsed.error.issues[0]?.message ?? 'невірне значення'}. Повторіть, будь ласка.` };
        if (step.field === 'full_name' && !parsed.data) return { error: 'ПІБ не може бути порожнім.' };
        patch = step.field === 'experience_years'
          ? { total_experience_months: parsed.data === null ? null : Math.round((parsed.data as number) * 12) }
          : { [step.field]: parsed.data };
      }
      const { data, error } = await supabase.from('candidates').update(patch).eq('id', c.id).select('id');
      if (error) return { error: translateError(error) };
      if (!data?.length) return { error: 'У вас немає права змінювати цього кандидата.' };
      revalidatePath(`/candidates/${c.id}`);
      revalidatePath('/candidates');
      return { ok: true, say: `Оновила: ${label.toLowerCase()}${c.name ? ` — ${c.name}` : ''}.` };
    }
    case 'send_email': {
      if (CANDIDATE_MAIL_BLOCKED) return { error: 'Листи кандидатам поки вимкнені на час тестування CRM — їх увімкнуть, коли будуть готові шаблони.' };
      const c = await resolveCandidate(step.candidate, path);
      if (!c.id) return { error: c.error };
      return { ok: true, navigate: `/candidates/${c.id}#email`, say: 'Відкрила картку кандидата — оберіть шаблон листа і перевірте текст перед відправкою.' };
    }
    case 'draft_email': {
      const c = await resolveCandidate(step.candidate, path);
      if (!c.id) return { error: c.error };
      const target = `/candidates/${c.id}`;
      return {
        ok: true,
        navigate: path.split('?')[0].replace(/\/$/, '') === target ? undefined : target,
        draft: { subject: step.subject, body: step.body },
        say: CANDIDATE_MAIL_BLOCKED
          ? 'Написала чернетку листа — перевірте текст. Надсилання кандидатам поки вимкнене.'
          : 'Написала чернетку листа — перевірте текст і натисніть «Переглянути», щоб надіслати.',
      };
    }
    case 'remember': {
      const { error } = await supabase.rpc('assistant_remember', {
        p_kind: 'alias',
        p_phrase: normalizePhrase(step.phrase),
        p_meaning: step.meaning,
        p_plan: null,
      });
      return error ? { error: translateError(error) } : { ok: true };
    }
    default:
      return { error: 'Цю дію виконує браузер' };
  }
}

// Короткий опис того, що зробила команда (для навчання і списку в профілі)
function describe(steps: Step[], say: string): string {
  const parts = steps.map((s) => {
    switch (s.type) {
      case 'navigate': return `відкрити ${s.href}`;
      case 'back': return 'назад';
      case 'scroll': return `прокрутити ${s.dir}`;
      case 'click': return `натиснути «${s.label ?? s.ref}»`;
      case 'fill': return `ввести «${s.text.slice(0, 60)}» у «${s.label ?? s.ref}»`;
      case 'search': return `пошук «${s.query}»`;
      case 'create_task': return `задача «${s.body.slice(0, 60)}»${s.date ? ` на ${s.date}${s.time ? ` ${s.time}` : ''}` : ''}`;
      case 'add_note': return `нотатка${s.candidate ? ` для ${s.candidate}` : ''}`;
      case 'add_to_vacancy': return `у вакансію «${s.vacancy}»${s.candidate ? ` — ${s.candidate}` : ''}`;
      case 'move_stage': return `етап «${s.stage}»${s.candidate ? ` для ${s.candidate}` : ''}${s.vacancy ? ` (${s.vacancy})` : ''}${s.date ? ` ${s.date} ${s.time ?? ''}` : ''}`;
      case 'edit_candidate': return `змінити ${s.field} на «${s.value.slice(0, 60)}»${s.candidate ? ` (${s.candidate})` : ''}`;
      case 'call': return `дзвінок${s.candidate ? ` ${s.candidate}` : ''}`;
      case 'draft_email': return `чернетка листа${s.candidate ? ` для ${s.candidate}` : ''}`;
      case 'send_email': return `лист${s.candidate ? ` для ${s.candidate}` : ''}`;
      case 'remember': return `запам'ятати «${s.phrase}»`;
      case 'say': return 'відповідь';
    }
  });
  return [parts.join(' → '), say].filter(Boolean).join(' | ').slice(0, 500);
}

// Навчання: виконана команда запам'ятовується за рекрутером. Стабільні команди (переходи, пошук)
// потім виконуються миттєво без AI, решта — приклади його мови для AI.
export async function learnCommand(command: string, stepsIn: Step[], say: string): Promise<void> {
  await requireSession();
  const phrase = normalizePhrase(String(command ?? ''));
  if (phrase.length < 2) return;
  const steps = (Array.isArray(stepsIn) ? stepsIn : []).flatMap((s) => {
    const p = stepSchema.safeParse(s);
    return p.success ? [p.data] : [];
  });
  if (!steps.length || steps.every((s) => s.type === 'remember')) return;
  // Натискання запам'ятовуємо за назвою кнопки: номери елементів на сторінці щоразу інші
  const replay: Step[] | null = isReplayable(steps) && !isCompound(String(command)) ? steps.map((s) => (s.type === 'click' ? { type: 'click' as const, label: s.label } : s)) : null;
  // Відповідь гіда («Нового кандидата додають…») повторюємо тими ж словами
  const spoken = String(say ?? '').trim().slice(0, 1000);
  if (replay && spoken && steps.some((s) => s.type === 'point')) replay.push({ type: 'say', text: spoken });
  const supabase = await createClient();
  await supabase.rpc('assistant_remember', {
    p_kind: 'phrase',
    p_phrase: phrase,
    p_meaning: describe(steps, String(say ?? '').slice(0, 200)),
    p_plan: replay,
  });
}

// ---------- Пам'ять у профілі: переглянути і забути ----------

export type MemoryRow = { id: string; kind: 'phrase' | 'alias'; phrase: string; meaning: string; uses: number; last_used_at: string; instant: boolean };

export async function listAssistantMemory(): Promise<MemoryRow[]> {
  await requireSession();
  const supabase = await createClient();
  const { data } = await supabase
    .from('assistant_memory')
    .select('id, kind, phrase, meaning, uses, last_used_at, plan')
    .order('kind')
    .order('uses', { ascending: false })
    .limit(400);
  return ((data ?? []) as (Omit<MemoryRow, 'instant'> & { plan: unknown })[]).map(({ plan, ...r }) => ({ ...r, instant: plan != null }));
}

export async function forgetAssistantMemory(id: string | 'all'): Promise<{ error?: string }> {
  await requireSession();
  const supabase = await createClient();
  const q = supabase.from('assistant_memory').delete();
  const { error } = id === 'all' ? await q.not('id', 'is', null) : uuidSchema.safeParse(id).success ? await q.eq('id', id) : { error: null };
  return error ? { error: translateError(error) } : {};
}
