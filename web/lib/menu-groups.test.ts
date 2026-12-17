import { describe, expect, it } from 'vitest';
import { groupedNav, groupTiles, MENU_GROUPS } from '@/lib/menu-groups';
import type { MenuLink } from '@/lib/permissions';

const link = (ref: string | null, name: string, href: string): MenuLink => ({ id: name, ref, name, icon: null, href });

const all = [
  link('dashboard', 'Дашборд', '/'),
  link('candidates', 'База кандидатів', '/candidates'),
  link('resume_bank', 'Банк резюме', '/resume-bank'),
  link('talent_pool', 'Перспективні кандидати', '/talent-pool'),
  link('cold_base', 'Холодна база', '/cold-base'),
  link('students', 'Студенти', '/students'),
  link('vacancies', 'Вакансії', '/vacancies'),
  link('pipeline', 'Воронка рекрутингу', '/pipeline'),
  link('tasks', 'Мої задачі', '/tasks'),
  link('calendar', 'Календар', '/calendar'),
  link('adaptation', 'Адаптація', '/adaptation'),
  link('inbox', 'Комунікації', '/inbox'),
  link('recruiters', 'Рекрутери', '/recruiters'),
  link('reports', 'Звіти та аналітика', '/reports'),
  link('ad_costs', 'Витрати на пошук', '/ad-costs'),
  link('budget', 'Огляд бюджету', '/budget'),
  link('budget_expenses', 'Реєстр витрат', '/budget/expenses'),
  link('templates', 'Шаблони листів', '/templates'),
  link(null, 'Власна сторінка', '/p/x'),
  link('settings', 'Налаштування', '/settings'),
  link('builder', 'Конструктор CRM', '/builder'),
];

describe('groupedNav', () => {
  it('складає меню з груп у погодженому порядку', () => {
    expect(groupedNav(all).map((e) => e.name)).toEqual([
      'Дашборд', 'База кандидатів', 'Банк резюме', 'Вакансії', 'Мій день', 'Аналітика', 'Бюджет на підбір', 'Адаптація', 'Власна сторінка', 'Налаштування',
    ]);
    const bank = groupedNav(all).find((e) => e.name === 'Банк резюме')!;
    expect(bank.href).toBe('/sections/resumes');
    expect(bank.match).toEqual(['/talent-pool', '/cold-base', '/students', '/resume-bank']);
  });

  it('ховає групу без доступних підрозділів', () => {
    const recruiter = all.filter((i) => !['settings', 'builder', 'templates', 'recruiters', 'reports', 'ad_costs', 'budget', 'budget_expenses'].includes(i.ref ?? ''));
    const names = groupedNav(recruiter).map((e) => e.name);
    expect(names).not.toContain('Налаштування');
    expect(names).not.toContain('Аналітика');
    expect(names).not.toContain('Бюджет на підбір');
  });

  it('рекрутер бачить у «Бюджеті на підбір» лише «Витрати на пошук»', () => {
    const recruiter = all.filter((i) => !['budget', 'budget_expenses'].includes(i.ref ?? ''));
    const budget = groupedNav(recruiter).find((e) => e.name === 'Бюджет на підбір')!;
    expect(budget.match).toEqual(['/ad-costs']);
    const full = groupedNav(all).find((e) => e.name === 'Бюджет на підбір')!;
    expect(full.match).toEqual(['/budget', '/budget/expenses', '/ad-costs']);
  });
});

describe('groupTiles', () => {
  it('перейменовує теперішній Банк резюме на Архів резюме', () => {
    const tiles = groupTiles(MENU_GROUPS[0], all);
    expect(tiles.map((t) => t.name)).toEqual(['Перспективні кандидати', 'Холодна база', 'Студенти', 'Архів резюме']);
  });
});
