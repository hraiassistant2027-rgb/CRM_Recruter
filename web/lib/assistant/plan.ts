// Голосовий асистент: команди (кроки), контекст сторінки, нормалізація фраз і прості правила без AI.
// Спільне для сервера і браузера.
import { z } from 'zod';

// Ім'я асистента в одному місці — щоб потім легко перейменувати
export const ASSISTANT_NAME = 'KIRA';

// Елемент на екрані, який бачить асистент (кнопка, посилання, поле, вкладка…)
export type PageElement = {
  ref: string; // e12 — тимчасовий номер на цій сторінці
  kind: 'link' | 'button' | 'input' | 'select' | 'textarea' | 'checkbox' | 'tab' | 'option';
  label: string;
  href?: string;
  value?: string;
  options?: string[];
  inView?: boolean;
  required?: boolean; // обов'язкове поле
};

export type PageContext = {
  path: string;
  title: string;
  headings: string[];
  elements: PageElement[];
  menu: { label: string; href: string }[];
  text: string; // короткий видимий текст сторінки (для відповідей «що на екрані»)
  // З чим людина щойно працювала мишкою: форма, поле, остання натиснута кнопка
  active?: { form?: string; field?: string; lastClick?: string };
};

const str = (max: number) => z.string().trim().min(1).max(max);
const optStr = (max: number) => z.string().trim().max(max).optional().nullable();

export const stepSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('navigate'), href: z.string().regex(/^\/(?!\/)[^\s]*$/, 'Лише адреси всередині CRM').max(300) }),
  z.object({ type: z.literal('back') }),
  z.object({ type: z.literal('scroll'), dir: z.enum(['up', 'down', 'top', 'bottom']) }),
  z.object({ type: z.literal('click'), ref: optStr(10), label: optStr(200) }),
  z.object({ type: z.literal('fill'), ref: optStr(10), label: optStr(200), text: z.string().max(2000), submit: z.boolean().optional().nullable() }),
  z.object({ type: z.literal('search'), query: str(100), open: z.enum(['candidate', 'vacancy', 'any']).optional().nullable() }),
  z.object({
    type: z.literal('create_task'),
    body: str(2000),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().nullable(),
    remind: z.number().int().min(0).max(10080).optional().nullable(),
  }),
  z.object({ type: z.literal('add_note'), candidate: optStr(200), body: str(5000), key: z.boolean().optional().nullable() }),
  z.object({ type: z.literal('add_to_vacancy'), candidate: optStr(200), vacancy: str(200) }),
  z.object({
    type: z.literal('move_stage'),
    candidate: optStr(200),
    vacancy: optStr(200),
    stage: str(100),
    comment: optStr(1000),
    // Для етапів із запланованим контактом (співбесіда, поліграф, офер, вихід)
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
    time: z.string().regex(/^\d{1,2}:\d{2}$/).optional().nullable(),
    duration: z.number().int().min(5).max(480).optional().nullable(),
    online: z.boolean().optional().nullable(),
    reason: optStr(200), // причина відмови
    // Рекрутер уже підтвердив перенесення на етап, де кандидату йде лист
    confirmed: z.boolean().optional().nullable(),
  }),
  z.object({
    type: z.literal('edit_candidate'),
    candidate: optStr(200),
    field: z.enum(['full_name', 'phone', 'email', 'city', 'current_position', 'linkedin_url', 'desired_salary', 'experience_years', 'available_from', 'skills', 'summary']),
    value: z.string().trim().max(2000),
  }),
  z.object({ type: z.literal('send_email'), candidate: optStr(200), purpose: optStr(300) }),
  // Написати чернетку листа (тему й текст складає KIRA) у форму листа на картці кандидата. Нічого не надсилає
  z.object({ type: z.literal('draft_email'), candidate: optStr(200), subject: z.string().trim().max(300), body: z.string().trim().min(1).max(5000) }),
  // Набрати номер кандидата (на телефоні відкривається дзвінок)
  z.object({ type: z.literal('call'), candidate: optStr(200) }),
  z.object({ type: z.literal('remember'), phrase: str(300), meaning: str(500) }),
  z.object({ type: z.literal('say'), text: str(1000) }),
  // «Збережи / збережи зміни»: зберегти форму, з якою працюємо (спершу перевірити обов'язкові поля)
  z.object({ type: z.literal('submit_form'), form: optStr(200) }),
  // Гід: показати, де це робиться — перейти в розділ і підсвітити кнопку/поле
  z.object({ type: z.literal('point'), href: z.string().regex(/^\/(?!\/)[^\s]*$/).max(300).optional().nullable(), label: optStr(200) }),
]);
export type Step = z.infer<typeof stepSchema>;

