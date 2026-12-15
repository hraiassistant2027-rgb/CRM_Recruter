import { describe, expect, it } from 'vitest';
import { highlightParts, highlightRegex, nationalPhone, phoneVariants, splitPhones } from './bank-search';

const F = { text: '', position: '', city: '', skills: '', name: '', type: '' as const, since: '', until: '' };
const hits = (text: string, f: Partial<typeof F>) => highlightParts(text, highlightRegex({ ...F, ...f })).filter((p) => p.hit).map((p) => p.text);

describe('банк резюме: телефони і підсвічування', () => {
  it('номер у будь-якому записі зводиться до одного', () => {
    for (const raw of ['+ 38066 942 43 47', '066-942-43-47', '0669424347', '+38 066 942 43 47', '+380669424347', '(066) 942-43-47', '66 942 43 47']) {
      expect(nationalPhone(raw)).toBe('0669424347');
    }
    expect(nationalPhone('15.05.1991')).toBeNull();
  });
  it('номер відокремлюється від слів запиту', () => {
    expect(splitPhones('Бойко +38 066 942 43 47 юрист')).toEqual({ phones: ['0669424347'], rest: 'Бойко   юрист' });
    expect(splitPhones('з 2015 по 2017').phones).toEqual([]);
  });
  it('варіанти номера для пошуку на Диску', () => {
    expect(phoneVariants('0669424347')).toEqual(
      expect.arrayContaining(['0669424347', '380669424347', '"066 942 43 47"', '"066 942 4347"', '"066 9424347"']),
    );
  });
  it('номер підсвічується в будь-якому записі', () => {
    const text = 'Тел: 066-942-43-47, моб. +38 (066) 942 43 47, ще 0669424347; інший 067-111-22-33';
    expect(hits(text, { text: '0669424347' })).toEqual(['066-942-43-47', '+38 (066) 942 43 47', '0669424347']);
  });
  it('слова підсвічуються з закінченнями і в будь-якому написанні', () => {
    const text = 'Юрист з земельного права. Земельне право — В’ячеслав Бойко, юристом 6 років. Обойко';
    expect(hits(text, { text: 'Земельне право', position: 'юрист', name: 'Вячеслав' })).toEqual([
      'Юрист', 'земельного', 'права', 'Земельне', 'право', 'В’ячеслав', 'юристом',
    ]);
  });
  it('без запиту нічого не підсвічується', () => {
    expect(highlightRegex(F)).toBeNull();
  });
  it('номер у записі «+ 38050 259 86 87» підсвічується повністю', () => {
    expect(hits('Phone: + 38050 259 86 87', { text: '+ 38050 259 86 87' })).toEqual(['+ 38050 259 86 87']);
    expect(hits('Phone: + 38050 259 86 87', { text: '050-259-86-87' })).toEqual(['+ 38050 259 86 87']);
  });
});
