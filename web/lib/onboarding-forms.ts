// Конструктор власних опитувальників онбордингу: типи, перевірка, готові шаблони
// (без серверних залежностей — використовується і в браузері)
import type { AQuestion, Answers } from './adaptation';
import { surveyScore } from './adaptation';

export type FormStatus = 'draft' | 'active' | 'closed';
export const FORM_STATUS: Record<FormStatus, { label: string; tone: 'neutral' | 'ok' | 'warn' }> = {
  draft: { label: 'чернетка', tone: 'neutral' },
  active: { label: 'збирає відповіді', tone: 'ok' },
  closed: { label: 'завершено', tone: 'warn' },
};

export type FormQuestion = AQuestion & { required: boolean };
export type OnboardingForm = {
  id: string;
  title: string;
  description: string | null;
  questions: FormQuestion[];
  status: FormStatus;
  anonymous: boolean;
  token: string;
  created_at: string;
  updated_at?: string;
};
export type FormResponse = {
  id: string;
  form_id: string;
  respondent_name: string | null;
  questions: AQuestion[];
  answers: Answers;
  filled_by: 'link' | 'hr';
  created_at: string;
};

export const MAX_QUESTIONS = 60;
const KINDS = ['scale', 'text', 'choice', 'yesno'] as const;

export function newQuestionId() {
  return `q${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

// Перевірка опитувальника з конструктора
export function cleanForm(input: { title?: unknown; description?: unknown; anonymous?: unknown; status?: unknown; questions?: unknown }):
  | { error: string }
  | { form: { title: string; description: string | null; anonymous: boolean; status: FormStatus; questions: FormQuestion[] } } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length < 2 || title.length > 200) return { error: 'Назва опитувальника — від 2 до 200 символів' };
  const description = typeof input.description === 'string' && input.description.trim() ? input.description.trim().slice(0, 2000) : null;
  const status: FormStatus = input.status === 'draft' || input.status === 'closed' ? input.status : 'active';
  const raw = Array.isArray(input.questions) ? input.questions : [];
  if (raw.length > MAX_QUESTIONS) return { error: `Не більше ${MAX_QUESTIONS} питань` };
  const ids = new Set<string>();
  const questions: FormQuestion[] = [];
  for (const [i, q] of raw.entries()) {
    const r = (q ?? {}) as Record<string, unknown>;
    const text = typeof r.text === 'string' ? r.text.trim() : '';
    if (!text) continue; // порожні рядки конструктора просто пропускаємо
    if (text.length < 3 || text.length > 500) return { error: `Питання ${i + 1}: текст — від 3 до 500 символів` };
    const kind = KINDS.includes(r.kind as (typeof KINDS)[number]) ? (r.kind as FormQuestion['kind']) : 'scale';
    const options =
      kind === 'choice'
        ? [...new Set((Array.isArray(r.options) ? r.options : []).map((o) => String(o ?? '').trim().slice(0, 100)).filter(Boolean))].slice(0, 12)
        : [];
    if (kind === 'choice' && options.length < 2) return { error: `Питання «${text.slice(0, 60)}»: вкажіть щонайменше 2 варіанти відповіді` };
    let id = typeof r.id === 'string' && /^[a-z0-9_-]{2,40}$/i.test(r.id) ? r.id : newQuestionId();
    while (ids.has(id)) id = newQuestionId();
    ids.add(id);
    questions.push({ id, round: 0, sort_order: questions.length + 1, text, kind, options, required: r.required === undefined ? kind !== 'text' : Boolean(r.required) });
  }
  if (status !== 'draft' && !questions.length) return { error: 'Додайте хоча б одне питання (або збережіть як чернетку)' };
  return { form: { title, description, anonymous: Boolean(input.anonymous), status, questions } };
}

// Підсумок по опитувальнику для плитки на дашборді
export function formSummary(responses: Pick<FormResponse, 'questions' | 'answers' | 'created_at'>[]) {
  const scores = responses.map((r) => surveyScore({ round: 0, questions: r.questions, answers: r.answers })).filter((x): x is number => x != null);
  const weekAgo = Date.now() - 7 * 86400_000;
  return {
    count: responses.length,
    avg: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
    week: responses.filter((r) => new Date(r.created_at).getTime() >= weekAgo).length,
    last: responses.reduce<string | null>((m, r) => (!m || r.created_at > m ? r.created_at : m), null),
  };
}

// Відповіді по днях за останні N днів — для міні-графіка на плитці
export function dailyCounts(responses: Pick<FormResponse, 'created_at'>[], days = 14, now = new Date()): number[] {
  const out = new Array(days).fill(0);
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(d);
  const keys = Array.from({ length: days }, (_, i) => day(new Date(now.getTime() - (days - 1 - i) * 86400_000)));
  const idx = new Map(keys.map((k, i) => [k, i]));
  for (const r of responses) {
    const i = idx.get(day(new Date(r.created_at)));
    if (i != null) out[i] += 1;
  }
  return out;
}

type TQ = Pick<FormQuestion, 'text' | 'kind'> & { options?: string[]; required?: boolean };
export const FORM_TEMPLATES: { key: string; title: string; description: string; questions: TQ[] }[] = [
  {
    key: 'day1',
    title: 'Перший робочий день',
    description: 'Коротке опитування в кінці першого дня: чи все готово до роботи і чи зрозуміло, що робити далі.',
    questions: [
      { text: 'Чи було готове ваше робоче місце (стіл, техніка, доступи)?', kind: 'yesno' },
      { text: 'Наскільки тепло вас зустріла команда?', kind: 'scale' },
      { text: 'Наскільки зрозуміло, що від вас очікують у перший тиждень?', kind: 'scale' },
      { text: 'Хто допомагав вам сьогодні найбільше?', kind: 'text', required: false },
      { text: 'Чого вам сьогодні не вистачило?', kind: 'text', required: false },
    ],
  },
  {
    key: 'week1',
    title: 'Перший тиждень',
    description: 'Як минув перший тиждень: навчання, наставник, команда.',
    questions: [
      { text: 'Як оцінюєте свій перший тиждень загалом?', kind: 'scale' },
      { text: 'Наскільки корисним було навчання і вступні зустрічі?', kind: 'scale' },
      { text: 'Як оцінюєте допомогу наставника / керівника?', kind: 'scale' },
      { text: 'Чи отримали ви всі потрібні документи й інструкції?', kind: 'yesno' },
      { text: 'Як ви почуваєтеся в команді?', kind: 'choice', options: ['Як удома', 'Добре', 'Поки звикаю', 'Некомфортно'] },
      { text: 'Що варто покращити для наступних новачків?', kind: 'text', required: false },
    ],
  },
  {
    key: 'mentor',
    title: 'Відгук про наставника',
    description: 'Новачок оцінює роботу свого наставника — це допоможе наставникам ставати кращими.',
    questions: [
      { text: 'Наставник був доступний, коли потрібна була допомога?', kind: 'scale' },
      { text: 'Наскільки зрозуміло наставник пояснює завдання?', kind: 'scale' },
      { text: 'Чи проводив наставник регулярні зустрічі з вами?', kind: 'choice', options: ['Щодня', 'Кілька разів на тиждень', 'Рідко', 'Ні'] },
      { text: 'Чи порекомендуєте цього наставника іншим новачкам?', kind: 'yesno' },
      { text: 'Що б ви порадили наставнику?', kind: 'text', required: false },
    ],
  },
  {
    key: 'manager',
    title: 'Опитування для керівника новачка',
    description: 'Керівник оцінює, як новий працівник проходить адаптацію.',
    questions: [
      { text: 'Як швидко новачок опановує свої обов’язки?', kind: 'scale' },
      { text: 'Як оцінюєте якість його / її роботи?', kind: 'scale' },
      { text: 'Наскільки добре новачок взаємодіє з командою?', kind: 'scale' },
      { text: 'Чи готовий новачок працювати самостійно?', kind: 'choice', options: ['Так', 'Майже', 'Ще потрібна допомога', 'Ні'] },
      { text: 'Рекомендуєте залишити працівника після випробувального терміну?', kind: 'yesno' },
      { text: 'Коментар керівника', kind: 'text', required: false },
    ],
  },
];

export function templateQuestions(key: string): FormQuestion[] {
  const t = FORM_TEMPLATES.find((x) => x.key === key);
  return (t?.questions ?? []).map((q, i) => ({
    id: newQuestionId(),
    round: 0,
    sort_order: i + 1,
    text: q.text,
    kind: q.kind,
    options: q.options ?? [],
    required: q.required ?? q.kind !== 'text',
  }));
}
