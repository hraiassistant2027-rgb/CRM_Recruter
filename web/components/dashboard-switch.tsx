'use client';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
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

// Перемикач у шапці сайту — по центру, в одному рядку з привітанням і сповіщеннями (лише на головній)
export function HeaderDashboardSwitch({ homehub, label }: { homehub: boolean; label: string }) {
  const pathname = usePathname();
  const params = useSearchParams();
  if (pathname !== '/') return null;
  const v = params.get('view');
  const view: DashboardView = v === 'desk' ? 'desk' : v === 'kan' || !homehub ? 'kan' : 'both';
  return (
    <div className="mx-auto flex justify-center max-xl:order-last max-xl:w-full">
      <DashboardSwitch view={view} homehub={homehub} label={label} />
    </div>
  );
}
