import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { ASSISTANT_NAME, cleanPlan, type PageContext, type Plan } from '@/lib/assistant/plan';

// Модель можна змінити змінною середовища ASSISTANT_MODEL (наприклад, claude-opus-5-5 — точніше, але повільніше і дорожче)
export const DEFAULT_ASSISTANT_MODEL = 'claude-haiku-5-5'; // обрала Анна 09.12.2026: швидкість важливіша

export function assistantModel(): string {
  return (process.env.ASSISTANT_MODEL ?? '').trim() || DEFAULT_ASSISTANT_MODEL;
}

export function aiConfigured(): boolean {
  return !!(process.env.ANTHROPIC_API_KEY ?? '').trim();
}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ timeout: 25_000, maxRetries: 1 });
  return client;
}

export type RecruiterMemory = {
  aliases: { phrase: string; meaning: string }[];
  history: { phrase: string; meaning: string; uses: number }[];
};

// Незмінна частина інструкції (кешується між запитами)
const SYSTEM = `You are «${ASSISTANT_NAME}», the voice assistant inside a Ukrainian recruiting CRM (KAN Talent). A recruiter speaks or types a command in Ukrainian (sometimes Russian or surzhyk, often with speech-recognition errors). You turn it into a short plan of actions that the CRM executes for them, exactly as if they used the mouse, keyboard or touch.

You receive: the current Kyiv date and time, the recruiter's personal memory (their own words/aliases and commands they used before), the current page (path, headings, visible text, the menu, and interactive elements, each with a ref like "e12"), and the command.

Actions (the "steps" array, executed in order):
- navigate {href}: open a CRM page. Use hrefs from the menu or from link elements; never invent external URLs. Useful paths: "/" home/desk, "/candidates", "/candidates/new", "/candidates?q=TEXT" (candidate list filtered), "/vacancies", "/pipeline", "/tasks", "/calendar", "/profile".
- back: browser back. scroll {dir: up|down|top|bottom}.
- click {ref, label}: press a button/link/tab/checkbox on the current page. Always copy the element's label too.
- fill {ref, label, text, submit}: type text into an input/textarea, or choose an option in a select (text = option label). submit=true presses Enter / submits the form after typing. Use this for the page's search fields and filters.
- search {query, open}: find candidates/vacancies across the CRM by name, phone, position or skill. open="candidate" opens the best candidate match, "vacancy" the best vacancy, "any" decides by itself (if exactly one hit it opens it, otherwise it shows the list).
- create_task {body, date, time, remind}: the recruiter's personal task/reminder. date YYYY-MM-DD and time HH:MM in Kyiv time (resolve "завтра", "в п'ятницю", "через 2 години"); remind = minutes before (0 = at the time); null when not said. If a time is said, remind defaults to 15 unless they say otherwise.
- add_note {candidate, body, key}: note on a candidate. candidate = the name; leave null to use the candidate open on the current page. key=true when they say it is key/important information.
- add_to_vacancy {candidate, vacancy}: add a candidate to a vacancy (start of its pipeline). candidate null = the one on the current page. vacancy = the title as said (or from the recruiter's aliases).
- move_stage {candidate, vacancy, stage, comment, date, time, duration, online, reason}: move a candidate to a pipeline stage (stage name as said, e.g. "співбесіда з рекрутером", "співбесіда з керівником", "поліграф", "офер", "працевлаштований", "відмова"). candidate null = the one on the current page; vacancy null = their only/most recent vacancy. Interview, polygraph, offer and start-of-work stages need a scheduled date and time: use this step to schedule an interview ("признач співбесіду на 10 число о 11" → stage "співбесіда", date, time); duration in minutes (default null = 60); online=true for Google Meet / онлайн. If the date or time is missing for such a stage, ask for it in "say" instead. For "відмова"/"кандидат відмовився" put the reason as said in "reason".
- If one command needs several actions (e.g. "додай Олену у вакансію бухгалтер і признач співбесіду на 10 о 14"), return all steps in order.
- remember {phrase, meaning}: when the recruiter teaches you a word ("запам'ятай: закупівельник — це вакансія Менеджер з закупівель") or when you resolve a personal nickname they used for a vacancy/candidate/page, save it.
- say {text}: answer a question from what is on the screen (e.g. "скільки кандидатів на етапі співбесіди?"). Do not invent data you cannot see.

Rules:
- Prefer the recruiter's memory: their aliases and earlier commands tell you what their words mean. Personal vocabulary beats general guesses.
- Use refs only from the given element list. If the needed button is not on this page, first navigate there and set "continue": true — you will get the new page and the same command again with the steps already done.
- Deleting, sending emails/messages, archiving, rejecting a candidate, signing out, or anything hard to undo: put a short Ukrainian yes/no question in "confirm" (e.g. "Видалити кандидата Мельник Анжела?"). Never invent such actions the recruiter did not ask for.
- If the command is unclear or impossible, return no steps and ask a short clarifying question in "say".
- "say" is spoken aloud: Ukrainian, at most one short sentence, no markdown, female first person is fine ("Відкрила", "Створила задачу на завтра о 10:00"). Do not repeat the command.
- Fill every field of every step; use null for fields that do not apply to that step type.`;

