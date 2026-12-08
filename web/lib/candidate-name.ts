import { findName, nameFromFileName, titleCase, toSurnameFirst } from './resume-parse';

// Назва картки кандидата: «Прізвище Ім'я По батькові». Для робітничих спеціальностей однакові
// імена трапляються часто, тож поруч показуємо телефон як унікальну позначку.
export function candidateTitle(fullName: string, phone?: string | null, category?: string | null): string {
  return category === 'worker' && phone ? `${fullName} · ${phone}` : fullName;
}

// ПІБ, яке старий розбір RTF узяв із таблиці шрифтів
const FONT_NAME = /^(Times New Roman|Calibri|Calibri Light|Arial|Cambria|Cambria Math|Symbol|Wingdings|Courier New|Liberation Serif|Liberation Sans)( CE| Cyr| Greek| Tur| Baltic| \([A-Za-z]+\))?$/i;
// Заглушка «Без імені (назва файлу)», яку ставить пакетне завантаження, коли ПІБ не знайдено.
// Увага: \b у JS-регулярках не працює з кирилицею, тому межу слова перевіряємо явно.
export const isPlaceholderName = (name: string | null | undefined) => !!name && /^Без імені(?:\s|\(|$)/.test(name.trim());

export const isFontName = (name: string | null | undefined) => !!name && FONT_NAME.test(name.trim());

const LETTERS = /^[A-Za-zА-Яа-яІіЇїЄєҐґЁёЫыЭэЪъ][A-Za-zА-Яа-яІіЇїЄєҐґЁёЫыЭэЪъ'’ʼ`-]*$/;
const PLACEHOLDER = /^(кандидат|candidate|без імені|без имени|невідомо|неизвестно|резюме|cv|resume|new|новий)$/i;

// Слова ПІБ з поточної назви: прибираємо телефони, пошту, «резюме», зайві знаки
function nameWords(raw: string): string[] {
  return raw
    .normalize('NFC')
    .replace(/\S+@\S+/g, ' ')
    .replace(/\+?\d[\d\s()-]{5,}\d/g, ' ')
    .replace(/(?<!\p{L})(резюме|cv|resume)(?!\p{L})/giu, ' ')
    .replace(/[,;|·•_]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.\-–—:]+|[.\-–—:]+$/g, ''))
    .filter(Boolean);
}

function usable(words: string[]): boolean {
  return words.length >= 1 && words.length <= 4 && words.every((w) => LETTERS.test(w)) && !(words.length === 1 && PLACEHOLDER.test(words[0]));
}

const key = (w: string) => w.toLowerCase().replace(/[’ʼ`]/g, "'");

export type NameProposal = { name: string; reason: string };

// Пропозиція правильної назви для наявної картки або null, якщо міняти нічого не треба.
// Джерела ПІБ: верх резюме, блок контактів / підписане поле, назва файлу (через findName).
export function proposeName(current: string, resumeText: string | null, fileName: string | null): NameProposal | null {
  const cur = nameWords(current);
  const parsed = resumeText && resumeText.trim().length >= 20 ? findName(resumeText, fileName ?? undefined) : fileName ? nameFromFileName(fileName) : undefined;
  const parsedWords = parsed ? parsed.split(' ') : [];

  const broken = isFontName(current) || !usable(cur);
  if (broken) {
    if (parsed && parsed !== current) return { name: parsed, reason: isFontName(current) ? 'замість назви шрифту — ПІБ з резюме' : 'ПІБ з резюме або назви файлу' };
    return null;
  }

  // Повніше ПІБ із резюме, яке містить усі слова поточної назви (додає по батькові чи прізвище)
  if (parsedWords.length > cur.length) {
    const have = new Set(parsedWords.map(key));
    if (cur.every((w) => have.has(key(w)))) return { name: parsed!, reason: 'доповнено з резюме' };
  }

  // Той самий набір слів, але в іншому порядку — беремо порядок із резюме (Прізвище Ім'я По батькові)
  const normalized = toSurnameFirst(cur.map(titleCase)).join(' ');
  if (parsedWords.length === cur.length && parsed) {
    const a = [...parsedWords.map(key)].sort().join(' ');
    const b = [...cur.map(key)].sort().join(' ');
    if (a === b && parsed !== current) return { name: parsed, reason: 'порядок: прізвище, ім’я, по батькові' };
  }

  if (normalized !== current.trim()) {
    const onlyCase = normalized.toLowerCase() === current.trim().replace(/\s+/g, ' ').toLowerCase();
    return { name: normalized, reason: onlyCase ? 'написання з великої літери' : 'порядок: прізвище, ім’я, по батькові' };
  }
  return null;
}
