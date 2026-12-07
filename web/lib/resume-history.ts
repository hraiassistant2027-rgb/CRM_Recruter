import { readFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

// Історія кандидата (нотатки й зміни етапів), яку дописуємо в кінець файлу резюме
// під час завантаження. Сам файл у сховищі не змінюється — історія додається щоразу
// свіжа, тож у завантаженому файлі завжди актуальні статуси та нотатки.

export type HistoryEntry = {
  at: string; // ISO
  kind: 'note' | 'stage';
  text: string;
  author: string | null;
  key?: boolean; // нотатка з позначкою «Ключова інформація»
};

export type HistorySection = { title: string; entries: HistoryEntry[] };

// Ключові нотатки — окремим блоком на початку, далі решта історії (найновіші зверху)
export function historySections(entries: HistoryEntry[]): HistorySection[] {
  const sorted = sortEntries(entries);
  const key = sorted.filter((e) => e.key);
  const rest = sorted.filter((e) => !e.key);
  const out: HistorySection[] = [];
  if (key.length) out.push({ title: 'Ключова інформація', entries: key });
  if (rest.length) out.push({ title: 'Нотатки та зміни статусів', entries: rest });
  return out;
}

const WHEN = new Intl.DateTimeFormat('uk-UA', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Kyiv',
});

export const HISTORY_TITLE = 'Історія кандидата в CRM';

export function formatWhen(iso: string): string {
  return WHEN.format(new Date(iso));
}

// Підпис запису: «07.12.2026, 11:04 · Нотатка · Usata Hanna»
export function entryHeader(e: HistoryEntry): string {
  return [formatWhen(e.at), e.kind === 'note' ? 'Нотатка' : 'Зміна статусу', e.author].filter(Boolean).join(' · ');
}

// Найновіші зверху — як у картці кандидата
export function sortEntries(entries: HistoryEntry[]): HistoryEntry[] {
  return [...entries].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

export function historyPlainText(candidateName: string, entries: HistoryEntry[]): string {
  const lines = [`${HISTORY_TITLE}: ${candidateName}`, `Сформовано ${formatWhen(new Date().toISOString())}`, ''];
  for (const sec of historySections(entries)) {
    lines.push(`— ${sec.title} —`, '');
    for (const e of sec.entries) lines.push(entryHeader(e), e.text.trim(), '');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------- TXT
export function appendToText(bytes: Uint8Array, history: string): Uint8Array {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    // Старі українські TXT часто у Windows-1251
    text = new TextDecoder('windows-1251').decode(bytes);
  }
  const sep = '\n\n' + '='.repeat(60) + '\n';
  return new TextEncoder().encode(text.replace(/\s+$/, '') + sep + history);
}

// ---------------------------------------------------------------- RTF
function rtfEscape(s: string): string {
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (ch === '\n') out += '\\line ';
    else if (ch === '\r') continue;
    else if (code < 128) out += ch;
    else if (code <= 0xffff) out += `\\u${code > 32767 ? code - 65536 : code}?`;
    else {
      // поза BMP (емодзі) — сурогатна пара
      const hi = 0xd800 + ((code - 0x10000) >> 10);
      const lo = 0xdc00 + ((code - 0x10000) & 0x3ff);
      out += `\\u${hi - 65536}?\\u${lo - 65536}?`;
    }
  }
  return out;
}

export function appendToRtf(bytes: Uint8Array, candidateName: string, entries: HistoryEntry[]): Uint8Array | null {
  const src = new TextDecoder('latin1').decode(bytes);
  const end = src.lastIndexOf('}');
  if (end < 0) return null;
  let block = `\\par\\page\\pard\\plain{\\b\\fs28 ${rtfEscape(`${HISTORY_TITLE}: ${candidateName}`)}}\\par\\par `;
  for (const sec of historySections(entries)) {
    block += `{\\b\\fs24 ${rtfEscape(sec.title)}}\\par\\par `;
    for (const e of sec.entries) {
      block += `{\\b\\fs20 ${rtfEscape(entryHeader(e))}}\\par {\\fs22 ${rtfEscape(e.text.trim())}}\\par\\par `;
    }
  }
  const out = src.slice(0, end) + block + src.slice(end);
  // RTF — 7-бітний текст, усі не-ASCII символи вище вже екрановані
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 0xff);
}

