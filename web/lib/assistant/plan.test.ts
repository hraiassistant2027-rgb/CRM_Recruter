import { describe, expect, it } from 'vitest';
import { afterWakeWord, callTarget, bestMatchScore, cleanPlan, planFromToolCalls, isReplayable, isRiskyLabel, normalizePhrase, ruleCommand, similarity, stripName } from './plan';

const menu = [
  { label: 'База кандидатів', href: '/candidates' },
  { label: 'Перспективні кандидати', href: '/talent-pool' },
  { label: 'Мої задачі', href: '/tasks' },
  { label: 'Календар', href: '/calendar' },
  { label: 'Воронка рекрутингу', href: '/pipeline' },
  { label: 'Звіти та аналітика', href: '/reports' },
  { label: 'Онбординг', href: '/adaptation' },
];

describe('normalizePhrase', () => {
  it('прибирає регістр, розділові знаки і звертання', () => {
    expect(normalizePhrase('Кіра, Відкрий   КАЛЕНДАР!')).toBe('відкрий календар');
    expect(stripName('KIRA відкрий задачі')).toBe('відкрий задачі');
  });
});

describe('ruleCommand', () => {
  it('переходить у розділ меню з урахуванням відмінків', () => {
    expect(ruleCommand('відкрий календар', { menu })?.steps).toEqual([{ type: 'navigate', href: '/calendar' }]);
    expect(ruleCommand('перейди в мої задачі', { menu })?.steps).toEqual([{ type: 'navigate', href: '/tasks' }]);
    expect(ruleCommand('покажи кандидатів', { menu })?.steps).toEqual([{ type: 'navigate', href: '/candidates' }]);
    expect(ruleCommand('відкрий воронку', { menu })?.steps).toEqual([{ type: 'navigate', href: '/pipeline' }]);
    expect(ruleCommand('відкрий перспективних кандидатів', { menu })?.steps).toEqual([{ type: 'navigate', href: '/talent-pool' }]);
    expect(ruleCommand('покажи аналітику', { menu })?.steps).toEqual([{ type: 'navigate', href: '/reports' }]);
    expect(ruleCommand('Календар', { menu })?.steps).toEqual([{ type: 'navigate', href: '/calendar' }]);
    expect(ruleCommand('Кіра зайди в розділ адаптацію', { menu })?.steps).toEqual([{ type: 'navigate', href: '/adaptation' }]);
    expect(ruleCommand('перейди в розділ головна', { menu })?.steps).toEqual([{ type: 'navigate', href: '/' }]);
  });
  it('назад, прокрутка, пошук', () => {
    expect(ruleCommand('назад', { menu })?.steps[0]).toEqual({ type: 'back' });
    expect(ruleCommand('прокрути вниз', { menu })?.steps[0]).toEqual({ type: 'scroll', dir: 'down' });
    expect(ruleCommand('знайди Мельник Анжелу', { menu })?.steps[0]).toEqual({ type: 'search', query: 'Мельник Анжелу', open: 'any' });
    expect(ruleCommand('знайди вакансію зварник', { menu })?.steps[0]).toEqual({ type: 'search', query: 'зварник', open: 'vacancy' });
  });
  it('незнайоме — віддає AI', () => {
    expect(ruleCommand('відкрий Мельник Анжелу', { menu })).toBeNull();
    expect(ruleCommand('створи задачу на завтра', { menu })).toBeNull();
    expect(ruleCommand('знайди Оношко і додай у вакансію бухгалтер', { menu })).toBeNull();
    expect(ruleCommand('знайди Оношко, додай у вакансію', { menu })).toBeNull();
    expect(ruleCommand('знайди Оношко додай у вакансію бухгалтер', { menu })).toBeNull();
  });
});

describe('навчання і безпека', () => {
  it('миттєво повторює лише стабільні команди', () => {
    expect(isReplayable([{ type: 'navigate', href: '/tasks' }])).toBe(true);
    expect(isReplayable([{ type: 'click', label: 'Нова задача' }])).toBe(true);
    expect(isReplayable([{ type: 'click', label: 'Видалити' }])).toBe(false);
    expect(isReplayable([{ type: 'create_task', body: 'Передзвонити' }])).toBe(false);
  });
  it('впізнає небезпечні кнопки', () => {
    expect(isRiskyLabel('Видалити кандидата')).toBe(true);
    expect(isRiskyLabel('Надіслати лист')).toBe(true);
    expect(isRiskyLabel('Зберегти')).toBe(false);
  });
  it('схожість назв', () => {
    expect(similarity('співбесіду', 'Співбесіда з рекрутером')).toBeGreaterThanOrEqual(0.5);
    expect(similarity('офер', 'Співбесіда')).toBe(0);
  });
});

describe('cleanPlan', () => {
  it('прибирає null і відкидає невалідні кроки', () => {
    const p = cleanPlan({
      say: 'Готово',
      confirm: null,
      continue: false,
      steps: [
        { type: 'navigate', href: '/tasks', ref: null, label: null },
        { type: 'navigate', href: 'https://evil.example' },
        { type: 'create_task', body: 'Передзвонити', date: '2026-12-10', time: '10:00', remind: 15, candidate: null },
      ],
    });
    expect(p.steps).toEqual([
      { type: 'navigate', href: '/tasks' },
      { type: 'create_task', body: 'Передзвонити', date: '2026-12-10', time: '10:00', remind: 15 },
    ]);
    expect(p.confirm).toBeNull();
  });
});

