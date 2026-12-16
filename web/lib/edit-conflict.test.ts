import { describe, expect, it } from 'vitest';
import { changedSince, editSnapshot } from './edit-conflict';

describe('захист від одночасного редагування', () => {
  const row = { title: 'Муляр', headcount: 2, custom: { a: 1 }, salary_min: null, updated_at: 'x' };
  const keys = ['title', 'headcount', 'custom', 'salary_min'];

  it('без змін у базі — конфлікту немає', () => {
    expect(changedSince(editSnapshot(row, keys), { ...row, updated_at: 'y' })).toEqual([]);
  });
  it('колега змінив поле форми — показуємо яке', () => {
    expect(changedSince(editSnapshot(row, keys), { ...row, headcount: 3 })).toEqual(['headcount']);
    expect(changedSince(editSnapshot(row, keys), { ...row, custom: { a: 2 } })).toEqual(['custom']);
  });
  it('зміни поза формою (етап, перегляд) не заважають', () => {
    expect(changedSince(editSnapshot(row, keys), { ...row, review_status: 'reviewed' })).toEqual([]);
  });
  it('стара форма без знімка чи зіпсований знімок — зберігаємо як раніше', () => {
    expect(changedSince(null, row)).toEqual([]);
    expect(changedSince('{oops', row)).toEqual([]);
  });
});
