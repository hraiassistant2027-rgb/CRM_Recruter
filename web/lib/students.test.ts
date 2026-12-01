import { describe, expect, it } from 'vitest';
import { parseCourse, normalizePhone, prepareStudentImport, splitNameNote } from './students';

const H = ['№', 'Джерело', 'Позначка часу', "Прізвище та Ім'я", 'Факультет (як вказано)', 'Курс (як вказано)', 'Телефон', 'Email', "Месенджер для зв'язку", 'Про себе / коментар', 'Файл резюме (посилання)', 'Згода на обробку персональних даних', '№ у вихідному файлі', 'Зауваження'];

describe('імпорт студентів з анкет ярмарків', () => {
  it('розпізнає курс', () => {
    expect(parseCourse('2')).toEqual({ course: 2, raw: null });
    expect(parseCourse('1 курс')).toEqual({ course: 1, raw: null });
    expect(parseCourse('Першому').course).toBe(1);
    expect(parseCourse('2 курс магістратури').course).toBe(6);
    expect(parseCourse('Не навчаюсь')).toEqual({ course: null, raw: 'Не навчаюсь' });
  });
  it('доповнює телефон і виносить приз з імені', () => {
    expect(normalizePhone('506294426')).toEqual({ phone: '0506294426', fixed: true });
    expect(splitNameNote('Кук Юрій  - приз навушники!')).toEqual({ name: 'Кук Юрій', note: 'приз навушники' });
  });
  it('пропускає тестові записи і зливає повторні анкети', () => {
    const r = prepareStudentImport([
      H,
      ['1', 'КНУБА', '45722.5', 'Невгод Олександр', 'БТФ', '3', '0685276051', '', 'Telegram', '', '', '', '1', 'Можливий дубль (той самий телефон): № 2'],
      ['2', 'КНУБА', '45722.6', 'Невгод Олександр Дмитрович', '', '', '+380685276051', 'a@b.com', '', '', 'https://drive.google.com/x', 'Я підтверджую', '2', ''],
      ['3', 'Європейський університет', '', 'Тест', '', '', '', '', '', '', '', '', '3', 'Схоже на тестовий запис'],
      ['4', 'Європейський університет', '', 'Кук Юрій - приз навушники!', '', '2', '0636876894', '', 'Viber', '', '', 'Так', '4', ''],
    ]);
    expect(r.service).toBe(1);
    expect(r.merged).toBe(1);
    expect(r.items).toHaveLength(2);
    const n = r.items[0];
    expect(n.full_name).toBe('Невгод Олександр Дмитрович');
    expect(n.university).toBe('knuba');
    expect(n.course).toBe(3);
    expect(n.email).toBe('a@b.com');
    expect(n.resume_url).toBe('https://drive.google.com/x');
    expect(n.consent_given).toBe(true);
    expect(n.event).toBe('КНУБА, березень 2025');
    expect(r.items[1].university).toBe('eu');
    expect(r.items[1].notes).toContain('навушники');
  });
});
