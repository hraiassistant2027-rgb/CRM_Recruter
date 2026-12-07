// Розбір RTF у текст (без залежностей, працює і в тестах)

// Службові групи RTF, текст яких не є вмістом документа (таблиці шрифтів, кольорів, стилів,
// властивості файлу, картинки тощо). Раніше їх не пропускали, і в «текст резюме» потрапляв
// перелік шрифтів («Times New Roman CE; Calibri…»), а ПІБ розпізнавалося як «Times New Roman».
const RTF_SKIP = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'listtable', 'listoverridetable',
  'revtbl', 'rsidtbl', 'generator', 'xmlnstbl', 'latentstyles', 'themedata', 'colorschememapping',
  'datastore', 'filetbl', 'header', 'footer', 'headerl', 'headerr', 'headerf', 'footerl', 'footerr', 'footerf',
  'fldinst', 'pgdsctbl', 'mmathPr', 'bkmkstart', 'bkmkend', 'nonshppict', 'userprops', 'operator', 'author',
]);
const RTF_CHARS: Record<string, string> = {
  par: '\n', line: '\n', sect: '\n\n', page: '\n\n', row: '\n', cell: '\t', tab: '\t',
  emdash: '—', endash: '–', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', qmspace: ' ',
};
const CODEPAGES: Record<number, string> = { 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1257: 'windows-1257', 866: 'ibm866', 10007: 'x-mac-cyrillic' };

export function rtfToText(rtf: string): string {
  let out = '';
  // Кодування байтів \'hh: за замовчуванням Windows-1251 (типове для українських RTF)
  let codepage = 1251;
  const m = /\\ansicpg(\d+)/.exec(rtf);
  if (m && CODEPAGES[Number(m[1])]) codepage = Number(m[1]);
  let decoder = new TextDecoder(CODEPAGES[codepage]);
  type State = { skip: boolean; uc: number };
  const stack: State[] = [];
  let st: State = { skip: false, uc: 1 };
  let pendingBytes: number[] = [];
  let skipChars = 0; // символи-замінники після \uN
  const flush = () => {
    if (pendingBytes.length) {
      if (!st.skip) out += decoder.decode(new Uint8Array(pendingBytes));
      pendingBytes = [];
    }
  };
  const emit = (t: string) => {
    if (st.skip) return;
    out += t;
  };
  let i = 0;
  const n = rtf.length;
  while (i < n) {
    const c = rtf[i];
    if (c === '{') {
      flush();
      stack.push(st);
      st = { ...st };
      i++;
      // {\* ...} — необов'язкова службова група: пропускаємо повністю
      if (rtf.startsWith('\\*', i)) st.skip = true;
      continue;
    }
    if (c === '}') {
      flush();
      st = stack.pop() ?? { skip: false, uc: 1 };
      skipChars = 0;
      i++;
      continue;
    }
    if (c === '\\') {
      const next = rtf[i + 1];
      if (next === "'") {
        const hex = rtf.slice(i + 2, i + 4);
        i += 4;
        if (skipChars > 0) {
          skipChars--;
          continue;
        }
        const byte = parseInt(hex, 16);
        if (!Number.isNaN(byte)) pendingBytes.push(byte);
        continue;
      }
      flush();
      if (next === '\\' || next === '{' || next === '}') {
        if (skipChars > 0) skipChars--;
        else emit(next);
        i += 2;
        continue;
      }
      if (next === '~') { emit(' '); i += 2; continue; }
      if (next === '-' || next === '_') { if (next === '_') emit('-'); i += 2; continue; }
      if (next === '\n' || next === '\r') { emit('\n'); i += 2; continue; }
      const cw = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rtf.slice(i, i + 40));
      if (!cw) { i += 2; continue; }
      i += cw[0].length;
      const word = cw[1];
      const param = cw[2] !== undefined ? Number(cw[2]) : null;
      if (RTF_SKIP.has(word)) { st.skip = true; continue; }
      if (word === 'bin' && param) { i += param; continue; }
      if (word === 'uc' && param !== null) { st.uc = param; continue; }
      if (word === 'u' && param !== null) {
        const code = param < 0 ? param + 65536 : param;
        emit(String.fromCharCode(code));
        skipChars = st.uc;
        continue;
      }
      if (word === 'ansicpg' && param && CODEPAGES[param]) { codepage = param; decoder = new TextDecoder(CODEPAGES[codepage]); continue; }
      if (RTF_CHARS[word] !== undefined) emit(RTF_CHARS[word]);
      continue;
    }
    // Звичайний текст; переноси рядків у самому RTF-коді нічого не означають
    flush();
    if (c === '\r' || c === '\n') { i++; continue; }
    if (skipChars > 0) { skipChars--; i++; continue; }
    emit(c);
    i++;
  }
  flush();
  // Сурогатні пари з \uN збираються автоматично, бо кожна половина — окремий символ UTF-16
  return out.replace(/\t+/g, ' ').replace(/[  ]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
}

// Текст, у який замість резюме потрапила таблиця шрифтів RTF (старий розбір)
export function looksLikeFontTable(text: string | null | undefined): boolean {
  if (!text) return false;
  const head = text.slice(0, 3000);
  const hits = head.match(/(Times New Roman|Calibri|Arial|Cambria|Symbol|Wingdings|Courier New)( CE| Cyr| Greek| Tur| Baltic| \([A-Za-z]+\))?;/g);
  return (hits?.length ?? 0) >= 3;
}
