'use client';
import { usePathname, useSearchParams } from 'next/navigation';

const MINI: Record<string, string> = { kan: '/banners/kan-lid.webp?v=5', homehub: '/banners/homehub-lid.webp?v=5' };

// Позначка поточного простору в шапці. На дашборді вона стоїть поруч із привітанням — тут лише відступ.
// На «Моєму столі» велика шапка простору «згортається» в маленький ярлик-банер.
export function WorkspaceChip({ name, greeting, code = 'kan', homehub = false }: { name: string; greeting: string; code?: string; homehub?: boolean }) {
  const pathname = usePathname();
  const params = useSearchParams();
  // Дашборд: простір і привітання в одному рядку з пошуком і профілем
  if (pathname === '/') {
    // Шапка простору завжди згорнута в маленький ярлик-банер зліва (як на «Моєму столі»).
    // У вигляді «KAN + HomeHub» — два ярлики поруч, у порядку колонок.
    const both = homehub && params.get('view') !== 'desk' && params.get('view') !== 'kan';
    const codes = both ? [code, 'homehub'] : [code];
    return (
      <div className="mr-auto flex min-w-0 items-center gap-5">
        <div className="flex shrink-0 items-center gap-2">
          {codes.map((c) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={c} src={MINI[c] ?? MINI.kan} alt={c === code ? name : 'HomeHub'} title={c === code ? name : 'HomeHub'} className="banner-mini h-14 w-auto shrink-0 select-none" draggable={false} />
          ))}
        </div>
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