export const planSchema = z.object({
  say: z.string().max(600).default(''),
  steps: z.array(stepSchema).max(8).default([]),
  confirm: z.string().max(300).optional().nullable(), // питання, якщо дію треба підтвердити
  ask: z.string().max(300).optional().nullable(), // команда не закінчена — перепитати; відповідь доповнить її
  continue: z.boolean().optional().nullable(), // після переходу на іншу сторінку — подивитись знову і продовжити
});
export type Plan = z.infer<typeof planSchema>;

// Прибираємо null-поля і перевіряємо кожен крок; невалідні кроки відкидаємо
export function cleanPlan(raw: unknown): Plan {
  const r = (raw ?? {}) as { say?: unknown; steps?: unknown; confirm?: unknown; continue?: unknown; ask?: unknown };
  const steps: Step[] = [];
  for (const s of Array.isArray(r.steps) ? r.steps : []) {
    const obj = Object.fromEntries(Object.entries((s ?? {}) as Record<string, unknown>).filter(([, v]) => v !== null && v !== ''));
    if (obj.type === 'fill' && typeof obj.text !== 'string') obj.text = '';
    const parsed = stepSchema.safeParse(obj);
    if (parsed.success) steps.push(parsed.data);
  }
  return planSchema.parse({
    say: typeof r.say === 'string' ? r.say.slice(0, 600) : '',
    steps: steps.slice(0, 8),
    confirm: typeof r.confirm === 'string' && r.confirm.trim() ? r.confirm.slice(0, 300) : null,
    continue: r.continue === true,
    ask: typeof r.ask === 'string' && r.ask.trim() ? r.ask.slice(0, 300) : null,
  });
}

// Відповідь AI (текст + виклики інструментів по черзі) → план. Назва інструмента = тип кроку,
// крім службових: ask_confirmation (питання «так/ні») і look_again (подивитись на нову сторінку і продовжити).
export function planFromToolCalls(text: string, calls: { name: string; input: unknown }[]): Plan {
  let confirm: string | null = null;
  let ask: string | null = null;
  let cont = false;
  const steps: unknown[] = [];
  for (const c of calls) {
    const input = (c.input && typeof c.input === 'object' ? c.input : {}) as Record<string, unknown>;
    if (c.name === 'ask_confirmation') confirm = typeof input.question === 'string' ? input.question : 'Підтверджуєте?';
    else if (c.name === 'look_again') cont = true;
    else if (c.name === 'need_more_info') ask = typeof input.question === 'string' ? input.question : 'Уточніть, будь ласка.';
    else if (c.name === 'go_back') steps.push({ type: 'back' });
    else {
      // Підтвердження перенесення дає лише сам рекрутер кнопкою, не AI
      const { confirmed: _ignored, ...rest } = input;
      void _ignored;
      steps.push({ ...rest, type: c.name });
    }
  }
  return cleanPlan({ say: text.trim(), steps, confirm, continue: cont, ask });
}

// Кроки, що виконуються на сервері (з правами користувача, RLS)
export const SERVER_STEPS = new Set<Step['type']>(['search', 'create_task', 'add_note', 'add_to_vacancy', 'move_stage', 'edit_candidate', 'send_email', 'draft_email', 'call', 'remember']);

// Небезпечні або «зовнішні» дії — лише після підтвердження
const RISKY = /видал|delete|кошик|надісл|надіш|відправ|send|архів|скасув|відхил|звільн|вийти|sign ?out|заблок|очист|стерти|remove|прибра/i;
export function isRiskyLabel(label: string | null | undefined): boolean {
  return !!label && RISKY.test(label);
}

// «Кіра, відкрий календар» — звертання по імені прибираємо
export function stripName(s: string): string {
  return s.replace(/^\s*(кіра|кира|kira|кіро|кірa)[\s,.:!-]+/i, '').trim();
}

// «Кіра, відкрий календар» → «відкрий календар»; просто «Кіра» → ''; без імені → null
const WAKE = /(?:^|\s)(?:кіра|кира|kira|кіро|кіру|кірa|кірo)(?=$|[\s,.!?:])[\s,.!?:]*(.*)$/i;
export function afterWakeWord(text: string): string | null {
  const m = text.match(WAKE);
  return m ? m[1].trim() : null;
}

