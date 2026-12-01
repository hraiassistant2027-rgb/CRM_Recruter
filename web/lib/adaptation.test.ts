import { describe, expect, it } from 'vitest';
import { cleanAnswers, questionAverages, questionsFor, roundStats, surveyScore, type AQuestion } from './adaptation';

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
  it('графіки анкети: розподіл оцінок, варіанти і коментарі', () => {
    const st = roundStats([
      { round: 3, questions: Q, answers: { a: 5, b: 'yes', c: 'Так', d: 'Все добре' }, who: 'Іван' },
      { round: 3, questions: Q, answers: { a: 3, b: 'no', c: 'Так' }, who: 'Олена' },
    ]);
    const a = st.find((x) => x.text === 'Загалом');
    expect(a).toMatchObject({ kind: 'scale', n: 2, avg: 4, counts: [0, 0, 1, 0, 1] });
    expect(st.find((x) => x.text === 'Через рік?')).toMatchObject({ items: [{ name: 'Так', count: 2 }, { name: 'Ні', count: 0 }] });
    expect(st.find((x) => x.text === 'Навчання')).toMatchObject({ items: [{ name: 'Так', count: 1 }, { name: 'Ні', count: 1 }] });
    expect(st.find((x) => x.kind === 'text')).toMatchObject({ answers: [{ who: 'Іван', text: 'Все добре' }] });
  });
});
