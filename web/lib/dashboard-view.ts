// Вигляд головної сторінки: «Мій стіл» / дашборд простору / KAN + Home Talent (спільне для сервера і браузера)
export type DashboardView = 'desk' | 'kan' | 'both';

// Хто після входу бачить «Мій стіл»: усі, крім адміністраторів (вони керують користувачами)
export function isDeskFirst(permissions: Record<string, unknown>): boolean {
  return !('users.manage' in permissions);
}

// Явний ?view=…, інакше — за роллю
export function resolveView(param: string | string[] | undefined | null, homehub: boolean, deskFirst: boolean): DashboardView {
  const v = Array.isArray(param) ? param[0] : param;
  if (v === 'desk') return 'desk';
  if (v === 'kan') return 'kan';
  if (v === 'both') return homehub ? 'both' : 'kan';
  if (deskFirst) return 'desk';
  return homehub ? 'both' : 'kan';
}
