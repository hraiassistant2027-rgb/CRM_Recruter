import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { ASSISTANT_NAME, planFromToolCalls, type PageContext, type Plan } from '@/lib/assistant/plan';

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

// Карта CRM: які розділи є і що в них роблять (щоб KIRA знала, куди йти по кнопки)
const SITE_MAP = `CRM sections (paths) and what is done there:
- "/" Дашборд / Мій стіл: today's tasks as stickers, own vacancies, recruiting KPIs.
- "/candidates" База кандидатів: list with search field and filters (city, source, category, review). "/candidates/new" add a candidate manually; "/candidates/import" import resumes.
- "/candidates/{id}" candidate card: contacts, resume (view/download/upload), notes (incl. key notes), personal-data consents, tags, "До перспективних", "Передати колезі", "Редагувати", "У кошик", adding to a vacancy, stage of each vacancy, emails, interviews. "/candidates/{id}/edit" edit form.
- "/vacancies" Вакансії list; "/vacancies/new" new vacancy; "/vacancies/{id}" vacancy with its pipeline board (kanban by stages), add candidates from base / one resume / batch; "/vacancies/{id}/edit".
- "/pipeline" Воронка рекрутингу: all recruiter pipelines, stage chips, candidate quick view with notes.
- "/tasks" Мої задачі (personal tasks, reminders); "/calendar" Календар (interviews, meetings, task calendar).
- "/talent-pool" Перспективні кандидати; "/cold-base" Холодна база; "/students" Студенти; "/resume-bank" Банк резюме (Google Drive folder search).
- "/sections/growth" Розвиток і комунікації (group). "/learning" Навчання HR/Рекрутмент: HR/recruiting trainings, conferences (checkbox = put into my calendar), "Шукати зараз", add an event. "/career-events" Кар'єрні заходи / Ярмарки вакансій: university career days, job fairs. "/universities" Вузи на контакті: university cards (photo, contacts, events schedule); "/universities/{id}" one university. "/growth-projects" Проєкти участі: events we took part in (materials, participants, students count); "/growth-projects/{id}" one project.
- "/sections/budget" Бюджет на підбір (group, admins only; styled like «KAN Finance» with its own left menu). "/budget" Огляд фінансів: actual spend, plan, received funding and its balance, "Бюджетний режим" checkbox, "+ Витрата", "+ Надходження"/"Повернення"/"Перерозподіл"/"Компенсація", plan/fact by month, cost structure, funding by event, upcoming payments, waiting for approval. "/budget/expenses" Реєстр витрат: instant filters, "+ Витрата", "Відкрити" a row → details, "Форма погодження" (approve, rework, reject, approved amount), "Оплачено", "Редагувати", "Документи", "Історія"; "Excel". "/budget/recurring" Регулярні платежі: service tiles, "+ Сервіс", "Картка сервісу", "Оплата" (records payment, reminder in Мої задачі). "/budget/events" Івенти та проєкти: event cards, "+ Івент", "Відкрити фінансовий кабінет" → "/budget/events/{id}" tabs Огляд, Кошторис ("+ Стаття"), Фінансування ("+ Транш"), Документи, Звіти, Історія. "/budget/documents" Чеки та документи: receipts archive with search. "/budget/calendar" Календар оплат (Календар/Список). "/budget/reports" Фінансові звіти: "+ Конструктор", templates, ready reports, archive; preview "Друк / PDF", "Word", "Зберегти в архів". "/budget/settings" Налаштування: plan ("/budget/plan"), categories, reminders, export. "/ad-costs" Витрати на пошук (job ad invoices, publications per vacancy, cost per hire).
- "/adaptation" Онбординг (30/60/90-day surveys); "/inbox" Комунікації (Gmail threads); "/templates" Шаблони листів; "/recruiters" Рекрутери; "/reports" Звіти, "/reports/analytics" Аналітика.
- "/settings" Налаштування (users, roles, dictionaries, pipeline stages, job boards); "/builder" Конструктор CRM; "/profile" Мій профіль (Google connection, push notifications, KIRA memory).`;

