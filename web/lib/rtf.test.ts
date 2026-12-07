import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { looksLikeFontTable, rtfToText } from './rtf';
import { parseResumeText } from './resume-parse';

// Як зберігає Word: таблиця шрифтів з кириличними варіантами, стилі, службові групи, \'hh у Windows-1251
const WORD_RTF = readFileSync(new URL('./__fixtures__/word.rtf', import.meta.url), 'latin1');

describe('RTF у текст', () => {
  it('файл з Word: без таблиці шрифтів, кирилиця з Windows-1251', () => {
    const text = rtfToText(WORD_RTF);
    expect(text).not.toContain('Times New Roman');
    expect(text).not.toContain('Calibri');
    expect(text).not.toContain('Normal');
    expect(text.split('\n')[0]).toBe('Обремський Богдан Володимирович');
    expect(text).toContain('моб. тел. (093) 594 77 70');
    expect(text).toContain('Липень 2001р. – жовтень 2010р. Муляр 4 розряду ВАТ «Київміськбуд»');
    expect(looksLikeFontTable(text)).toBe(false);
    const fields = parseResumeText(text, 'resume.rtf');
    expect(fields.full_name).toBe('Обремський Богдан Володимирович');
  });

  it('файл з LibreOffice', () => {
    const rtf = readFileSync(new URL('./__fixtures__/libreoffice.rtf', import.meta.url), 'latin1');
    const text = rtfToText(rtf);
    expect(text).toContain('Обремський Богдан Володимирович');
    expect(text).not.toContain('Liberation');
  });

  it('розпізнає «текст» зі старого розбору — перелік шрифтів', () => {
    expect(looksLikeFontTable('Times New Roman CE;Times New Roman Greek;Times New Roman Tur;\nTimes New Roman (Hebrew);Calibri Light;')).toBe(true);
    expect(looksLikeFontTable('Іваненко Петро\nДосвід роботи: шрифтовик, знає Times New Roman;')).toBe(false);
  });
});
