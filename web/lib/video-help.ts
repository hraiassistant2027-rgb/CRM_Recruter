// «Відеохелпер»: короткі відеоінструкції по CRM.
// Файли лежать у public/help/: <id>.mp4 (відео), <id>.vtt (підписи, їх же читає озвучення), <id>.jpg (обкладинка).
// pages — сторінки, на яких це відео показується першим («Для цієї сторінки»).

export type HelpVideo = {
  id: string;
  title: string;
  summary: string;
  pages: string[];
};

export const HELP_VIDEOS: HelpVideo[] = [
  { id: 'overview', title: 'Огляд CRM: меню, розділи, пошук', summary: 'Де що лежить у меню, як відкрити розділ, знайти кандидата і перемкнути простір.', pages: ['/', '/sections'] },
  { id: 'add-candidate', title: 'Як додати кандидата', summary: 'Новий кандидат вручну, обов’язкові поля і завантаження кількох резюме одразу.', pages: ['/candidates', '/candidates/new', '/candidates/import'] },
  { id: 'candidate-card', title: 'Картка кандидата', summary: 'Нотатка, редагування, лист кандидату і де дивитися історію.', pages: ['/candidates/*'] },
  { id: 'add-vacancy', title: 'Як створити вакансію', summary: 'Нова вакансія, рекрутер, зарплата і статус.', pages: ['/vacancies', '/vacancies/new'] },
  { id: 'pipeline', title: 'Воронка: етапи відбору', summary: 'Додати кандидата у відбір, перенести на етап, призначити співбесіду, відмова.', pages: ['/pipeline', '/vacancies/*'] },
  { id: 'archive', title: 'Де архів', summary: 'Кошик кандидатів (і як відновити) та закриті вакансії.', pages: ['/candidates', '/vacancies'] },
  { id: 'resume-bank', title: 'Банк резюме', summary: 'Перспективні, Холодна база, Студенти і пошук в архіві резюме.', pages: ['/sections/resumes', '/talent-pool', '/cold-base', '/students', '/resume-bank'] },
  { id: 'my-day', title: 'Мій день: задачі і календар', summary: 'Нова задача з нагадуванням, позначка «виконано» і календар.', pages: ['/sections/my-day', '/tasks', '/calendar'] },
  { id: 'communications', title: 'Комунікації і шаблони листів', summary: 'Листування з кандидатами, новий лист і шаблони.', pages: ['/inbox', '/templates', '/templates/*'] },
  { id: 'analytics', title: 'Аналітика', summary: 'Звіти, результати рекрутерів і витрати на пошук.', pages: ['/sections/analytics', '/reports', '/reports/analytics', '/recruiters', '/ad-costs'] },
  { id: 'onboarding', title: 'Онбординг: опитувальники', summary: 'Як створити опитувальник і надіслати посилання новому колезі.', pages: ['/adaptation', '/adaptation/*'] },
  { id: 'growth', title: 'Розвиток і комунікації', summary: 'Навчання, кар’єрні заходи, вузи і проєкти участі.', pages: ['/sections/growth', '/learning', '/learning/*', '/career-events', '/universities', '/universities/*', '/growth-projects', '/growth-projects/*'] },
  { id: 'feedback', title: 'Доробки: повідомити про помилку', summary: 'Виділити місце на екрані, написати коментар і надіслати.', pages: ['/feedback'] },
  { id: 'kira', title: 'KIRA: команди голосом', summary: 'Як покликати KIRA, дати команду і що вона вміє.', pages: [] },
];

export const helpFile = (id: string, ext: 'mp4' | 'vtt' | 'jpg') => `/help/${id}.${ext}`;

// Чи підходить шаблон сторінки: '/candidates' — лише ця сторінка, '/candidates/*' — будь-яка вкладена
function matches(pattern: string, path: string): boolean {
  if (pattern.endsWith('/*')) {
    const base = pattern.slice(0, -2);
    return path.startsWith(`${base}/`) && path.length > base.length + 1;
  }
  return path === pattern || (pattern !== '/' && path === `${pattern}/`);
}

// Відео для поточної сторінки: де сторінка вказана точно, а якщо таких немає — для вкладених сторінок
// (/candidates/new — «Як додати кандидата», а не «Картка кандидата»)
export function videosForPath(path: string): HelpVideo[] {
  const clean = (path.split(/[?#]/)[0] || '/').replace(/(.)\/+$/, '$1');
  const exact = HELP_VIDEOS.filter((v) => v.pages.some((p) => !p.endsWith('/*') && matches(p, clean)));
  if (exact.length) return exact;
  return HELP_VIDEOS.filter((v) => v.pages.some((p) => p.endsWith('/*') && matches(p, clean)));
}

export type Cue = { start: number; end: number; text: string };

function toSeconds(t: string): number {
  const parts = t.trim().replace(',', '.').split(':').map(Number);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

// Розбір WebVTT: лише час і текст (без стилів)
export function parseVtt(src: string): Cue[] {
  const cues: Cue[] = [];
  for (const block of src.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n').filter(Boolean);
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    const text = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (text) cues.push({ start: toSeconds(a), end: toSeconds(b.trim().split(/\s+/)[0]), text });
  }
  return cues;
}
