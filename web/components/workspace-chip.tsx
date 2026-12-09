'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { resolveView } from '@/lib/dashboard-view';

const MINI: Record<string, string> = { kan: '/banners/kan-lid.webp?v=6', homehub: '/banners/homehub-lid.webp?v=6' };

// Позначка поточного простору в шапці. На дашборді вона стоїть поруч із привітанням — тут лише відступ.
// На «Моєму столі» велика шапка простору «згортається» в маленький ярлик-банер.
export function WorkspaceChip({ name, greeting, code = 'kan', homehub = false, deskFirst = false }: { name: string; greeting: string; code?: string; homehub?: boolean; deskFirst?: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  // Дашборд: простір і привітання в одному рядку з пошуком і профілем
  if (pathname === '/') {

    // Великі шапки над розділами — лише у вигляді «KAN + HomeHub»; там зліва текстова позначка простору.
    // На «Моєму столі» і в одному просторі («Лише KAN Talent», HomeHub) — маленький ярлик-банер.
    const bigBanner = resolveView(params.get('view'), homehub, deskFirst) === 'both';
    return (
      <div className="mr-auto flex min-w-0 items-center gap-5">
        {bigBanner ? (
          <WorkspaceBadge name={name} large className="shrink-0" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key="desk" src={MINI[code] ?? MINI.kan} alt={name} title={name} className="banner-mini h-14 w-auto shrink-0 select-none" draggable={false} />
        )}
        <div className="min-w-0">
          <h1 className="truncate text-[26px] font-bold leading-tight tracking-tight text-ink">{greeting}</h1>
          <p className="truncate text-sm text-ink-soft">Короткий огляд рекрутингу</p>
        </div>
      </div>
    );
  }
  return <WorkspaceBadge name={name} className="mr-auto hidden sm:inline-flex" />;
}

export function WorkspaceBadge({ name, className = '', large = false }: { name: string; className?: string; large?: boolean }) {
  return (
    <span className={`items-center gap-2 rounded-full bg-white font-semibold text-accent-strong shadow-card ${large ? 'inline-flex h-11 px-5 text-sm' : 'px-3.5 py-1.5 text-xs'} ${className}`}>
      <span className={`rounded-full bg-accent ${large ? 'h-2.5 w-2.5' : 'h-2 w-2'}`} aria-hidden />
      {name}
    </span>
  );
}
