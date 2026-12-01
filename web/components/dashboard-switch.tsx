import Link from 'next/link';
import { LayoutDashboard, UserRound } from 'lucide-react';

export type DashboardView = 'desk' | 'kan' | 'both';

// Перемикач головної сторінки: мій робочий стіл / дашборд простору / KAN + HomeHub
export function DashboardSwitch({ view, homehub, label = 'KAN Talent' }: { view: DashboardView; homehub: boolean; label?: string }) {
  const btn = (active: boolean) =>
    `inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors ${active ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel hover:text-ink'}`;
  return (
    <nav className="glass inline-flex h-11 items-center gap-1 rounded-full bg-white p-1 shadow-card" aria-label="Вигляд головної сторінки">
      <Link href="/?view=desk" aria-current={view === 'desk' ? 'page' : undefined} className={btn(view === 'desk')}>
        <UserRound className="h-4 w-4" aria-hidden /> Мій стіл
      </Link>
      <Link href={homehub ? '/?view=kan' : '/'} aria-current={view === 'kan' ? 'page' : undefined} className={btn(view === 'kan')}>
        <LayoutDashboard className="h-4 w-4" aria-hidden /> {homehub ? `Лише ${label}` : label}
      </Link>
      {homehub && (
        <Link href="/" aria-current={view === 'both' ? 'page' : undefined} className={btn(view === 'both')}>
          KAN + HomeHub
        </Link>
      )}
    </nav>
  );
}