// ---------------------------------------------------------------- DOCX
function xmlEscape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // керівні символи заборонені в XML
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
}

function docxRun(text: string, opts: { bold?: boolean; size?: number; color?: string } = {}): string {
  const props = [opts.bold ? '<w:b/>' : '', opts.color ? `<w:color w:val="${opts.color}"/>` : '', opts.size ? `<w:sz w:val="${opts.size}"/>` : ''].join('');
  const parts = text.replace(/\r/g, '').split('\n');
  const body = parts.map((p, i) => `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEscape(p)}</w:t>`).join('');
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${body}</w:r>`;
}

export async function appendToDocx(bytes: Uint8Array, candidateName: string, entries: HistoryEntry[]): Promise<Uint8Array | null> {
  const zip = await JSZip.loadAsync(bytes);
  const file = zip.file('word/document.xml');
  if (!file) return null;
  const xml = await file.async('string');
  const bodyEnd = xml.lastIndexOf('</w:body>');
  if (bodyEnd < 0) return null;
  // Останній sectPr тіла має лишатися в самому кінці — вставляємо перед ним
  const sect = xml.lastIndexOf('<w:sectPr', bodyEnd);
  const lastPara = xml.lastIndexOf('</w:p>', bodyEnd);
  const insertAt = sect > lastPara ? sect : bodyEnd;

  let block = `<w:p><w:r><w:br w:type="page"/></w:r></w:p>`;
  block += `<w:p><w:pPr><w:spacing w:after="200"/></w:pPr>${docxRun(`${HISTORY_TITLE}: ${candidateName}`, { bold: true, size: 28 })}</w:p>`;
  for (const sec of historySections(entries)) {
    block += `<w:p><w:pPr><w:spacing w:before="240" w:after="80"/></w:pPr>${docxRun(sec.title, { bold: true, size: 24 })}</w:p>`;
    for (const e of sec.entries) {
      block += `<w:p><w:pPr><w:spacing w:before="120" w:after="0"/></w:pPr>${docxRun(entryHeader(e), { bold: true, size: 18, color: '666666' })}</w:p>`;
      block += `<w:p><w:pPr><w:spacing w:after="120"/></w:pPr>${docxRun(e.text.trim(), { size: 22 })}</w:p>`;
    }
  }
  zip.file('word/document.xml', xml.slice(0, insertAt) + block + xml.slice(insertAt));
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

// ---------------------------------------------------------------- PDF
const FONT_DIR = path.join(process.cwd(), 'assets', 'fonts');

async function loadFonts(pdf: PDFDocument): Promise<{ regular: PDFFont; bold: PDFFont }> {
  pdf.registerFontkit(fontkit);
  const [r, b] = await Promise.all([readFile(path.join(FONT_DIR, 'DejaVuSans.ttf')), readFile(path.join(FONT_DIR, 'DejaVuSans-Bold.ttf'))]);
  const [regular, bold] = await Promise.all([pdf.embedFont(r, { subset: true }), pdf.embedFont(b, { subset: true })]);
  return { regular, bold };
}

// Символи, яких немає у шрифті (наприклад, емодзі), прибираємо — інакше PDF покаже квадрати
function keepSupported(text: string, font: PDFFont): string {
  const set = new Set(font.getCharacterSet());
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (ch === '\n' || set.has(code)) out += ch;
    else if (code === 0x2019 || code === 0x02bc) out += "'";
  }
  return out.replace(/[ \t]+/g, ' ').replace(/^ /gm, '');
}

function wrap(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      // дуже довге слово (посилання, номер) — ріжемо по символах
      let rest = word;
      while (font.widthOfTextAtSize(rest, size) > maxWidth) {
        let n = rest.length;
        while (n > 1 && font.widthOfTextAtSize(rest.slice(0, n), size) > maxWidth) n--;
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

async function writeHistoryPages(pdf: PDFDocument, candidateName: string, entries: HistoryEntry[]): Promise<void> {
  const { regular, bold } = await loadFonts(pdf);
  const W = 595.28;
  const H = 841.89;
  const M = 50;
  const maxW = W - 2 * M;
  let page: PDFPage = pdf.addPage([W, H]);
  let y = H - M;
  const line = (text: string, font: PDFFont, size: number, color = rgb(0.1, 0.1, 0.1)) => {
    for (const l of wrap(keepSupported(text, font), font, size, maxW)) {
      if (y - size < M) {
        page = pdf.addPage([W, H]);
        y = H - M;
      }
      y -= size * 1.35;
      page.drawText(l, { x: M, y, size, font, color });
    }
  };
  line(`${HISTORY_TITLE}: ${candidateName}`, bold, 15);
  line(`Сформовано ${formatWhen(new Date().toISOString())}`, regular, 9, rgb(0.45, 0.45, 0.45));
  y -= 10;
  for (const sec of historySections(entries)) {
    y -= 6;
    line(sec.title, bold, 12);
    y -= 4;
    for (const e of sec.entries) {
      line(entryHeader(e), bold, 9, rgb(0.4, 0.4, 0.4));
      line(e.text.trim(), regular, 11);
      y -= 8;
    }
  }
}

export async function appendToPdf(bytes: Uint8Array, candidateName: string, entries: HistoryEntry[]): Promise<Uint8Array | null> {
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    return null;
  }
  if (pdf.isEncrypted) return null;
  await writeHistoryPages(pdf, candidateName, entries);
  return pdf.save();
}

// Фото резюме — PDF: перша сторінка зображення, далі історія
export async function imageToPdfWithHistory(bytes: Uint8Array, ext: string, candidateName: string, entries: HistoryEntry[]): Promise<Uint8Array | null> {
  const pdf = await PDFDocument.create();
  let img;
  try {
    img = ext === 'png' ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  } catch {
    return null;
  }
  const W = 595.28;
  const H = 841.89;
  const scale = Math.min((W - 40) / img.width, (H - 40) / img.height, 1);
  const page = pdf.addPage([W, H]);
  const w = img.width * scale;
  const h = img.height * scale;
  page.drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
  await writeHistoryPages(pdf, candidateName, entries);
  return pdf.save();
}

// Єдина точка входу: повертає новий файл і його розширення або null — віддати оригінал
export async function withHistory(
  bytes: Uint8Array,
  ext: string,
  candidateName: string,
  entries: HistoryEntry[],
): Promise<{ bytes: Uint8Array; ext: string } | null> {
  if (entries.length === 0) return null;
  try {
    switch (ext) {
      case 'pdf': {
        const out = await appendToPdf(bytes, candidateName, entries);
        return out ? { bytes: out, ext } : null;
      }
      case 'docx': {
        const out = await appendToDocx(bytes, candidateName, entries);
        return out ? { bytes: out, ext } : null;
      }
      case 'txt':
        return { bytes: appendToText(bytes, historyPlainText(candidateName, entries)), ext };
      case 'rtf': {
        const out = appendToRtf(bytes, candidateName, entries);
        return out ? { bytes: out, ext } : null;
      }
      case 'jpg':
      case 'jpeg':
      case 'png': {
        const out = await imageToPdfWithHistory(bytes, ext, candidateName, entries);
        return out ? { bytes: out, ext: 'pdf' } : null;
      }
      default:
        return null;
    }
  } catch (e) {
    console.error('resume history append failed', e);
    return null;
  }
}
