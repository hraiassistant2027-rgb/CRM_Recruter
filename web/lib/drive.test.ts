import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/google', () => ({ googleFetch: vi.fn() }));

const { buildQuery, folderIdFromLink, q, variants, words, isJunk, nameScore } = await import('./drive');
const F = { text: '', position: '', city: '', skills: '', name: '', type: '' as const, since: '', until: '' };

describe('банк резюме: пошук на Google Диску', () => {
  it('посилання на папку -> ідентифікатор', () => {
    expect(folderIdFromLink('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing')).toBe('1AbCdEfGhIjKlMnOp');
    expect(folderIdFromLink('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp')).toBe('1AbCdEfGhIjKlMnOp');
    expect(folderIdFromLink('не посилання')).toBeNull();
  });
  it('лапки в запиті екрануються', () => {
    expect(q("кам'янське")).toBe("'кам\\'янське'");
  });
  it('фільтри перетворюються на запит Диска', () => {
    const query = buildQuery({ text: '', position: 'прораб', city: 'Київ', skills: 'AutoCAD, кошторис', name: '', type: 'pdf', since: '2024-01-01', until: '' });
    expect(query).toContain("fullText contains 'прораб'");
    expect(query).toContain("fullText contains 'Київ'");
    expect(query).toContain("fullText contains 'AutoCAD'");
    expect(query).toContain("fullText contains 'кошторис'");
    expect(query).toContain("mimeType = 'application/pdf'");
    expect(query).toContain("modifiedTime >= '2024-01-01T00:00:00'");
  });
  it('кожне слово шукається окремо, у будь-якому порядку', () => {
    const query = buildQuery({ ...F, text: 'Бойко Вячеслав', position: 'юрист', name: 'Бойко' });
    expect(query).toContain("fullText contains 'Бойко'");
    expect(query).toContain("fullText contains 'юрист'");
    expect(query).toContain("(fullText contains 'Вячеслав' or fullText contains 'В\\'ячеслав'");
    expect(query).toContain("name contains 'Бойко'");
    expect(query).not.toContain("'Бойко Вячеслав'");
  });
  it('варіанти написання імен', () => {
    expect(variants('Вячеслав')).toEqual(expect.arrayContaining(['Вячеслав', "В'ячеслав", 'В’ячеслав']));
    expect(variants('В’ячеслав')).toEqual(expect.arrayContaining(["В'ячеслав", 'Вячеслав']));
    expect(variants('Сергій')).toContain('Сергей');
    expect(variants('ТАТЬЯНА')).toContain('ТЕТЯНА');
    expect(variants('бригадир')).toEqual(['бригадир']);
    expect(words(' «Бойко»,  Вячеслав. ')).toEqual(['Бойко', 'Вячеслав']);
  });
  it('тимчасові файли Word не показуються', () => {
    expect(isJunk('~$кл ОИП Людвиченко.doc')).toBe(true);
    expect(isJunk('~$мборская Марина 1.docx')).toBe(true);
    expect(isJunk('Абросімов Євген Олександрович!!.doc')).toBe(false);
  });
  it('спершу резюме, у назві яких є всі слова', () => {
    expect(nameScore('Бойко Вячеслав Владимирович.docx', { ...F, text: 'Бойко Вячеслав' })).toEqual({ hits: 2, total: 2 });
    expect(nameScore('Бойко Станіслав.docx', { ...F, text: 'бойко вячеслав' })).toEqual({ hits: 1, total: 2 });
    expect(nameScore('Проценко Зоряна.rtf', { ...F, text: 'Бойко' })).toEqual({ hits: 0, total: 1 });
  });
  it('номер телефону шукається в усіх записах', () => {
    const query = buildQuery({ ...F, text: '+38 068 936 51 79' });
    expect(query).toContain(`(fullText contains '0689365179' or fullText contains '380689365179'`);
    expect(query).toContain(`fullText contains '"068 936 51 79"'`);
    expect(query).not.toContain("fullText contains '38')");
  });
  it('номер із нестандартними групами цифр: + 38050 259 86 87', () => {
    const query = buildQuery({ ...F, text: '+ 38050 259 86 87' });
    expect(query).toContain(`((fullText contains '"259 86 87"' or`);
    expect(query).toContain(`fullText contains '38050'`);
  });
});