const nullable = (type: string) => ({ type: [type, 'null'] });

// Плоска схема кроку: так структурований вивід надійніший; зайві поля — null
const STEP_JSON = {
  type: 'object',
  additionalProperties: false,
  properties: {
    type: { type: 'string', enum: ['navigate', 'back', 'scroll', 'click', 'fill', 'search', 'create_task', 'add_note', 'add_to_vacancy', 'move_stage', 'remember', 'say'] },
    href: nullable('string'),
    dir: { type: ['string', 'null'], enum: ['up', 'down', 'top', 'bottom', null] },
    ref: nullable('string'),
    label: nullable('string'),
    text: nullable('string'),
    submit: nullable('boolean'),
    query: nullable('string'),
    open: { type: ['string', 'null'], enum: ['candidate', 'vacancy', 'any', null] },
    body: nullable('string'),
    date: nullable('string'),
    time: nullable('string'),
    remind: nullable('integer'),
    candidate: nullable('string'),
    vacancy: nullable('string'),
    stage: nullable('string'),
    comment: nullable('string'),
    duration: nullable('integer'),
    online: nullable('boolean'),
    reason: nullable('string'),
    key: nullable('boolean'),
    phrase: nullable('string'),
    meaning: nullable('string'),
  },
  required: ['type', 'href', 'dir', 'ref', 'label', 'text', 'submit', 'query', 'open', 'body', 'date', 'time', 'remind', 'candidate', 'vacancy', 'stage', 'comment', 'duration', 'online', 'reason', 'key', 'phrase', 'meaning'],
};

const PLAN_JSON = {
  type: 'object',
  additionalProperties: false,
  properties: {
    say: { type: 'string' },
    steps: { type: 'array', items: STEP_JSON },
    confirm: nullable('string'),
    continue: { type: 'boolean' },
  },
  required: ['say', 'steps', 'confirm', 'continue'],
};

function kyivNow(): string {
  return new Intl.DateTimeFormat('uk-UA', {
    timeZone: 'Europe/Kyiv',
    weekday: 'long',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date());
}

function isoTodayKyiv(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// Резервна модель при відмові — підтримують лише моделі Opus/Sonnet/Fable
function supportsFallbacks(model: string): boolean {
  return /^claude-(opus-5|sonnet-5-5|fable-5)/.test(model);
}

export async function planWithAI(input: {
  command: string;
  page: PageContext;
  memory: RecruiterMemory;
  done?: string[];
}): Promise<{ plan?: Plan; error?: string }> {
  if (!aiConfigured()) return { error: 'no-key' };
  const model = assistantModel();
  const user = [
    `Now (Kyiv): ${kyivNow()} (ISO date ${isoTodayKyiv()})`,
    `Recruiter's aliases: ${JSON.stringify(input.memory.aliases)}`,
    `Recruiter's earlier commands (phrase → what it did, uses): ${JSON.stringify(input.memory.history)}`,
    `Current page: ${JSON.stringify(input.page)}`,
    input.done?.length ? `Steps already done for this command: ${JSON.stringify(input.done)}` : '',
    `Command: «${input.command}»`,
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    const res = await anthropic().beta.messages.create({
      model,
      max_tokens: 4000,
      system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: PLAN_JSON } },
      ...(supportsFallbacks(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
    if (res.stop_reason === 'refusal') return { error: 'Не можу виконати цю команду.' };
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    return { plan: cleanPlan(JSON.parse(text)) };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { error: 'AI-ключ недійсний — перевірте ANTHROPIC_API_KEY.' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'AI зараз перевантажений, спробуйте за хвилину.' };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'Немає зв’язку з AI. Спробуйте ще раз.' };
    if (e instanceof Anthropic.APIError) return { error: `AI повернув помилку (${e.status ?? '—'}).` };
    if (e instanceof SyntaxError) return { error: 'Не зрозуміла відповідь AI. Спробуйте сказати інакше.' };
    throw e;
  }
}
