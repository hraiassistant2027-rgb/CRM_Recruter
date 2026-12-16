'use client';
import { usePathname, useSearchParams } from 'next/navigation';
import { resolveView } from '@/lib/dashboard-view';

const MINI: Record<string, string> = { kan: '/banners/kan-lid.webp?v=6', homehub: '/banners/homehub-lid.webp?v=8' };

// Позначка поточного простору в шапці. На дашборді вона стоїть поруч із привітанням — тут лише відступ.
// На «Моєму столі» велика шапка простору «згортається» в маленький ярлик-банер.
export function WorkspaceChip({ name, greeting, code = 'kan', homehub = false, deskFirst = false }: { name: string; greeting: string; code?: string; homehub?: boolean; deskFirst?: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  // Дашборд: простір і привітання в одному рядку з пошуком і профілем
  if (pathname === '/') {

    // Великі шапки над розділами — лише у вигляді «KAN + Home Talent»; там зліва текстова позначка простору.
    // На «Моєму столі» і в одному просторі («Лише KAN Talent», Home Talent) — маленький ярлик-банер.
    const bigBanner = resolveView(params.get('view'), homehub, deskFirst) === 'both';
    return (
      <div className="flex min-w-0 items-center gap-3 max-md:order-last max-md:w-full md:mr-auto md:gap-5">
        {bigBanner ? (
          <WorkspaceBadge name={name} large className="shrink-0 max-md:hidden" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img key="desk" src={MINI[code] ?? MINI.kan} alt={name} title={name} className="banner-mini h-9 w-auto shrink-0 select-none md:h-14" draggable={false} />
        )}
        <div className="min-w-0">
          <h1 className="text-lg font-bold md:truncate md:text-[26px] leading-tight tracking-tight text-ink">{greeting}</h1>
          <p className="text-sm text-ink-soft max-md:hidden md:truncate">Короткий огляд рекрутингу</p>
        </div>
      </div>
    );
  }
  return <WorkspaceBadge name={name} className="mr-auto hidden md:inline-flex" />;
}

export function WorkspaceBadge({ name, className = '', large = false }: { name: string; className?: string; large?: boolean }) {
  return (
    <span className={`items-center gap-2 rounded-full bg-white font-semibold text-accent-strong shadow-card ${large ? 'inline-flex h-11 px-5 text-sm' : 'px-3.5 py-1.5 text-xs'} ${className}`}>
      <span className={`rounded-full bg-accent ${large ? 'h-2.5 w-2.5' : 'h-2 w-2'}`} aria-hidden />
      {name}
    </span>
  );
}
