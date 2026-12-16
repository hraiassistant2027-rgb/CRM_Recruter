import { describe, expect, it } from 'vitest';
import { feedbackSchema, imageMime, normalizeRect } from '@/lib/feedback';

describe('feedbackSchema', () => {
  it('приймає коментар і адресу сторінки', () => {
    const r = feedbackSchema.parse({ kind: 'idea', comment: '  Додати фільтр  ', page_path: '/vacancies?x=1', page_title: 'Вакансії' });
    expect(r).toEqual({ kind: 'idea', comment: 'Додати фільтр', page_path: '/vacancies?x=1', page_title: 'Вакансії' });
  });
  it('відкидає чужі адреси і порожній коментар', () => {
    expect(feedbackSchema.parse({ kind: 'x', comment: 'а', page_path: '//evil.com', page_title: '' })).toEqual({
      kind: 'bug', comment: 'а', page_path: null, page_title: null,
    });
    expect(feedbackSchema.safeParse({ comment: '   ' }).success).toBe(false);
  });
});

describe('imageMime', () => {
  it('визначає JPEG, PNG, WEBP за байтами', () => {
    expect(imageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
    expect(imageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(imageMime(new TextEncoder().encode('RIFF1234WEBPVP8 '))).toBe('image/webp');
    expect(imageMime(new TextEncoder().encode('<svg></svg>'))).toBeNull();
  });
});

describe('normalizeRect', () => {
  it('впорядковує кути і обрізає по краях кадру', () => {
    expect(normalizeRect({ x: 300, y: 200 }, { x: -10, y: 50 }, 1000, 800)).toEqual({ x: 0, y: 50, w: 300, h: 150 });
  });
  it('клік без виділення — увесь кадр', () => {
    expect(normalizeRect({ x: 10, y: 10 }, { x: 12, y: 11 }, 1000, 800)).toEqual({ x: 0, y: 0, w: 1000, h: 800 });
  });
});
