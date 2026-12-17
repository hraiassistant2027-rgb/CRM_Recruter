// Групи головного меню. У боковому меню група — один пункт; натиснувши на нього,
// користувач потрапляє на сторінку групи з великими плитками підрозділів.
// Самі пункти меню (назви, права, видимість) і далі зберігаються в базі (menu_items).
import type { MenuLink } from '@/lib/permissions';

export type MenuTile = { ref: string; name?: string; icon?: string; text: string };
export type MenuGroup = { key: string; name: string; icon: string; description: string; tiles: MenuTile[] };

export const MENU_GROUPS: MenuGroup[] = [
  {
    key: 'resumes',
    name: 'Банк резюме',
    icon: 'library',
    description: 'Усі, кого варто тримати під рукою для майбутніх вакансій',
    tiles: [
      { ref: 'talent_pool', text: 'Хороші кандидати, які не підійшли під конкретну пропозицію. CRM пропонує їх на нові вакансії.' },
      { ref: 'cold_base', text: 'Кандидати, яким відмовили або які відмовились і зараз ніде не в роботі. Позначені тегами.' },
      { ref: 'students', text: 'Студенти університетів: майбутні практиканти, стажери і працівники.' },
      { ref: 'resume_bank', name: 'Архів резюме', icon: 'archive', text: 'Пошук по архіву резюме на Google Диску.' },
    ],
  },
  {
    key: 'vacancies',
    name: 'Вакансії',
    icon: 'briefcase',
    description: 'Відкриті вакансії і кандидати на кожному етапі відбору',
    tiles: [
      { ref: 'vacancies', name: 'Список вакансій', text: 'Усі вакансії з їхніми статусами, рекрутерами і кандидатами.' },
      { ref: 'pipeline', text: 'Кандидати по етапах відбору для кожної вакансії.' },
    ],
  },
  {
    key: 'my-day',
    name: 'Мій день',
    icon: 'sun',
    description: 'Ваші задачі, календар і листування',
    tiles: [
      { ref: 'tasks', text: 'Особистий планінг: задачі, нагадування і закріплені на сьогодні.' },
      { ref: 'calendar', text: 'Ваші особисті задачі з датою на тиждень і місяць. Бачите лише ви.' },
      { ref: 'inbox', text: 'Листування з кандидатами та будь-якими адресатами: надіслані листи і відповіді.' },
    ],
  },
  {
    key: 'analytics',
    name: 'Аналітика',
    icon: 'bar-chart-3',
    description: 'Звіти і результати рекрутерів',
    tiles: [
      { ref: 'reports', text: 'Збирається автоматично з вакансій, воронки кандидатів і календаря.' },
      { ref: 'recruiters', text: 'Навантаження зараз і результати кожного рекрутера за період.' },
    ],
  },
  {
    key: 'budget',
    name: 'Бюджет на підбір',
    icon: 'piggy-bank',
    description: 'План і факт витрат на пошук людей: реклама, сервіси, заходи, навчання, агенції',
    tiles: [
      { ref: 'budget', text: 'Фактичні витрати, план, отримане фінансування і залишок; план / факт за місяцями, найближчі платежі, що чекає погодження.' },
      { ref: 'budget_expenses', text: 'Усі витрати з фільтрами, погодженням керівника і чеками. Реклама вакансій підтягується сама.' },
      { ref: 'budget_recurring', text: 'Підписки на сайти, бази резюме й AI-сервіси: наступна оплата, нагадування і прогноз на рік.' },
      { ref: 'budget_events', text: 'Фінансові кабінети заходів: кошторис, транші, документи, звіт і історія.' },
      { ref: 'budget_documents', text: 'Єдиний архів чеків, рахунків і актів з пошуком; що оплачено без документа.' },
      { ref: 'budget_calendar', text: 'Що і коли оплатити цього місяця: заплановано, оплачено, прострочено.' },
      { ref: 'budget_reports', text: 'Конструктор звітів, готові звіти й шаблони, друк / PDF, Word, Excel і архів звітів.' },
      { ref: 'ad_costs', text: 'Ціна публікацій, собівартість кожної вакансії, вартість одного найму і порівняння джерел.' },
    ],
  },
  {
    key: 'growth',
    name: 'Розвиток і комунікації',
    icon: 'sprout',
    description: 'Навчання команди, кар’єрні заходи і ярмарки вакансій, вузи, з якими ми на зв’язку',
    tiles: [
      { ref: 'learning', text: 'Конференції, курси, вебінари і тренінги з HR і рекрутингу. CRM сама знаходить нові, а відмічені стають у ваш календар.' },
      { ref: 'career_events', text: 'Дні кар’єри у вузах, ярмарки вакансій, зустрічі зі студентами і випускниками. Відстежуються автоматично.' },
      { ref: 'universities', text: 'Картки навчальних закладів: фото, опис, контактні особи і графік корисних для нас заходів.' },
      { ref: 'growth_projects', text: 'Заходи, у яких ми брали участь: дати, учасники, усі розроблені матеріали і скільки студентів внесли в базу.' },
    ],
  },
  {
    key: 'settings',
    name: 'Налаштування',
    icon: 'settings',
    description: 'Налаштування системи, шаблони листів, конструктор і доробки',
    tiles: [
      { ref: 'settings', name: 'Налаштування системи', icon: 'sliders', text: 'Користувачі та ролі, довідники, сайти вакансій, етапи воронки.' },
      { ref: 'templates', text: 'Шаблони листів кандидатам, які підставляються під час надсилання.' },
      { ref: 'builder', text: 'Власні поля в картках кандидата і вакансії.' },
      { ref: 'feedback', text: 'Помилки і пропозиції від команди зі скріном екрана. Позначайте термінові і виконані.' },
    ],
  },
];

