import { describe, expect, it } from 'vitest';
import { candidateTitle, isPlaceholderName, proposeName } from './candidate-name';

const RESUME = 'Обремський Богдан Володимирович\nмоб. тел. (093) 594 77 70\nДосвід роботи\nМуляр';

describe('назва картки кандидата', () => {
  it('для робітничих — з телефоном', () => {
    expect(candidateTitle('Іваненко Петро', '+38 067 123 45 67', 'worker')).toBe('Іваненко Петро · +38 067 123 45 67');
    expect(candidateTitle('Іваненко Петро', '+38 067 123 45 67', 'office')).toBe('Іваненко Петро');
    expect(candidateTitle('Іваненко Петро', null, 'worker')).toBe('Іваненко Петро');
  });

  it('«Times New Roman» → ПІБ з резюме', () => {
    expect(proposeName('Times New Roman', RESUME, 'cv.rtf')?.name).toBe('Обремський Богдан Володимирович');
  });

  it('Ім\'я Прізвище → Прізвище Ім\'я', () => {
    expect(proposeName('Петро Іваненко', null, null)?.name).toBe('Іваненко Петро');
    expect(proposeName('Петро Миколайович Іваненко', null, null)?.name).toBe('Іваненко Петро Миколайович');
  });

  it('доповнює по батькові з резюме', () => {
    expect(proposeName('Обремський Богдан', RESUME, null)?.name).toBe('Обремський Богдан Володимирович');
    expect(proposeName('Богдан Обремський', RESUME, null)?.name).toBe('Обремський Богдан Володимирович');
  });

  it('великі літери', () => {
    expect(proposeName('ІВАНЕНКО ПЕТРО', null, null)).toEqual({ name: 'Іваненко Петро', reason: 'написання з великої літери' });
  });

  it('правильну назву не чіпає', () => {
    expect(proposeName('Обремський Богдан Володимирович', RESUME, null)).toBeNull();
    expect(proposeName('Іваненко Петро', 'Іваненко Петро\nТелефон 0671234567\nДосвід роботи у будівництві', null)).toBeNull();
  });

  it('прибирає телефон і «резюме» з назви', () => {
    expect(proposeName('Резюме Петро Іваненко 0671234567', null, null)?.name).toBe('Іваненко Петро');
  });

  it('заглушка «Кандидат» → ім\'я з назви файлу', () => {
    expect(proposeName('Кандидат', null, 'Іваненко_Петро_резюме.pdf')?.name).toBe('Іваненко Петро');
  });
});

describe('ПІБ з назви файлу robota.ua', () => {
  const f = 'Інженер_кошторисник_Анжела_Мельник_id_25729848_robota_ua (1).pdf';
  it('«Без імені (файл)» → Прізвище Ім\'я', () => {
    expect(proposeName(`Без імені (${f})`, 'Інженер-кошторисник\nТелефон +380969193647\nang.melnyk@gmail.com\nДосвід роботи', f)?.name).toBe('Мельник Анжела');
    expect(proposeName(`Без імені (${f})`, null, f)?.name).toBe('Мельник Анжела');
  });
});

describe('заглушка «Без імені»', () => {
  it('розпізнається (кирилиця, без \\b)', () => {
    expect(isPlaceholderName('Без імені (Інженер_кошторисник_Анжела_Мельник_id_25729848_robota_ua (1).pdf)')).toBe(true);
    expect(isPlaceholderName('Без імені')).toBe(true);
    expect(isPlaceholderName('Безіменний Петро')).toBe(false);
    expect(isPlaceholderName('Мельник Анжела')).toBe(false);
  });
});
