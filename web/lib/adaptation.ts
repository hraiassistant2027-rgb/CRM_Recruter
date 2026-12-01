// Анкети адаптації: типи і підрахунок результатів (без серверних залежностей — використовується і в браузері)

export type AQuestion = { id: string; round: number; sort_order: number; text: string; kind: 'scale' | 'text' | 'choice' | 'yesno'; options: string[] };
export type Answers = Record<string, string | number>;

export const KIND_LABELS: Record<AQuestion['kind'], string> = {
  scale: 'оцінка 1–5',
  text: 'текст',
  choice: 'варіанти',
  yesno: 'так / ні',
};

export function questionsFor(all: AQuestion[], round: 1 | 2): AQuestion[] {
  return all.filter((q) => q.round === 0 || q.round === round).sort((a, b) => a.sort_order - b.sort_order);
}

// Перевірка відповідей: оцінки 1–5, варіанти — лише зі списку, текст до 3000 символів
export function cleanAnswers(questions: AQuestion[], raw: Record<string, unknown>): { answers: Answers; missing: string[] } {
  const answers: Answers = {};
  const missing: string[] = [];
  for (const q of questions) {
    const v = raw[q.id];
    if (q.kind === 'scale') {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 1 && n <= 5) answers[q.id] = n;
      else missing.push(q.text);
    } else if (q.kind === 'yesno') {
      if (v === 'yes' || v === 'no') answers[q.id] = v;
      else missing.push(q.text);
    } else if (q.kind === 'choice') {
      if (typeof v === 'string' && q.options.includes(v)) answers[q.id] = v;
      else missing.push(q.text);
    } else if (typeof v === 'string' && v.trim()) answers[q.id] = v.trim().slice(0, 3000);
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
  const map = new Map<string, { text: string; order: number; sum: [number, number]; n: [number, number] }>();
  for (const s of surveys) {
    if (!s.answers || !s.questions) continue;
    for (const q of s.questions) {
      if (q.kind !== 'scale') continue;
      const v = Number(s.answers[q.id]);
      if (!(v >= 1 && v <= 5)) continue;
      const key = q.text.trim().toLowerCase();
      const row = map.get(key) ?? { text: q.text, order: q.sort_order, sum: [0, 0] as [number, number], n: [0, 0] as [number, number] };
      const i = s.round === 2 ? 1 : 0;
      row.sum[i] += v;
      row.n[i] += 1;
      map.set(key, row);
    }
  }
  return [...map.values()]
    .sort((a, b) => a.order - b.order)
    .map((r) => ({ text: r.text, avg1: r.n[0] ? r.sum[0] / r.n[0] : null, avg2: r.n[1] ? r.sum[1] / r.n[1] : null, n1: r.n[0], n2: r.n[1] }));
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