// Порядок верхнього рівня меню. «*» — місце для пунктів поза групами (наприклад, власних сторінок з Конструктора).
const TOP_ORDER = ['dashboard', 'candidates', 'group:resumes', 'group:vacancies', 'group:my-day', 'group:analytics', 'group:budget', 'adaptation', 'group:growth', '*', 'group:settings'];

export function groupHref(key: string) {
  return `/sections/${key}`;
}

export type NavEntry = MenuLink & { match: string[] };
export type GroupTile = MenuLink & { text: string };

// Доступні користувачу плитки групи (пункти, яких він не бачить у меню, не показуються)
export function groupTiles(group: MenuGroup, items: MenuLink[]): GroupTile[] {
  return group.tiles.flatMap((t) => {
    const item = items.find((i) => i.ref === t.ref);
    return item ? [{ ...item, name: t.name ?? item.name, icon: t.icon ?? item.icon, text: t.text }] : [];
  });
}

// Перетворює плаский список доступних пунктів на меню з групами.
// Група показується, якщо в ній є хоча б один доступний підрозділ.
export function groupedNav(items: MenuLink[]): NavEntry[] {
  const grouped = new Set(MENU_GROUPS.flatMap((g) => g.tiles.map((t) => t.ref)));
  const slots = new Map<string, NavEntry[]>();
  for (const g of MENU_GROUPS) {
    const tiles = groupTiles(g, items);
    if (tiles.length) {
      slots.set(`group:${g.key}`, [{ id: `group:${g.key}`, ref: null, name: g.name, icon: g.icon, href: groupHref(g.key), match: tiles.map((t) => t.href) }]);
    }
  }
  const rest: NavEntry[] = [];
  for (const i of items) {
    if (i.ref && grouped.has(i.ref)) continue;
    const entry = { ...i, match: [] };
    if (i.ref && TOP_ORDER.includes(i.ref)) slots.set(i.ref, [entry]);
    else rest.push(entry);
  }
  slots.set('*', rest);
  return TOP_ORDER.flatMap((k) => slots.get(k) ?? []);
}