describe('слово «Кіра»', () => {
  it('виділяє команду після імені', () => {
    expect(afterWakeWord('Кіра, відкрий календар')).toBe('відкрий календар');
    expect(afterWakeWord('ну кіра знайди Олену')).toBe('знайди Олену');
    expect(afterWakeWord('Кіра')).toBe('');
    expect(afterWakeWord('відкрий календар')).toBeNull();
    expect(afterWakeWord('Кірання')).toBeNull();
  });
});

describe('етапи і вакансії', () => {
  it('«співбесіда» — перший етап співбесіди', () => {
    const stages = ['Перший контакт', 'Співбесіда з рекрутером', 'Співбесіда з керівником', 'Повторна співбесіда'];
    const best = (q: string) => stages.map((n) => ({ n, s: bestMatchScore(q, n) })).sort((a, b) => b.s - a.s)[0].n;
    expect(best('співбесіду з керівником')).toBe('Співбесіда з керівником');
    expect(best('повторну співбесіду')).toBe('Повторна співбесіда');
    expect(bestMatchScore('бухгалтер', 'Бухгалтер (тест категорій)')).toBeGreaterThanOrEqual(6);
  });
});

describe('planFromToolCalls', () => {
  it('інструменти AI → кроки; підтвердження і «подивитись ще»', () => {
    const p = planFromToolCalls('Готово', [
      { name: 'add_to_vacancy', input: { candidate: 'Оношко', vacancy: 'бухгалтер' } },
      { name: 'move_stage', input: { stage: 'співбесіда', date: '2026-12-10', time: '11:00' } },
      { name: 'go_back', input: {} },
      { name: 'ask_confirmation', input: { question: 'Видалити?' } },
      { name: 'look_again', input: {} },
      { name: 'unknown_tool', input: {} },
    ]);
    expect(p.steps).toEqual([
      { type: 'add_to_vacancy', candidate: 'Оношко', vacancy: 'бухгалтер' },
      { type: 'move_stage', stage: 'співбесіда', date: '2026-12-10', time: '11:00' },
      { type: 'back' },
    ]);
    expect(p.confirm).toBe('Видалити?');
    expect(p.continue).toBe(true);
    expect(p.say).toBe('Готово');
  });
});

describe('дзвінок кандидату', () => {
  it('розпізнає «набери / подзвони кандидату …»', () => {
    expect(callTarget('Кіра, набери кандидату Іваненко Марії')).toBe('Іваненко Марії');
    expect(callTarget('подзвони Оношко Олені')).toBe('Оношко Олені');
    expect(callTarget('зателефонуй кандидатці Петренко')).toBe('Петренко');
    expect(callTarget('подзвони йому')).toBeNull();
    expect(callTarget('відкрий календар')).toBeUndefined();
  });
  it('rule parser повертає крок call', () => {
    expect(ruleCommand('подзвони кандидату Смірнову Олегу', { menu: [] })?.steps).toEqual([{ type: 'call', candidate: 'Смірнову Олегу' }]);
  });
  it('AI не може сам підтвердити перенесення', () => {
    const p = planFromToolCalls('', [{ name: 'move_stage', input: { stage: 'офер', date: '2026-12-11', time: '10:00', confirmed: true } }]);
    expect((p.steps[0] as { confirmed?: boolean }).confirmed).toBeUndefined();
  });
});

describe('перепитування', () => {
  it('need_more_info → ask', () => {
    const p = planFromToolCalls('', [{ name: 'need_more_info', input: { question: 'Кого саме?' } }]);
    expect(p.ask).toBe('Кого саме?');
    expect(p.steps).toEqual([]);
  });
});

describe('повне керування голосом', () => {
  const menu = [{ label: 'Кандидати', href: '/candidates' }];
  it('«збережи», «збережи зміни» — миттєво зберегти форму', () => {
    for (const t of ['Кіра, збережи зміни', 'Збережи', 'зберегти', 'збережи картку']) expect(ruleCommand(t, { menu })?.steps).toEqual([{ type: 'submit_form' }]);
  });
  it('«знайди кнопку / фільтр» — не пошук кандидата', () => {
    expect(ruleCommand('знайди кнопку імпорт', { menu })).toBeNull();
    expect(ruleCommand('знайди фільтр джерело', { menu })).toBeNull();
    expect(ruleCommand('знайди Іваненко', { menu })?.steps[0]).toMatchObject({ type: 'search', query: 'Іваненко' });
  });
  it('гід і збереження з інструментів AI', () => {
    const p = planFromToolCalls('Нового кандидата додають кнопкою «Додати кандидата».', [
      { name: 'point', input: { href: '/candidates', label: 'Додати кандидата' } },
      { name: 'submit_form', input: {} },
    ]);
    expect(p.steps).toEqual([{ type: 'point', href: '/candidates', label: 'Додати кандидата' }, { type: 'submit_form' }]);
    expect(isReplayable(p.steps)).toBe(true);
    expect(planFromToolCalls('', [{ name: 'point', input: { href: 'https://evil.com', label: 'x' } }]).steps).toEqual([]);
  });
});
