// Банк резюме: слова запиту, варіанти написання, номери телефонів і підсвічування збігів.
// Без серверних залежностей — використовується і в пошуку на Диску, і в перегляді резюме.

export type BankFilters = {
  text: string;
  position: string;
  city: string;
  skills: string;
  name: string;
  type: '' | 'pdf' | 'word' | 'image';
  since: string; // YYYY-MM-DD
  until: string;
};

// Пари українських і російських імен (резюме в архіві написані обома мовами)
const NAME_PAIRS: [string, string][] = [
  ['сергій', 'сергей'], ['олексій', 'алексей'], ['олександр', 'александр'], ['олександра', 'александра'],
  ['тетяна', 'татьяна'], ['наталія', 'наталья'], ['наталя', 'наталья'], ['юлія', 'юлия'], ['віктор', 'виктор'],
  ['вікторія', 'виктория'], ['володимир', 'владимир'], ['дмитро', 'дмитрий'], ['андрій', 'андрей'], ['микола', 'николай'],
  ['ірина', 'ирина'], ['олена', 'елена'], ['євген', 'евгений'], ['євгенія', 'евгения'], ['іван', 'иван'], ['петро', 'петр'],
  ['михайло', 'михаил'], ['юрій', 'юрий'], ['анатолій', 'анатолий'], ['василь', 'василий'], ['віталій', 'виталий'],
  ['світлана', 'светлана'], ['катерина', 'екатерина'], ['анастасія', 'анастасия'], ['ігор', 'игорь'],
  ['григорій', 'григорий'], ['павло', 'павел'], ['федір', 'федор'], ['леонід', 'леонид'], ['станіслав', 'станислав'],
  ['костянтин', 'константин'], ['артем', 'артём'], ['валерій', 'валерий'], ['геннадій', 'геннадий'], ['ганна', 'анна'],
  ['марія', 'мария'], ['софія', 'софия'], ['дарія', 'дарья'], ['валентин', 'валентин'], ['аліна', 'алина'],
  ['вадим', 'вадим'], ['кирило', 'кирилл'], ['ілля', 'илья'], ['олег', 'олег'], ['яків', 'яков'], ['лілія', 'лилия'],
  ['людмила', 'людмила'], ['любов', 'любовь'], ['надія', 'надежда'], ['віра', 'вера'], ['зоряна', 'зоряна'],
  ['вячеслав', 'вячеслав'], ['ярослав', 'ярослав'], ['борис', 'борис'], ['тимофій', 'тимофей'], ['матвій', 'матвей'],
  ['аркадій', 'аркадий'], ['едуард', 'эдуард'], ['денис', 'денис'], ['руслан', 'руслан'], ['інна', 'инна'], ['оксана', 'оксана'],
];
const PAIR = new Map<string, string>();
for (const [ua, ru] of NAME_PAIRS) if (ua !== ru) { PAIR.set(ua, ru); PAIR.set(ru, ua); }

