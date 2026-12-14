import { describe, expect, it } from 'vitest';
import { cleanAnswers } from './adaptation';
import { cleanForm, dailyCounts, formSummary, FORM_TEMPLATES, templateQuestions } from './onboarding-forms';

describe('конструктор опитувальників', () => {
  it('перевіряє назву і пропускає порожні питання', () => {
    expect(cleanForm({ title: ' ', questions: [] })).toEqual({ error: expect.stringContaining('Назва') });
    const r = cleanForm({ title: 'Тиждень', questions: [{ text: '' }, { id: 'a1', text: 'Як справи?', kind: 'scale' }] });
    expect('form' in r && r.form.questions).toEqual([{ id: 'a1', round: 0, sort_order: 1, text: 'Як справи?', kind: 'scale', options: [], required: true }]);
  });
  it('для варіантів потрібно щонайменше 2 різні варіанти', () => {
    expect(cleanForm({ title: 'Тест', questions: [{ text: 'Обрати?', kind: 'choice', options: ['Так', 'Так', ' '] }] })).toHaveProperty('error');
    const r = cleanForm({ title: 'Тест', questions: [{ text: 'Обрати?', kind: 'choice', options: ['Так', ' Ні ', ''] }] });
    expect('form' in r && r.form.questions[0].options).toEqual(['Так', 'Ні']);
  });
  it('запущений опитувальник без питань не зберігається, чернетка — так', () => {
    expect(cleanForm({ title: 'Тест', status: 'active', questions: [] })).toHaveProperty('error');
    expect(cleanForm({ title: 'Тест', status: 'draft', questions: [] })).toHaveProperty('form');
  });
  it('однакові id питань стають різними', () => {
    const r = cleanForm({ title: 'Тест', questions: [{ id: 'x1', text: 'Перше?' }, { id: 'x1', text: 'Друге?' }] });
    const ids = 'form' in r ? r.form.questions.map((q) => q.id) : [];
    expect(new Set(ids).size).toBe(2);
  });
  it('необов’язкові оцінки можна пропустити, обов’язковий текст — ні', () => {
    const qs = [
      { id: 'a', round: 0, sort_order: 1, text: 'Оцінка', kind: 'scale' as const, options: [], required: false },
      { id: 'b', round: 0, sort_order: 2, text: 'Коментар', kind: 'text' as const, options: [], required: true },
    ];
    expect(cleanAnswers(qs, {}).missing).toEqual(['Коментар']);
    expect(cleanAnswers(qs, { b: 'ок' })).toEqual({ answers: { b: 'ок' }, missing: [] });
  });
  it('шаблони дають готові питання', () => {
    for (const t of FORM_TEMPLATES) expect('form' in cleanForm({ title: t.title, questions: templateQuestions(t.key) })).toBe(true);
  });
  it('підсумок і відповіді по днях', () => {
    const now = new Date('2026-12-14T10:00:00Z');
    const q = [{ id: 'a', round: 0, sort_order: 1, text: 'Оцінка', kind: 'scale' as const, options: [] }];
    const rs = [
      { questions: q, answers: { a: 4 }, created_at: '2026-12-14T08:00:00Z' },
      { questions: q, answers: { a: 2 }, created_at: '2026-12-13T08:00:00Z' },
      { questions: q, answers: { a: 5 }, created_at: '2026-11-01T08:00:00Z' },
    ];
    expect(formSummary(rs)).toMatchObject({ count: 3, avg: 11 / 3, last: '2026-12-14T08:00:00Z' });
    expect(dailyCounts(rs, 3, now)).toEqual([0, 1, 1]);
  });
});