// Фраза для пам'яті: без регістру, розділових знаків і зайвих пробілів
export function normalizePhrase(s: string): string {
  return stripName(s)
    .toLowerCase()
    .replace(/[’'`ʼ]/g, "'")
    .replace(/ё/g, 'е')
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
}

// Вивчати точне повторення можна лише для «стабільних» команд: перехід, пошук, прокрутка, натискання за назвою.
// Задачі, нотатки, етапи і заповнення полів залежать від дати і слів — їх щоразу розбирає AI з урахуванням історії.
export function isReplayable(steps: Step[]): boolean {
  if (!steps.length) return false;
  return steps.every((s) => {
    if (s.type === 'navigate' || s.type === 'back' || s.type === 'scroll' || s.type === 'search' || s.type === 'point' || s.type === 'submit_form') return true;
    if (s.type === 'click') return !!s.label && !isRiskyLabel(s.label);
    return false;
  });
}

// ---------- Прості правила без AI (миттєво і безкоштовно) ----------

const NAV_VERBS = /^(відкрий|відкрити|перейди|перейти|покажи|показати|іди|йди|зайди|go|open)( на| в| у| до)?\s+/;
// «Збережи», «збережи зміни», «зберегти», «збережіть картку»
const SAVE = /^(збережи|зберегти|збережіть|зберігай|save)( зміни| це| форму| картку| кандидата| вакансію| все)?$/;
// «Знайди кнопку / фільтр / поле …» — це про екран, а не пошук кандидата
const UI_WORDS = /^(кнопк\S*|фільтр\S*|пол[еяі]\S*|розділ\S*|вкладк\S*|меню|де|як|сторінк\S*|форм\S*)(\s|$)/i;
const SEARCH_VERBS = /^(знайди|знайти|шукай|шукати|пошук|search|find)\s+/;

// Українські відмінки: «задачі/задач», «календар/календарі», «кандидатів» — порівнюємо за основою
function stem(w: string): string {
  return w.length > 5 ? w.slice(0, w.length - 2) : w.length > 3 ? w.slice(0, w.length - 1) : w;
}
function words(s: string): string[] {
  return normalizePhrase(s).split(' ').filter((w) => w.length > 1);
}
export function similarity(a: string, b: string): number {
  const wa = words(a).map(stem);
  const wb = words(b).map(stem);
  if (!wa.length || !wb.length) return 0;
  const hit = wa.filter((w) => wb.some((x) => x.startsWith(w) || w.startsWith(x))).length;
  return hit / Math.max(wa.length, wb.length);
}

export function bestMatchScore(target: string, label: string): number {
  return coverage(target, label) * 10 + similarity(target, label);
}

// Частка слів команди, знайдених у назві (з урахуванням відмінків)
function coverage(target: string, label: string): number {
  const wt = words(target).map(stem);
  const wl = words(label).map(stem);
  if (!wt.length || !wl.length) return 0;
  return wt.filter((w) => wl.some((x) => x.startsWith(w) || w.startsWith(x))).length / wt.length;
}

// Найкращий пункт меню: усі сказані слова є в назві; за рівності — точніший збіг, потім вищий у меню
function bestMenu(target: string, menu: PageContext['menu']): { label: string; href: string } | null {
  let best: { label: string; href: string } | null = null;
  let score = 0;
  for (const m of menu) {
    const s = coverage(target, m.label) * 10 + similarity(target, m.label);
    if (s > score) {
      score = s;
      best = m;
    }
  }
  return score >= 6 ? best : null;
}

const SCROLL: [RegExp, 'up' | 'down' | 'top' | 'bottom'][] = [
  [/^(прокрути|гортай|листай|скрол)\w*\s+(вниз|нижче)$|^нижче$|^вниз$/, 'down'],
  [/^(прокрути|гортай|листай|скрол)\w*\s+(вгору|вище|догори)$|^вище$|^вгору$/, 'up'],
  [/^(на початок|нагору|в початок|до початку)( сторінки)?$/, 'top'],
  [/^(в кінець|до кінця|на кінець)( сторінки)?$/, 'bottom'],
];

// Складена команда («знайди … і додай у вакансію …») — завжди для AI, правила її не розберуть
const COMPOUND = /(^|\s)(і|й|та|а потім|потім|після цього|and)\s|[,;]|(^|\s)(додай|признач|перемісти|переведи|створи|зміни|напиши|надішли|видали|постав)(\s|$)/iu;

// Як люди називають розділи інакше, ніж у меню
const SYNONYMS: [RegExp, string][] = [
  [/^(адаптаці\S*|онбординг\S*|опитуван\S*)$/, '/adaptation'],
  [/^(розвит\S*|навчанн\S*|тренінг\S*|заход\S*|конференці\S*|вебінар\S*)$/, '/learning'],
  [/^(ярмар\S*|кар.?єрн\S*( заход\S*)?|дн\S* кар.?єри)$/, '/career-events'],
  [/^(вуз\S*|університет\S*|виш\S*|коледж\S*)$/, '/universities'],
  [/^(проєкт\S*|проект\S*)( участі)?$/, '/growth-projects'],
  [/^(пошт\S*|лист\S*|комунікаці\S*|gmail)$/, '/inbox'],
  [/^(аналітик\S*|звіт\S*|статистик\S*)$/, '/reports'],
  [/^(бюджет\S*|фінанс\S*|витрат\S*( на підбір)?)$/, '/budget'],
  [/^(регулярн\S* платеж\S*|підписк\S*)$/, '/budget/recurring'],
  [/^(календар оплат|оплат\S*)$/, '/budget/calendar'],
  [/^(івент\S*( та проєкт\S*)?|фінансов\S* кабінет\S*)$/, '/budget/events'],
  [/^(чеки?( та документи)?)$/, '/budget/documents'],
  [/^(фінансов\S* звіт\S*|звіт\S* бюджет\S*)$/, '/budget/reports'],
  [/^(профіл\S*|мій профіль|налаштування профілю)$/, '/profile'],
  [/^(задач\S*|мої задачі|справ\S*)$/, '/tasks'],
  [/^(кандидат\S*|баз\S* кандидатів|баз\S*)$/, '/candidates'],
];

export function isCompound(text: string): boolean {
  if (SAVE.test(normalizePhrase(text))) return false; // «збережи зміни» — одна дія
  return COMPOUND.test(stripName(text).replace(/^[^\s]+\s/, ' '));
}

// «Набери / подзвони кандидату Іваненко Марії» → ім'я кандидата; null — кандидат з відкритої картки;
// undefined — це не команда дзвінка
const CALL_VERB = /^(набери|набрати|наберіть|подзвони|подзвонити|подзвоніть|зателефонуй|зателефонувати|зателефонуйте|дзвони|виклич)(\s|$)/i;
export function callTarget(text: string): string | null | undefined {
  const words = stripName(text).trim().replace(/[.,!?]+$/, '').split(/\s+/).filter(Boolean);
  if (!words.length || !CALL_VERB.test(words[0])) return undefined;
  let rest = words.slice(1);
  if (rest[0] && /^(кандидат|кандидатц|кандидатк|на номер|номер)/i.test(rest[0])) rest = rest.slice(1);
  if (rest[0] && /^(йому|їй|цьому|цій|кандидату)$/i.test(rest[0])) rest = rest.slice(1);
  const name = rest.join(' ').trim();
  return name.length >= 2 ? name.slice(0, 200) : null;
}

export function ruleCommand(text: string, ctx: Pick<PageContext, 'menu'>): Plan | null {
  const t = normalizePhrase(text);
  if (!t) return null;
  const call = callTarget(text);
  if (call !== undefined) return { say: '', steps: [{ type: 'call', candidate: call }] };
  // До перевірки на складену команду: «збережи зміни» — не «зміни щось»
  if (SAVE.test(t)) return { say: '', steps: [{ type: 'submit_form' }] };
  if (isCompound(text)) return null;
  if (/^(назад|повернись|поверни назад|крок назад)$/.test(t)) return { say: 'Повертаюсь назад', steps: [{ type: 'back' }] };
  for (const [re, dir] of SCROLL) if (re.test(t)) return { say: '', steps: [{ type: 'scroll', dir }] };
  if (/^(головна|на головну|додому|мій стіл|на мій стіл)$/.test(t)) return { say: 'Головна', steps: [{ type: 'navigate', href: '/' }] };

  const nav = t.match(NAV_VERBS);
  if (nav) {
    const target = t.slice(nav[0].length).replace(/^(розділ|сторінку|сторінка|меню|вкладку|пункт)\s+/, '');
    const home = /^(головн\S*|домашн\S*|дашборд\S*|мій стіл|на мій стіл|стіл)$/.test(target);
    if (home) return { say: 'Головна', steps: [{ type: 'navigate', href: '/' }] };
    const syn = SYNONYMS.find(([re]) => re.test(target));
    if (syn) {
      const m = ctx.menu.find((x) => x.href === syn[1]);
      if (m) return { say: m.label, steps: [{ type: 'navigate', href: m.href }] };
    }
    const m = bestMenu(target, ctx.menu);
    if (m) return { say: m.label, steps: [{ type: 'navigate', href: m.href }] };
    return null; // можливо, це кандидат або вакансія — вирішить AI
  }
  // Просто назва розділу: «календар», «мої задачі»
  const direct = ctx.menu.find((m) => normalizePhrase(m.label) === t);
  if (direct) return { say: direct.label, steps: [{ type: 'navigate', href: direct.href }] };

  const search = t.match(SEARCH_VERBS);
  if (search) {
    const query = text.trim().split(/\s+/).slice(1).join(' ').replace(/^(кандидата|кандидатку|кандидатів|вакансію|вакансії)\s+/i, '').trim();
    if (query.length >= 2 && !UI_WORDS.test(query)) {
      const open = /^(знайди|знайти|шукай)\s+вакансі/i.test(text.trim()) ? 'vacancy' : 'any';
      return { say: '', steps: [{ type: 'search', query: query.slice(0, 100), open }] };
    }
  }
  return null;
}
