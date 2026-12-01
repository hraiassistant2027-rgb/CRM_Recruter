'use client';
import { usePathname } from 'next/navigation';

// Позначка поточного простору в шапці. На дашборді вона стоїть поруч із привітанням — тут лише відступ.
export function WorkspaceChip({ name }: { name: string }) {
  const pathname = usePathname();
  if (pathname === '/') return <span className="mr-auto" />;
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
