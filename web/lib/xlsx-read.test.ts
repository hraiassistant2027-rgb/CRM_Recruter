import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
import { buildXlsx } from './xlsx';
import { readCsv, readXlsx } from './xlsx-read';

describe('читання таблиць', () => {
  it('xlsx: те, що записали, читається назад', () => {
    const buf = buildXlsx('Студенти', ['ПІБ', 'Курс', 'Email'], [['Іваненко Петро', 3, 'p@kn.ua'], ['Коваль "Ольга" & Ко', 4, '']], [30, 8, 20]);
    const rows = readXlsx(buf);
    expect(rows[0]).toEqual(['ПІБ', 'Курс', 'Email']);
    expect(rows[1]).toEqual(['Іваненко Петро', '3', 'p@kn.ua']);
    expect(rows[2][0]).toBe('Коваль "Ольга" & Ко');
  });
  it('не xlsx — зрозуміла помилка', () => {
    expect(() => readXlsx(Buffer.from('hello world, not a zip file at all ....................'))).toThrow(/Excel/);
  });
  it('csv з крапкою з комою і лапками', () => {
    expect(readCsv('﻿ПІБ;Курс\n"Шевченко; Тарас";2\r\nКоваль;3\n')).toEqual([
      ['ПІБ', 'Курс'],
      ['Шевченко; Тарас', '2'],
      ['Коваль', '3'],
    ]);
  });
});
