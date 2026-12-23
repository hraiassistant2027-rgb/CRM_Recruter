'use client';
import Link from '@/components/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Check, ChevronsLeft, ChevronsRight, ChevronsUpDown, Menu, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { MenuIcon } from '@/components/icons';
import type { MenuLink } from '@/lib/permissions';
import type { NavEntry } from '@/lib/menu-groups';
import { switchHref, type WorkspaceCode } from '@/lib/workspace';

type Ws = { code: WorkspaceCode; name: string; icon: string };

// Логотип простору. Якщо доступно кілька просторів (Супер адміністратор, Адміністратор) —
// клік відкриває перемикач KAN Talent / Home Talent.
function WorkspaceLogo({ workspace, workspaces, mini = false }: { workspace: Ws; workspaces: Ws[]; mini?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Розділ, у якому залишитися після перемикання простору (для сторінок груп меню — сама група)
  const parts = pathname.split('/');
  const section = parts[1] === 'sections' && parts[2] ? `/sections/${parts[2]}` : `/${parts[1] ?? ''}`;
  const logo = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={workspace.icon} alt="" aria-hidden="true" className="h-9 w-9 rounded-lg bg-white object-contain" />
      {!mini && <span className="text-[17px] font-bold tracking-tight">{workspace.name}</span>}
    </>
  );
  if (workspaces.length < 2) {
    return (
      <Link href="/" className={`flex items-center gap-2 ${mini ? 'justify-center' : 'px-2'}`} title={workspace.name}>
        {logo}
      </Link>
    );
  }
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title={`${workspace.name} — перемкнути простір`}
        className={`flex w-full items-center gap-2 rounded-xl py-1.5 text-left hover:bg-panel ${mini ? 'justify-center px-0' : 'px-2'}`}
      >
        {logo}
        {!mini && <ChevronsUpDown className="ml-auto h-4 w-4 text-ink-soft" aria-hidden />}
      </button>
      {open && (
        <div role="menu" className={`absolute z-50 rounded-3xl bg-white p-1 shadow-lg ${mini ? 'left-full top-0 ml-3 w-56' : 'left-0 right-0 mt-1'}`}>
          {workspaces.map((w) => (
            <a
              key={w.code}
              role="menuitem"
              href={w.code === workspace.code ? '/' : switchHref(w.code, section)}
              className="flex items-center gap-2 rounded-xl px-2 py-2 text-sm hover:bg-panel"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={w.icon} alt="" aria-hidden="true" className="h-7 w-7 rounded-md bg-white object-contain" />
              <span className={`ws-name ws-name-${w.code} flex-1 font-medium`}>{w.name}</span>
              {w.code === workspace.code && <Check className="h-4 w-4 text-accent-strong" aria-label="поточний" />}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

function Nav({ items, onNavigate, mini = false }: { items: NavEntry[]; onNavigate?: () => void; mini?: boolean }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Головне меню" className="space-y-1">
      {items.map((item) => {
        // Група підсвічується і на своїй сторінці, і в будь-якому своєму підрозділі
        const active = isActive(pathname, item.href) || item.match.some((h) => isActive(pathname, h));
        return (
          <Link
            key={item.id}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? 'page' : undefined}
            aria-label={mini ? item.name : undefined}
            className={[
              'group relative flex items-center gap-3 rounded-xl py-2.5 text-sm transition-colors',
              mini ? 'justify-center px-0' : 'px-3',
              active ? 'nav-active bg-soft font-semibold text-ink shadow-[inset_0_0_0_1px_rgb(255_255_255/0.6)]' : 'text-ink-soft hover:bg-panel hover:text-ink',
            ].join(' ')}
          >
            <MenuIcon name={item.icon} className={`${mini ? 'h-5 w-5' : 'h-4 w-4'} ${active ? 'text-accent-strong' : ''}`} />
            {mini ? (
              // Підказка з назвою розділу при наведенні
              <span className="pointer-events-none absolute left-full top-1/2 z-50 ml-3 hidden -translate-y-1/2 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-xs font-medium text-white shadow-lg group-hover:block group-focus-visible:block">
                {item.name}
              </span>
            ) : (
              item.name
            )}
          </Link>
        );
      })}
    </nav>
  );
}

export const NAV_COOKIE = 'kt_nav';

// Нижня панель на телефоні: розділи, якими рекрутер користується в дорозі (лише доступні йому)
const TABS: { href: string; label: string }[] = [
  { href: '/', label: 'Головна' },
  { href: '/tasks', label: 'Задачі' },
  { href: '/calendar', label: 'Календар' },
  { href: '/candidates', label: 'Кандидати' },
  { href: '/pipeline', label: 'Воронка' },
];

function BottomTabs({ items, onMore, moreOpen }: { items: MenuLink[]; onMore: () => void; moreOpen: boolean }) {
  const pathname = usePathname();
  const tabs = TABS.flatMap((t) => {
    const item = items.find((i) => i.href === t.href);
    return item ? [{ ...t, icon: item.icon, id: item.id }] : [];
  }).slice(0, 4);
  const inTabs = tabs.some((t) => isActive(pathname, t.href));
  const cell = 'flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[11px] font-medium leading-tight';
  return (
    <nav aria-label="Основні розділи" className="bottom-tabs fixed inset-x-0 bottom-0 z-50 border-t border-line px-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-6px_20px_-12px_rgb(20_20_40/0.25)] backdrop-blur md:hidden">
      <div className="flex items-stretch gap-1">
        {tabs.map((t) => {
          const active = !moreOpen && isActive(pathname, t.href);
          return (
            <Link key={t.id} href={t.href} aria-current={active ? 'page' : undefined} className={`${cell} ${active ? 'nav-active bg-soft text-ink' : 'text-ink-soft'}`}>
              <MenuIcon name={t.icon} className={`h-5 w-5 ${active ? 'text-accent-strong' : ''}`} />
              <span className="truncate">{t.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={onMore} aria-expanded={moreOpen} aria-label="Усі розділи меню" className={`${cell} ${moreOpen || !inTabs ? 'nav-active bg-soft text-ink' : 'text-ink-soft'}`}>
          <Menu className={`h-5 w-5 ${moreOpen || !inTabs ? 'text-accent-strong' : ''}`} aria-hidden />
          <span>Ще</span>
        </button>
      </div>
    </nav>
  );
}

export function Sidebar({
  items,
  nav,
  workspace,
  workspaces,
  collapsed: initial = false,
  drawerFooter,
}: {
  items: MenuLink[];
  nav: NavEntry[];
  workspace: Ws;
  workspaces: Ws[];
  collapsed?: boolean;
  drawerFooter?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  // Згорнуте меню — вузька смуга лише з іконками (запам'ятовується в браузері)
  const [mini, setMini] = useState(initial);
  const toggle = () => {
    const next = !mini;
    setMini(next);
    document.cookie = `${NAV_COOKIE}=${next ? 'mini' : 'full'}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <>
      {/* Ноутбук: постійне бокове меню */}
      <aside className={`sidebar-shell sticky top-0 z-40 hidden h-screen shrink-0 flex-col p-3 transition-[width] duration-200 lg:flex ${mini ? 'w-[5.25rem]' : 'w-64'}`}>
        <div className={`sidebar-card flex h-full flex-col rounded-3xl bg-white shadow-card ${mini ? 'px-2 py-3' : 'p-3'}`}>
          <div className="mb-5 border-b border-line pb-4">
            <WorkspaceLogo workspace={workspace} workspaces={workspaces} mini={mini} />
          </div>
          <div className={`min-h-0 flex-1 ${mini ? '' : 'overflow-y-auto'}`}>
            <Nav items={nav} mini={mini} />
          </div>
          <button
            type="button"
            onClick={toggle}
            className={`mt-3 flex items-center gap-2 rounded-xl py-2 text-xs font-medium text-ink-soft hover:bg-panel hover:text-ink ${mini ? 'justify-center' : 'px-3'}`}
            title={mini ? 'Розгорнути меню' : 'Згорнути меню'}
            aria-label={mini ? 'Розгорнути меню' : 'Згорнути меню'}
          >
            {mini ? <ChevronsRight className="h-5 w-5" /> : <ChevronsLeft className="h-4 w-4" />}
            {!mini && 'Згорнути меню'}
          </button>
        </div>
      </aside>

      {/* Планшет: меню відкривається кнопкою; телефон — кнопкою «Ще» в нижній панелі */}
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed left-3 top-3 z-30 hidden rounded-lg border border-line bg-white p-2 md:block"
          aria-label="Відкрити меню"
        >
          <Menu className="h-5 w-5" />
        </button>
        <BottomTabs items={items} onMore={() => setOpen((v) => !v)} moreOpen={open} />
        {open && (
          <div className="fixed inset-0 z-40 flex">
            <div className="sidebar-card h-full w-72 max-w-[85vw] overflow-y-auto bg-white p-4 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] shadow-xl md:pb-4">
              <div className="mb-6 flex items-center justify-between px-2">
                <div className="min-w-0 flex-1">
                  <WorkspaceLogo workspace={workspace} workspaces={workspaces} />
                </div>
                <button type="button" onClick={() => setOpen(false)} aria-label="Закрити меню" className="rounded-lg p-1 hover:bg-surface">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <Nav items={nav} onNavigate={() => setOpen(false)} />
              <div className="md:hidden">{drawerFooter}</div>
            </div>
            <button type="button" aria-label="Закрити меню" className="flex-1 bg-black/30" onClick={() => setOpen(false)} />
          </div>
        )}
      </div>
    </>
  );
}
