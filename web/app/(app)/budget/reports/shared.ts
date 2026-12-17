// Розділи конструктора звітів
export const REPORT_SECTIONS: [string, string][] = [
  ['summary', 'Резюме'],
  ['details', 'Деталізація'],
  ['cats', 'Категорії'],
  ['months', 'План / факт'],
  ['funding', 'Рух коштів'],
  ['recurring', 'Регулярні платежі'],
  ['events', 'Івенти'],
  ['upcoming', 'Майбутні платежі'],
  ['docs', 'Документи'],
  ['comments', 'Коментарі'],
  ['attachments', 'Додатки'],
];

// Готові звіти: назва → розділи
export const READY: [string, string[]][] = [
  ['Зведений фінансовий звіт', ['summary', 'cats', 'months', 'funding', 'recurring', 'events', 'upcoming', 'docs']],
  ['За категоріями', ['summary', 'cats']],
  ['Регулярні платежі', ['recurring', 'upcoming']],
  ['Івенти та проєкти', ['events']],
  ['Рух отриманих коштів', ['funding']],
  ['План / факт', ['summary', 'months']],
  ['Документальне підтвердження', ['docs', 'attachments']],
  ['Індивідуальний звіт', []],
];

export function viewHref(title: string, from: string, to: string, s: string[], extra?: Record<string, string>) {
  const q = new URLSearchParams({ title, from, to, ...extra });
  s.forEach((x) => q.append('s', x));
  return `/budget/reports/view?${q.toString()}`;
}