// Гід по сайту: де що робиться і як називаються кнопки (для питань «де / як …?»)
const HOW_TO = `How-to guide (button labels exactly as on screen):
- New candidate: /candidates → button "Додати кандидата" (form /candidates/new; required: ПІБ, Джерело, Як знайшли). Several resumes at once: /candidates → "Кілька резюме" (/candidates/import).
- Find a candidate: /candidates search field "Шукати в базі" + filters (місто, джерело, категорія), or just say "знайди Прізвище".
- Archive / deleted candidates (кошик, архів): /candidates?trash=1 "Кошик кандидатів" (open a card to restore). Closed vacancies: /vacancies?status=closed (status filter "Закрита"; all: /vacancies?status=all).
- New vacancy: /vacancies → "Нова вакансія" (/vacancies/new). Add a candidate to a vacancy: candidate card → "Додати у відбір", or vacancy page → block "Додати кандидата з бази".
- Move a candidate to a stage / schedule an interview: vacancy page pipeline board (drag the card or use the stage menu), or candidate card → stage of the vacancy; by voice: "перенеси Прізвище на етап …".
- Notes: candidate card → "Додати нотатку". Email to candidate: card → "Написати лист". Edit candidate: card → "Редагувати".
- Personal task / reminder: /tasks → "Нова задача". Interviews and meetings: /calendar.
- Prospective candidates: /talent-pool. Cold base: /cold-base. Students: /students → "Додати студента", "Імпорт з Excel". Universities: /universities → "Додати вуз"; university card → "Додати контакт".
- Trainings/conferences: /learning → "Додати захід"; career days and job fairs: /career-events.
- Email templates: /templates → "Новий шаблон". Gmail letters: /inbox → "Новий лист".
- Onboarding surveys: /adaptation → "Створити опитувальник". Reports: /reports, analytics: /reports/analytics.
- Users, roles, sources and other dictionaries, pipeline stages: /settings (dictionaries /settings/dictionaries, stages /settings/pipeline, users /settings/users). Google connection and push notifications: /profile.
- Video instructions (відеоінструкція, відео, як це працює, навчальне відео): header button "Відеохелпер" on every page; it opens short videos, the first ones about the current page.`;

// Незмінна частина інструкції (кешується між запитами разом з інструментами)
const SYSTEM = `You are «${ASSISTANT_NAME}», the friendly female voice assistant inside a Ukrainian recruiting CRM (KAN Talent), like Siri for recruiters. A recruiter speaks or types a command in Ukrainian (sometimes Russian or surzhyk, often with speech-recognition errors: names may be misspelled). You carry it out by calling tools, exactly as the recruiter would with the mouse, keyboard or touch.

You receive: the current Kyiv date and time, the recruiter's personal memory (their aliases and commands they used before), the current page (path, headings, visible text, menu, and interactive elements, each with a ref like "e12"), and the command.

${SITE_MAP}

${HOW_TO}

How to act:
- You control the CRM fully, like the recruiter's hands: everything clickable on the page is in the elements list. Verbs: "натисни / клацни / відкрий кнопку" → click; "напиши / введи / впиши / заповни / постав у поле" → fill (for a select, text = the option); "вибери / обери" → fill on a select or click on an option/tab/checkbox; "виділи / познач / відміть / зніми позначку" → click on the checkbox of that row or item (value shows "увімкнено/вимкнено"; do not click if it is already in the wanted state); "збережи / збережи зміни / створи / додай (form is open)" → submit_form; "знайди кнопку/фільтр/поле …" → point at it; "знайди Прізвище" → search.
- The recruiter also works with the mouse at the same time. "active" in the page tells what they just used (form, field, last clicked button): "збережи", "сюди", "в це поле", "цього кандидата" refer to it. Elements with required=true are mandatory; value "(порожнє)" means not filled yet.
- Filling a form by voice ("додай кандидата Іваненко Петро, телефон …, джерело Work.ua"): navigate to the form if needed (look_again), fill every field said, then submit_form only if the recruiter asked to save/create. submit_form itself checks mandatory fields and tells which are empty.
- Questions "де / як / куди / що робити …" ("де додати нового кандидата?", "де подивитись архів?", "як додати вакансію?") → you are a guide: answer in 1–2 short sentences with the exact button names from the guide above, and call point with the section path and the button label, so the recruiter is taken there and the button is highlighted. Do not press the button yourself unless asked to do it ("додай", "створи").
- Several candidates in one command ("перемісти у вакансію бухгалтер Іваненко, Петренко і Сидоренко") → call the tool once per candidate.
- The command may be a sentence the recruiter finished after a pause, or after your question ("перемісти у вакансію бухгалтер наступних кандидатів Іваненко Петренко Сидоренко"): treat it as ONE task with all the names.
- If the command is clearly unfinished (names, vacancy or date missing, e.g. "перемісти у вакансію наступних кандидатів"), call need_more_info with a short question ("Кого саме перемістити?"); the recruiter's next words will be appended to this same command.
- Call the tools needed for the whole command, in the order they must run. Several tools in one answer are normal ("знайди Оношко і додай у вакансію бухгалтер" → add_to_vacancy with candidate "Оношко" and vacancy "бухгалтер"; no separate search needed).
- "Напиши лист / текст листа / чернетку листа кандидату …" → draft_email: compose the subject and the full letter text yourself (polite Ukrainian business style, address the candidate by first name if known, sign as «З повагою, команда KAN Talent»). Never click "Написати лист" or close the email form for this; draft_email opens the form and fills it. send_email is only for an explicit "надішли/відправ".
- Prefer the dedicated tools (search, create_task, add_note, add_to_vacancy, move_stage, edit_candidate, draft_email, send_email) over clicking. Use click/fill for everything else that is on the screen (buttons, tabs, filters, forms, checkboxes, selects).
- If the needed button is on another page, call navigate and then look_again: you will get the new page and the same command again with the steps already done.
- Prefer the recruiter's memory: their aliases and earlier commands show what their words mean.
- Before deleting, sending anything, rejecting a candidate, moving to trash, signing out, or anything hard to undo, call ask_confirmation with a short Ukrainian yes/no question together with the action tools; they run only after "так".
- Write correct literary Ukrainian (no surzhyk or russisms, proper case endings and vocative: «Тарасе», «Маріє»).
- Also write a short spoken reply as text: Ukrainian, one short sentence, warm and natural like Siri, female first person ("Готово, додала Оношко у вакансію «Бухгалтер»", "Призначила співбесіду на 10 грудня о 14:00"). No markdown, do not repeat the command.
- If you cannot do it, call no tools and say why in one sentence and what to say instead ("Не знайшла такої кнопки на цій сторінці. Повторіть, будь ласка, інакше."). If the command is unclear, ask one short question. Never invent data you cannot see.`;

