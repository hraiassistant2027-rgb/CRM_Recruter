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
import { UI_COOKIE, uiThemeOf } from '@/lib/ui-theme';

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
      <Sidebar items={menu} workspace={ws} workspaces={list} collapsed={navMini} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-16 flex-wrap items-center justify-end gap-2 px-4 pt-3 lg:px-8">
          <BackButton />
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
          <ThemePicker initial={ui} />
          <Link href="/profile" className="inline-flex items-center gap-2 rounded-xl bg-white py-1.5 pl-1.5 pr-3.5 text-sm font-medium text-ink shadow-card hover:bg-panel">
            <Avatar id={session.userId} name={session.profile.full_name} version={session.profile.avatar_path ? session.profile.avatar_updated_at : null} size={28} />
            {session.profile.full_name}
          </Link>
          <SignOutButton />
        </header>
        <main className="flex-1 px-4 pb-10 pt-4 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