export const APOS = /['’ʼ`]/g;
export const HAS_APOS = /['’ʼ`]/;

/** Для порівняння: нижній регістр, без апострофів, ё→е */
export function norm(s: string): string {
  return s.toLowerCase().replace(APOS, '').replace(/ё/g, 'е');
}

/** Слова з поля пошуку: «Бойко Вячеслав» → ['Бойко', 'Вячеслав'] (порядок не важливий) */
export function words(value: string): string[] {
  return value
    .split(/[\s,;:/|+]+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((w) => w.length >= 2 || /\d/.test(w));
}

function sameCase(model: string, word: string): string {
  if (model === model.toUpperCase()) return word.toUpperCase();
  if (model[0] === model[0].toUpperCase()) return word[0].toUpperCase() + word.slice(1);
  return word;
}

/** Варіанти написання слова: апострофи (В’ячеслав / В'ячеслав / Вячеслав) і українська/російська форма імені */
export function variants(word: string): string[] {
  const out = new Set<string>();
  const plain = word.replace(APOS, '');
  out.add(word.replace(APOS, "'"));
  if (HAS_APOS.test(word)) {
    out.add(word.replace(APOS, '’'));
    out.add(plain);
  } else {
    // Апостроф після губних і «р» перед я/ю/є/ї: Вячеслав → В'ячеслав
    const m = plain.match(/^(.*?[бпвмфрБПВМФР])([яюєїЯЮЄЇ].*)$/);
    if (m) {
      out.add(`${m[1]}'${m[2]}`);
      out.add(`${m[1]}’${m[2]}`);
    }
  }
  const pair = PAIR.get(norm(word));
  if (pair) out.add(sameCase(word, pair));
  return [...out].slice(0, 5);
}

// ---------------------------------------------------------------------
// Номери телефонів
// ---------------------------------------------------------------------
const PHONE_RE = /\+?\d[\d\s\-().]{7,}\d/g;

/** Український номер у форматі 0XXXXXXXXX або null */
export function nationalPhone(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('380')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('80')) d = d.slice(1);
  else if (d.length === 9) d = `0${d}`;
  return d.length === 10 && d.startsWith('0') ? d : null;
}

/** Відокремлює номери телефонів від решти слів запиту */
export function splitPhones(value: string): { phones: string[]; rest: string } {
  const phones: string[] = [];
  const rest = value.replace(PHONE_RE, (m) => {
    const p = nationalPhone(m);
    if (!p) return m;
    phones.push(p);
    return ' ';
  });
  return { phones, rest };
}

/** Як номер може бути записаний у резюме (фрази в лапках Диск шукає незалежно від дефісів, дужок і пробілів) */
export function phoneVariants(p: string): string[] {
  const [a, b, c, d] = [p.slice(0, 3), p.slice(3, 6), p.slice(6, 8), p.slice(8)];
  return [p, `38${p}`, `8${p}`, `"${a} ${b} ${c} ${d}"`, `"${a} ${b} ${c}${d}"`, `"${a} ${b}${c}${d}"`, `"${a.slice(1)} ${b} ${c} ${d}"`];
}

/**
 * Диск шукає цілі групи цифр, тому «+38050 259 86 87» не знаходиться за «050 259 86 87».
 * Запасний варіант: останні 7 цифр у звичних групуваннях + код оператора окремо чи разом із 38/8.
 */
export function phoneTailVariants(p: string): { tail: string[]; code: string[] } {
  const t = p.slice(3);
  const code = p.slice(0, 3);
  return {
    tail: [`"${t.slice(0, 3)} ${t.slice(3, 5)} ${t.slice(5)}"`, `"${t.slice(0, 3)} ${t.slice(3)}"`, t, `"${t.slice(0, 2)} ${t.slice(2, 4)} ${t.slice(4)}"`, `"${t.slice(0, 4)} ${t.slice(4)}"`],
    code: [code, `38${code}`, `8${code}`, code.slice(1)],
  };
}

// ---------------------------------------------------------------------
// Підсвічування збігів у тексті резюме
// ---------------------------------------------------------------------
function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Основа слова для підсвічування: без голосного закінчення (Земельне → земельного, право → права) */
export function stem(w: string): string {
  if (w.length < 5) return w;
  const m = w.match(/^(.*?[^аеєиіїоуюяйьАЕЄИІЇОУЮЯЙЬ])[аеєиіїоуюяйьАЕЄИІЇОУЮЯЙЬ]{1,2}$/);
  return m && m[1].length >= 4 ? m[1] : w;
}

/** Регулярний вираз для всіх слів і номерів запиту, або null, якщо підсвічувати нічого */
export function highlightRegex(f: BankFilters): RegExp | null {
  const fields = [f.text, f.position, f.city, f.name, ...f.skills.split(',')].map(splitPhones);
  const pats: string[] = [];
  for (const p of new Set(fields.flatMap((x) => x.phones))) {
    // Будь-які роздільники між цифрами і необов'язковий код країни: +38 (066) 942-43-47
    const digits = p.slice(1).split('').map(esc).join('[\\s\\-().]*');
    pats.push(`(?:\\+?\\s*3\\s*8[\\s\\-().]*)?(?:\\(\\s*)?0?${digits}`);
  }
  const ws = [...new Set(fields.flatMap((x) => words(x.rest)))];
  for (const w of ws) {
    for (const v of variants(w)) {
      // Апостроф будь-який або відсутній; слово може мати закінчення (юрист → юристом)
      const body = stem(v.replace(APOS, '')).split('').map(esc).join("['’ʼ`]?");
      pats.push(`(?<![\\p{L}\\p{N}])${body}[\\p{L}]*`);
    }
  }
  if (!pats.length) return null;
  // Довші варіанти спершу, щоб номер підсвічувався повністю
  pats.sort((x, y) => y.length - x.length);
  return new RegExp(pats.join('|'), 'giu');
}

/** Текст, розбитий на звичайні шматки і збіги */
export function highlightParts(text: string, re: RegExp | null): { text: string; hit: boolean }[] {
  if (!re) return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue;
    const i = m.index ?? 0;
    if (i > last) out.push({ text: text.slice(last, i), hit: false });
    out.push({ text: m[0], hit: true });
    last = i + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false });
  return out;
}
