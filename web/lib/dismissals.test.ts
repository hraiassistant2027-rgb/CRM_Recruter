import { describe, expect, it } from 'vitest';
import { reasonsText, workedText } from './dismissals';

describe('dismissals', () => {
  it('рахує, скільки пропрацював', () => {
    expect(workedText('2026-09-02T07:00:00Z', '2026-12-12')).toBe('3 міс. 10 дн.');
    expect(workedText('2026-12-01T07:00:00Z', '2026-12-16')).toBe('15 дн.');
    expect(workedText('2026-10-05T07:00:00Z', '2026-12-05')).toBe('2 міс.');
  });
  it('пише причини словами, «Інша» — своїм текстом', () => {
    expect(reasonsText(['manager', 'other'], 'графік')).toBe('Керівник, графік');
    expect(reasonsText(['salary'])).toBe('Зарплата');
  });
});
