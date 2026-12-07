import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { extractText } from 'unpdf';
import { historySections, withHistory, type HistoryEntry } from './resume-history';

const entries: HistoryEntry[] = [
  { at: '2026-12-07T09:04:00Z', kind: 'note', text: '📞 Не бере трубку\nПередзвонити завтра', author: 'Usata Hanna' },
  { at: '2026-12-06T08:00:00Z', kind: 'stage', text: '«Монтажник»: Новий → Співбесіда', author: 'Usata Hanna' },
];

async function samplePdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  return pdf.save();
}

async function sampleDocx(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Резюме</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>',
  );
  return zip.generateAsync({ type: 'uint8array' });
}

describe('історія кандидата у завантаженому резюме', () => {
  it('PDF: додає сторінку з історією українською', async () => {
    const out = await withHistory(await samplePdf(), 'pdf', 'Іваненко Петро', entries);
    expect(out?.ext).toBe('pdf');
    const pdf = await PDFDocument.load(out!.bytes);
    expect(pdf.getPageCount()).toBe(2);
    const { text } = await extractText(new Uint8Array(out!.bytes), { mergePages: true });
    expect(text).toContain('Передзвонити завтра');
    expect(text).toContain('Новий → Співбесіда');
    expect(text).toContain('Usata Hanna');
  });

  it('PDF: довга історія переходить на наступні сторінки', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ ...entries[0], at: `2026-12-0${(i % 9) + 1}T10:00:00Z`, text: `Нотатка ${i} `.repeat(20) }));
    const out = await withHistory(await samplePdf(), 'pdf', 'Тест', many);
    expect((await PDFDocument.load(out!.bytes)).getPageCount()).toBeGreaterThan(3);
  });

  it('DOCX: дописує історію перед параметрами розділу', async () => {
    const out = await withHistory(await sampleDocx(), 'docx', 'Іваненко Петро', entries);
    const xml = await (await JSZip.loadAsync(out!.bytes)).file('word/document.xml')!.async('string');
    expect(xml).toContain('Передзвонити завтра');
    expect(xml.indexOf('Передзвонити')).toBeLessThan(xml.indexOf('<w:sectPr'));
    expect(xml.indexOf('Резюме')).toBeLessThan(xml.indexOf('Історія кандидата'));
  });

  it('TXT у Windows-1251 перетворюється на UTF-8 з історією', async () => {
    const cp1251 = Uint8Array.from([0xd0, 0xe5, 0xe7, 0xfe, 0xec, 0xe5]); // «Резюме»
    const out = await withHistory(cp1251, 'txt', 'Тест', entries);
    const text = new TextDecoder().decode(out!.bytes);
    expect(text.startsWith('Резюме')).toBe(true);
    expect(text).toContain('Новий → Співбесіда');
  });

  it('RTF: текст екранується юнікод-кодами', async () => {
    const src = new TextEncoder().encode('{\\rtf1\\ansi Hello\\par}');
    const out = await withHistory(src, 'rtf', 'Тест', entries);
    const rtf = new TextDecoder('latin1').decode(out!.bytes);
    expect(rtf.startsWith('{\\rtf1\\ansi Hello')).toBe(true);
    expect(rtf.endsWith('}')).toBe(true);
    expect(rtf).toContain('\\u1053?'); // «Н»
  });

  it('без історії файл не змінюється', async () => {
    expect(await withHistory(await samplePdf(), 'pdf', 'Тест', [])).toBeNull();
  });

  it('старий .doc не змінюється', async () => {
    expect(await withHistory(new Uint8Array([1, 2, 3]), 'doc', 'Тест', entries)).toBeNull();
  });

  it('ключові нотатки — окремим блоком на початку', async () => {
    const withKey: HistoryEntry[] = [...entries, { at: '2026-12-01T08:00:00Z', kind: 'note', text: 'Має посвідчення стропальника', author: null, key: true }];
    const secs = historySections(withKey);
    expect(secs.map((s) => s.title)).toEqual(['Ключова інформація', 'Нотатки та зміни статусів']);
    expect(secs[0].entries).toHaveLength(1);
    const out = await withHistory(await samplePdf(), 'pdf', 'Тест', withKey);
    const { text } = await extractText(new Uint8Array(out!.bytes), { mergePages: true });
    expect(text.indexOf('Ключова інформація')).toBeLessThan(text.indexOf('Має посвідчення'));
    expect(text.indexOf('Має посвідчення')).toBeLessThan(text.indexOf('Передзвонити завтра'));
  });
});