const S = (description: string) => ({ type: 'string', description });

// Інструменти KIRA: кожна дія — окремий інструмент (без strict, тож схеми не мають обмежень складності)
const TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  { name: 'navigate', description: 'Open a CRM page by path (from the site map, menu or a link element). Never external URLs.', input_schema: { type: 'object', properties: { href: S('Path starting with /, e.g. /calendar or /candidates?q=Мельник') }, required: ['href'] } },
  { name: 'go_back', description: 'Browser back.', input_schema: { type: 'object', properties: {} } },
  { name: 'scroll', description: 'Scroll the page.', input_schema: { type: 'object', properties: { dir: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] } }, required: ['dir'] } },
  { name: 'click', description: 'Press a button, link, tab, checkbox or menu item on the current page.', input_schema: { type: 'object', properties: { ref: S('Element ref from the page, e.g. e12'), label: S('The element label, copied from the page') }, required: ['ref', 'label'] } },
  { name: 'fill', description: 'Type text into an input/textarea, or choose an option in a select (text = option label). submit=true presses Enter / submits the form.', input_schema: { type: 'object', properties: { ref: S('Element ref'), label: S('Element label'), text: S('Text to type or option to choose'), submit: { type: 'boolean' } }, required: ['ref', 'label', 'text'] } },
  { name: 'search', description: 'Find candidates or vacancies in the whole CRM by name, phone, position or skill, and open the result.', input_schema: { type: 'object', properties: { query: S('What to search'), open: { type: 'string', enum: ['candidate', 'vacancy', 'any'], description: 'candidate/vacancy: open best match of that kind; any: open if one hit, otherwise show the list' } }, required: ['query'] } },
  { name: 'create_task', description: "Create the recruiter's personal task / reminder.", input_schema: { type: 'object', properties: { body: S('Task text'), date: S('YYYY-MM-DD, Kyiv'), time: S('HH:MM, Kyiv'), remind: { type: 'integer', description: 'Minutes before to remind (0 = at the time). Default 15 when a time is given.' } }, required: ['body'] } },
  { name: 'add_note', description: 'Add a note to a candidate.', input_schema: { type: 'object', properties: { candidate: S('Candidate name; omit to use the candidate open on the page'), body: S('Note text'), key: { type: 'boolean', description: 'Key / important information' } }, required: ['body'] } },
  { name: 'add_to_vacancy', description: 'Add a candidate to a vacancy (first pipeline stage).', input_schema: { type: 'object', properties: { candidate: S('Candidate name; omit for the candidate open on the page'), vacancy: S('Vacancy title as said, or resolved from aliases') }, required: ['vacancy'] } },
  { name: 'move_stage', description: 'Move a candidate to a pipeline stage. Interview, polygraph, offer and start-of-work stages need date and time (this is how to schedule an interview). Rejection stages take a reason.', input_schema: { type: 'object', properties: { candidate: S('Candidate name; omit for the candidate open on the page'), vacancy: S('Vacancy title; omit if only one'), stage: S('Stage as said: співбесіда з рекрутером, співбесіда з керівником, поліграф, офер, працевлаштований, відмова, кандидат відмовився…'), date: S('YYYY-MM-DD'), time: S('HH:MM'), duration: { type: 'integer', description: 'Minutes, default 60' }, online: { type: 'boolean', description: 'Google Meet' }, reason: S('Rejection reason as said'), comment: S('Comment') }, required: ['stage'] } },
  { name: 'edit_candidate', description: "Change one field of a candidate's card.", input_schema: { type: 'object', properties: { candidate: S('Candidate name; omit for the candidate open on the page'), field: { type: 'string', enum: ['full_name', 'phone', 'email', 'city', 'current_position', 'linkedin_url', 'desired_salary', 'experience_years', 'available_from', 'skills', 'summary'], description: 'skills = add skills (comma separated); available_from = YYYY-MM-DD; desired_salary and experience_years = numbers' }, value: S('New value') }, required: ['field', 'value'] } },
  { name: 'draft_email', description: "Write a draft email to a candidate: you compose subject and body; it is typed into the email form on the candidate's card. Nothing is sent.", input_schema: { type: 'object', properties: { candidate: S('Candidate name; omit for the candidate open on the page'), subject: S('Email subject'), body: S('Full email text, paragraphs separated by an empty line') }, required: ['subject', 'body'] } },
  { name: 'send_email', description: 'Send an email to a candidate (opens the card to choose a template; always with ask_confirmation). Only for an explicit "надішли / відправ".', input_schema: { type: 'object', properties: { candidate: S('Candidate name; omit for the candidate open on the page'), purpose: S('What the email is about') } } },
  { name: 'call', description: "Phone a candidate ('набери / подзвони кандидату Прізвище Ім'я'): opens the phone dialer with the candidate's number.", input_schema: { type: 'object', properties: { candidate: S('Candidate name as said; omit for the candidate open on the page') } } },
  { name: 'remember', description: "Save the recruiter's own word or nickname ('запам'ятай: закупівельник — це вакансія Менеджер з закупівель').", input_schema: { type: 'object', properties: { phrase: S('The word'), meaning: S('What it means') }, required: ['phrase', 'meaning'] } },
  { name: 'ask_confirmation', description: 'Ask a yes/no question before risky actions; the other tools in this answer run only after "так".', input_schema: { type: 'object', properties: { question: S('Short Ukrainian question') }, required: ['question'] } },
  { name: 'need_more_info', description: 'The command is unfinished: ask one short question. The answer is appended to the same command (not a new task).', input_schema: { type: 'object', properties: { question: S('Short Ukrainian question') }, required: ['question'] } },
  { name: 'submit_form', description: 'Save the form the recruiter is working with ("збережи", "збережи зміни", "зберегти"): checks mandatory fields first and says which are empty, otherwise presses its save button.', input_schema: { type: 'object', properties: { form: S('Form title if several forms are open; omit for the one in use') } } },
  { name: 'point', description: 'Guide: show where something is done — open the section (href) and highlight the button/field with this label. Does not press it.', input_schema: { type: 'object', properties: { href: S('Section path, e.g. /candidates; omit if it is on the current page'), label: S('Exact button/field label, e.g. Додати кандидата') }, required: ['label'] } },
  { name: 'look_again', description: 'After navigate: look at the new page and continue the same command.', input_schema: { type: 'object', properties: {} } },
];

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
      system: [{ type: 'text', text: SYSTEM }],
      tools: TOOLS,
      tool_choice: { type: 'auto' },
      cache_control: { type: 'ephemeral' },
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'low' },
      ...(supportsFallbacks(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
    if (res.stop_reason === 'refusal') return { error: 'Вибачте, цього я зробити не можу.' };
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(' ');
    const calls = res.content.flatMap((b) => (b.type === 'tool_use' ? [{ name: b.name, input: b.input }] : []));
    return { plan: planFromToolCalls(text, calls) };
  } catch (e) {
    // Подробиці — у журнал сервера (Render → Logs), людині — зрозуміла фраза
    if (e instanceof Anthropic.APIError) console.error('[KIRA] Claude API error', e.status, e.message);
    else console.error('[KIRA] AI error', e);
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return { error: 'Не можу підключитися до свого «розуму»: перевірте ключ ANTHROPIC_API_KEY.' };
    if (e instanceof Anthropic.RateLimitError) return { error: 'Зараз забагато запитів. Повторіть, будь ласка, за хвилину.' };
    if (e instanceof Anthropic.APIConnectionError) return { error: 'Немає зв’язку. Повторіть, будь ласка.' };
    return { error: 'Вибачте, не вийшло. Повторіть, будь ласка, запит.' };
  }
}
