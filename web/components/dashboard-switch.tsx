'use client';
import Link from '@/components/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { LayoutDashboard, UserRound } from 'lucide-react';

import { resolveView, type DashboardView } from '@/lib/dashboard-view';

export type { DashboardView };

// Перемикач головної сторінки: мій робочий стіл / дашборд простору / KAN + Home Talent
export function DashboardSwitch({ view, homehub, label = 'KAN Talent' }: { view: DashboardView; homehub: boolean; label?: string }) {
  const btn = (active: boolean) =>
    `inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors max-md:px-3 max-md:text-[13px] ${active ? 'bg-accent text-on-accent' : 'text-ink-soft hover:bg-panel hover:text-ink'}`;
  return (
    <nav className="glass inline-flex h-11 max-w-full items-center gap-1 rounded-full bg-white p-1 shadow-card" aria-label="Вигляд головної сторінки">
      <Link href="/?view=desk" aria-current={view === 'desk' ? 'page' : undefined} className={btn(view === 'desk')}>
        <UserRound className="h-4 w-4 max-sm:hidden" aria-hidden /> Мій стіл
      </Link>
      <Link href="/?view=kan" aria-current={view === 'kan' ? 'page' : undefined} className={btn(view === 'kan')}>
        <LayoutDashboard className="h-4 w-4 max-sm:hidden" aria-hidden /> {homehub ? <><span className="max-sm:hidden">Лише </span>{label}</> : label}
      </Link>
      {homehub && (
        <Link href="/?view=both" aria-current={view === 'both' ? 'page' : undefined} className={btn(view === 'both')}>
          KAN + Home Talent
        </Link>
      )}
    </nav>
  );
}

// Перемикач у шапці сайту — по центру, в одному рядку з привітанням і сповіщеннями (лише на головній)
export function HeaderDashboardSwitch({ homehub, label, deskFirst }: { homehub: boolean; label: string; deskFirst: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  if (pathname !== '/') return null;
  const view = resolveView(params.get('view'), homehub, deskFirst);
  return (
    <div className="mx-auto flex justify-center max-xl:order-last max-xl:w-full">
      <DashboardSwitch view={view} homehub={homehub} label={label} />
    </div>
  );
}
