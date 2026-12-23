import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dueInBrowser } from './run-once-per';

describe('dueInBrowser', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('window', { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('не запускає задачу повторно раніше строку', () => {
    expect(dueInBrowser('a', 1000, 5000)).toBe(true);
    expect(dueInBrowser('a', 1000, 5999)).toBe(false);
    expect(dueInBrowser('a', 1000, 6000)).toBe(true);
  });

  it('різні користувачі й простори не заважають одне одному', () => {
    expect(dueInBrowser('u1:kan', 1000, 5000)).toBe(true);
    expect(dueInBrowser('u1:homehub', 1000, 5000)).toBe(true);
  });

  it('годинник перевели назад — задача не зависає', () => {
    expect(dueInBrowser('a', 1000, 9000)).toBe(true);
    expect(dueInBrowser('a', 1000, 5000)).toBe(true);
  });

  it('без сховища браузера задача запускається', () => {
    vi.stubGlobal('window', { get localStorage(): Storage { throw new Error('blocked'); } });
    expect(dueInBrowser('a', 1000)).toBe(true);
  });
});
