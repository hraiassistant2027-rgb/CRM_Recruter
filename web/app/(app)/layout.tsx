import Link from 'next/link';
import { cookies } from 'next/headers';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { can, visibleMenu, type MenuItemRow } from '@/lib/permissions';
import { Sidebar } from '@/components/sidebar';
import { SignOutButton } from '@/components/sign-out-button';
import { redirect } from 'next/navigation';
import { getWorkspaces } from '@/lib/workspace-server';
import { switchHref } from '@/lib/workspace';
import { JobBoardAutoSync } from '@/components/job-board-autosync';
import { BackButton } from '@/components/back-button';
import { Avatar } from '@/components/avatar';
import { WorkspaceChip } from '@/components/workspace-chip';
import { firstNameOf } from '@/lib/email';
import { CommandPalette, QuickSearchButton } from '@/components/command-palette';
import { NotificationBell } from '@/components/notification-bell';
import { ThemePicker } from '@/components/theme-picker';
import { HeaderDashboardSwitch } from '@/components/dashboard-switch';
import { isDeskFirst } from '@/lib/dashboard-view';
import { Suspense } from 'react';
import { TaskReminders } from '@/components/task-reminders';
import { PushSync } from '@/components/push-setup';
import { pushConfigured, vapidKeys } from '@/lib/push';
import { UI_COOKIE, uiThemeOf } from '@/lib/ui-theme';
import { VoiceAssistant } from '@/components/voice-assistant';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  const supabase = await createClient();
  const { data: menuRows } = await supabase
    .from('menu_items')
    .select('id, parent_id, name, icon, sort_order, target_type, target_ref, required_permission, admin_only, is_visible')
    .order('sort_order');

  const menu = visibleMenu((menuRows ?? []) as MenuItemRow[], session.permissions);
  const { current, list } = await getWorkspaces();
  // Простір із cookie недоступний цьому користувачу — переходимо в його простір
  if (!current && list.length) redirect(switchHref(list[0].code, '/'));
  const jar = await cookies();
  const navMini = jar.get('kt_nav')?.value === 'mini';
  const ui = uiThemeOf(jar.get(UI_COOKIE)?.value);
  const ws = current ?? { code: 'kan' as const, name: 'KAN Talent', icon: '/logo-icon.png', theme: 'kan', id: '' };

  return (
    <div data-theme={ws.theme} className="app-shell flex min-h-screen bg-surface">
      {can(session.permissions, 'candidates.create') && <JobBoardAutoSync />}
      <CommandPalette />
      <TaskReminders />
      <PushSync vapidKey={pushConfigured() ? vapidKeys().publicKey : null} />
      <VoiceAssistant menu={menu.map((m) => ({ label: m.name, href: m.href }))} />
      <Sidebar
        items={menu}
        workspace={ws}
        workspaces={list}
        collapsed={navMini}
        // Телефон: тема, профіль і вихід — у меню «Ще», щоб шапка вміщалась в один рядок
        drawerFooter={
          <div className="mt-6 space-y-2 border-t border-line pt-4">
            <div className="flex items-center gap-2">
              <Link href="/profile" className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-2 text-sm font-medium text-ink hover:bg-panel">
                <Avatar id={session.userId} name={session.profile.full_name} version={session.profile.avatar_path ? session.profile.avatar_updated_at : null} size={28} />
                <span className="truncate">{session.profile.full_name}</span>
              </Link>
              <ThemePicker initial={ui} menuClassName="fixed inset-x-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[60] max-h-[65vh] overflow-y-auto" />
            </div>
            <SignOutButton variant="secondary" />
          </div>
        }
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="app-header flex min-h-14 flex-wrap items-center justify-end gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] md:min-h-16 md:px-4 md:pl-16 lg:px-8">
          <BackButton />
          {/* Телефон: логотип простору замість бокового меню */}
          <Link href="/" className="mr-auto flex min-w-0 items-center gap-2 md:hidden" aria-label={ws.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ws.icon} alt="" aria-hidden="true" className="h-8 w-8 shrink-0 rounded-lg bg-white object-contain" />
            <span className="truncate text-[15px] font-bold tracking-tight">{ws.name}</span>
          </Link>
          <Suspense fallback={null}>
            <WorkspaceChip
              name={ws.name}
              code={ws.code}
              homehub={ws.code === 'kan' && list.some((w) => w.code === 'homehub')}
              deskFirst={isDeskFirst(session.permissions)}
              greeting={`Вітаємо, ${firstNameOf(session.profile.full_name)}!`}
            />
          </Suspense>
          <Suspense fallback={null}>
            <HeaderDashboardSwitch
              homehub={ws.code === 'kan' && list.some((w) => w.code === 'homehub')}
              label={ws.name}
              deskFirst={isDeskFirst(session.permissions)}
            />
          </Suspense>
          <QuickSearchButton />
          <NotificationBell />
          <div className="hidden md:block">
            <ThemePicker initial={ui} />
          </div>
          <Link href="/profile" aria-label="Профіль" className="inline-flex items-center gap-2 rounded-xl bg-white p-1 text-sm font-medium text-ink shadow-card hover:bg-panel md:py-1.5 md:pl-1.5 md:pr-3.5">
            <Avatar id={session.userId} name={session.profile.full_name} version={session.profile.avatar_path ? session.profile.avatar_updated_at : null} size={28} />
            <span className="hidden md:inline">{session.profile.full_name}</span>
          </Link>
          <div className="hidden md:block">
            <SignOutButton />
          </div>
        </header>
        {/* Телефон: знизу місце під нижню панель розділів */}
        <main className="min-w-0 flex-1 px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-3 md:px-4 md:pb-10 md:pt-4 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
