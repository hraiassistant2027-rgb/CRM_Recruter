import { describe, expect, it } from 'vitest';
import { cleanAnswers, questionAverages, questionsFor, surveyScore, type AQuestion } from './adaptation';

const Q: AQuestion[] = [
  { id: 'a', round: 0, sort_order: 1, text: 'Загалом', kind: 'scale', options: [] },
  { id: 'b', round: 1, sort_order: 2, text: 'Навчання', kind: 'yesno', options: [] },
  { id: 'c', round: 2, sort_order: 2, text: 'Через рік?', kind: 'choice', options: ['Так', 'Ні'] },
  { id: 'd', round: 0, sort_order: 3, text: 'Коментар', kind: 'text', options: [] },
];

describe('анкети адаптації', () => {
  it('питання для кожного раунду', () => {
    expect(questionsFor(Q, 1).map((q) => q.id)).toEqual(['a', 'b', 'd']);
    expect(questionsFor(Q, 2).map((q) => q.id)).toEqual(['a', 'c', 'd']);
  });
  it('перевірка відповідей', () => {
    const r = cleanAnswers(questionsFor(Q, 2), { a: '4', c: 'Може', d: '  ок  ' });
    expect(r.answers).toEqual({ a: 4, d: 'ок' });
    expect(r.missing).toEqual(['Через рік?']);
  });
  it('середні оцінки', () => {
    const s1 = { round: 1, questions: Q, answers: { a: 4 } };
    const s2 = { round: 2, questions: Q, answers: { a: 2 } };
    expect(surveyScore(s1)).toBe(4);
    expect(questionAverages([s1, s2, { round: 1, questions: Q, answers: { a: 2 } }])[0]).toMatchObject({ avg1: 3, avg2: 2, n1: 2, n2: 1 });
  });
});
