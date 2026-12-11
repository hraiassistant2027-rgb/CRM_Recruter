import { describe, expect, it } from 'vitest';
import { prepareSpeech } from './speech';

describe('prepareSpeech', () => {
  it('дати й час словами', () => {
    expect(prepareSpeech('Призначила: співбесіда на 10.12 о 14:00.')).toBe('Призначила: співбе́сіда на 10 грудня о чотирна́дцятій.');
    expect(prepareSpeech('Задача на 05.01.2027 о 9:30')).toBe("Задача на 5 січня 2027 року о дев'ятій 30");
    expect(prepareSpeech('о 11:05')).toBe('об одина́дцятій нуль 5');
  });
  it('абревіатури', () => {
    expect(prepareSpeech('Листи в CRM через Gmail, HR і IT')).toBe('Листи в сі-ар-ем через джимейл, ейч-ар і ай-ті');
  });
  it('наголоси і лапки', () => {
    expect(prepareSpeech('Додала у вакансію «Бухгалтер»')).toBe('Додала у вака́нсію Бухгалтер');
    expect(prepareSpeech('Новий кандидат')).toBe('Нови́й кандидат');
  });
  it('не чіпає й та ї', () => {
    expect(prepareSpeech('їжак йде')).toBe('їжак йде');
  });
});
