// Анкети адаптації: типи і підрахунок результатів (без серверних залежностей — використовується і в браузері)

// required: для власних опитувальників (конструктор). Не задано — оцінки/варіанти обов’язкові, текст ні.
export type AQuestion = { id: string; round: number; sort_order: number; text: string; kind: 'scale' | 'text' | 'choice' | 'yesno'; options: string[]; required?: boolean };
export type Answers = Record<string, string | number>;

export const KIND_LABELS: Record<AQuestion['kind'], string> = {
  scale: 'оцінка 1–5',
  text: 'текст',
  choice: 'варіанти',
  yesno: 'так / ні',
};

export type Round = 1 | 2 | 3;
export const ROUNDS: Round[] = [1, 2, 3];
// Анкети онбордингу: через 30, 60 і 90 днів після виходу на роботу
export const ROUND_DAYS: Record<number, number> = { 1: 30, 2: 60, 3: 90 };
export const roundLabel = (r: number) => `${ROUND_DAYS[r] ?? r * 30} днів`;

export function questionsFor(all: AQuestion[], round: Round): AQuestion[] {
  return all.filter((q) => q.round === 0 || q.round === round).sort((a, b) => a.sort_order - b.sort_order);
}

// Перевірка відповідей: оцінки 1–5, варіанти — лише зі списку, текст до 3000 символів
export function cleanAnswers(questions: AQuestion[], raw: Record<string, unknown>): { answers: Answers; missing: string[] } {
  const answers: Answers = {};
  const missing: string[] = [];
  for (const q of questions) {
    const v = raw[q.id];
    const required = q.required ?? q.kind !== 'text';
    let value: string | number | null = null;
    if (q.kind === 'scale') {
      const n = Number(v);
      if (v !== '' && v != null && Number.isInteger(n) && n >= 1 && n <= 5) value = n;
    } else if (q.kind === 'yesno') {
      if (v === 'yes' || v === 'no') value = v;
    } else if (q.kind === 'choice') {
      if (typeof v === 'string' && q.options.includes(v)) value = v;
    } else if (typeof v === 'string' && v.trim()) value = v.trim().slice(0, 3000);
    if (value != null) answers[q.id] = value;
    else if (required) missing.push(q.text);
  }
  return { answers, missing };
}

export type SurveyResult = { round: number; questions: AQuestion[] | null; answers: Answers | null };

// Середня оцінка по анкеті (лише питання-оцінки)
export function surveyScore(s: SurveyResult): number | null {
  if (!s.answers || !s.questions) return null;
  const nums = s.questions.filter((q) => q.kind === 'scale').map((q) => Number(s.answers![q.id])).filter((n) => n >= 1 && n <= 5);
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

// Середні оцінки по кожному питанню: { текст питання → { 1: avg, 2: avg, n1, n2 } }
export function questionAverages(surveys: SurveyResult[]) {
  const map = new Map<string, { text: string; order: number; sum: number[]; n: number[] }>();
  for (const s of surveys) {
    if (!s.answers || !s.questions) continue;
    for (const q of s.questions) {
      if (q.kind !== 'scale') continue;
      const v = Number(s.answers[q.id]);
      if (!(v >= 1 && v <= 5)) continue;
      const key = q.text.trim().toLowerCase();
      const row = map.get(key) ?? { text: q.text, order: q.sort_order, sum: [0, 0, 0], n: [0, 0, 0] };
      const i = Math.min(2, Math.max(0, s.round - 1));
      row.sum[i] += v;
      row.n[i] += 1;
      map.set(key, row);
    }
  }
  return [...map.values()]
    .sort((a, b) => a.order - b.order)
    .map((r) => ({
      text: r.text,
      avg1: r.n[0] ? r.sum[0] / r.n[0] : null,
      avg2: r.n[1] ? r.sum[1] / r.n[1] : null,
      avg3: r.n[2] ? r.sum[2] / r.n[2] : null,
      n1: r.n[0],
      n2: r.n[1],
      n3: r.n[2],
    }));
}

// Розподіл відповідей на питання з варіантами / так-ні
export function choiceCounts(surveys: SurveyResult[]) {
  const map = new Map<string, { text: string; counts: Map<string, number> }>();
  for (const s of surveys) {
    if (!s.answers || !s.questions) continue;
    for (const q of s.questions) {
      if (q.kind !== 'choice' && q.kind !== 'yesno') continue;
      const v = s.answers[q.id];
      if (v == null) continue;
      const label = q.kind === 'yesno' ? (v === 'yes' ? 'Так' : 'Ні') : String(v);
      const key = q.text.trim().toLowerCase();
      const row = map.get(key) ?? { text: q.text, counts: new Map() };
      row.counts.set(label, (row.counts.get(label) ?? 0) + 1);
      map.set(key, row);
    }
  }
  return [...map.values()].map((r) => ({ text: r.text, items: [...r.counts.entries()].map(([name, count]) => ({ name, count })) }));
}

// Результати однієї анкети (30 / 60 / 90 днів) по кожному питанню — для графіків
export type QuestionStat =
  | { kind: 'scale'; text: string; order: number; counts: number[]; n: number; avg: number | null }
  | { kind: 'choice' | 'yesno'; text: string; order: number; items: { name: string; count: number }[]; n: number }
  | { kind: 'text'; text: string; order: number; answers: { who: string; text: string; at: string | null }[]; n: number };

export function roundStats(surveys: (SurveyResult & { who?: string; at?: string | null })[]): QuestionStat[] {
  const map = new Map<string, QuestionStat>();
  for (const s of surveys) {
    if (!s.answers || !s.questions) continue;
    for (const q of s.questions) {
      const v = s.answers[q.id];
      if (v == null || v === '') continue;
      const key = `${q.kind}:${q.text.trim().toLowerCase()}`;
      let st = map.get(key);
      if (!st) {
        st =
          q.kind === 'scale'
            ? { kind: 'scale', text: q.text, order: q.sort_order, counts: [0, 0, 0, 0, 0], n: 0, avg: null }
            : q.kind === 'text'
              ? { kind: 'text', text: q.text, order: q.sort_order, answers: [], n: 0 }
              : { kind: q.kind, text: q.text, order: q.sort_order, items: (q.kind === 'yesno' ? ['Так', 'Ні'] : q.options).map((name) => ({ name, count: 0 })), n: 0 };
        map.set(key, st);
      }
      if (st.kind === 'scale') {
        const n = Number(v);
        if (!(n >= 1 && n <= 5)) continue;
        st.counts[n - 1] += 1;
        st.n += 1;
      } else if (st.kind === 'text') {
        st.answers.push({ who: s.who ?? '', text: String(v), at: s.at ?? null });
        st.n += 1;
      } else {
        const label = st.kind === 'yesno' ? (v === 'yes' ? 'Так' : 'Ні') : String(v);
        const it = st.items.find((x) => x.name === label);
        if (it) it.count += 1;
        else st.items.push({ name: label, count: 1 });
        st.n += 1;
      }
    }
  }
  for (const st of map.values()) if (st.kind === 'scale' && st.n) st.avg = st.counts.reduce((a, c, i) => a + c * (i + 1), 0) / st.n;
  return [...map.values()].sort((a, b) => a.order - b.order || (a.kind === 'text' ? 1 : 0) - (b.kind === 'text' ? 1 : 0));
}
