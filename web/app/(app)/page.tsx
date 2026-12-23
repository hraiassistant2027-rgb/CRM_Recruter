import type { Metadata } from 'next';
import { formatBytes, loadStorageUsage } from '@/lib/storage-usage';
import Link from '@/components/link';
import { requireSession } from '@/lib/auth';
import { Alert } from '@/components/ui';
import { DeskWork } from '@/components/desk-work';
import { createClient } from '@/lib/supabase/server';
import { can } from '@/lib/permissions';
import { WorkspaceStats } from '@/components/workspace-stats';
import { DashboardOverview } from '@/components/dashboard-overview';
import { HrKpisSection } from '@/components/hr-kpis';
import { SplitView } from '@/components/split-view';
import { isDeskFirst, resolveView, type DashboardView } from '@/lib/dashboard-view';
import { RecruiterDesk } from '@/components/recruiter-desk';
import { getWorkspaces } from '@/lib/workspace-server';
import type { WorkspaceCode } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Дашборд' };

// Шапка простору — верхня частина модуля «Рекрутинг сьогодні» (фото проєкту, логотип і назва вже на зображенні)
const HEADERS: Record<string, { src: string; alt: string; w: number; h: number; attached?: boolean }> = {
  // Вузькі шапки-плашки з будинками, що виступають над рамкою; лежать «кришкою» на модулі
  kan: { src: '/banners/kan-lid.webp?v=6', alt: 'KAN Talent', w: 1249, h: 215, attached: true },
  homehub: { src: '/banners/homehub-lid.webp?v=8', alt: 'Home Talent', w: 1249, h: 215, attached: true },
};

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSession();
  const viewParam = (await searchParams).view;
  // Попередження адміністраторам, коли сховище файлів майже заповнене
  const storage = can(session.permissions, 'settings.manage') ? await loadStorageUsage(await createClient()) : null;
  const p = session.permissions;

  const { current, list: workspaces } = await getWorkspaces();
  const curCode: WorkspaceCode = current?.code ?? 'kan';
  // У KAN Talent адміністратор може показати під основним дашборд Home Talent
  const homehub = curCode === 'kan' ? workspaces.find((w) => w.code === 'homehub') : undefined;
  // Рекрутер після входу бачить «Мій стіл»; адміністратор — дашборд простору (або KAN + Home Talent)
  const view: DashboardView = resolveView(viewParam, !!homehub, isDeskFirst(p));
  if (view === 'desk') return <RecruiterDesk extra={<DeskWork userId={session.userId} permissions={p} />} />;
  const both = view === 'both';
  // Аналітичні графіки дашборда (за весь період; воронка, відмови і джерела — по всіх вакансіях або одній)
  const canCharts = can(p, 'analytics.read') || can(p, 'applications.read');

  return (
    <>
      {storage && storage.ratio >= 0.8 && (
        <div className="mb-4">
          <Alert>
            Сховище резюме заповнене на {Math.round(storage.ratio * 100)}% ({formatBytes(storage.bytes)} з {formatBytes(storage.limit)}).{' '}
            <Link href="/settings" className="underline">Деталі в налаштуваннях</Link> — коли місце закінчиться, нові резюме не завантажуватимуться.
          </Alert>
        </div>
      )}
      <SplitView
        both={both}
        rows={[
          {
            key: 'stats',
            left: <WorkspaceStats ws={curCode} current={curCode} permissions={p} compact={both} banner={both ? (HEADERS[curCode] ?? HEADERS.kan) : undefined} />,
            right: homehub && both ? <WorkspaceStats ws="homehub" current={curCode} permissions={p} compact banner={HEADERS.homehub} /> : null,
          },
          ...(canCharts
            ? [
                {
                  key: 'kpis',
                  left: <HrKpisSection ws={curCode} compact={both} />,
                  right: homehub && both ? <HrKpisSection ws="homehub" compact /> : null,
                },
                {
                  key: 'overview',
                  left: <DashboardOverview ws={curCode} current={curCode} compact={both} />,
                  right: homehub && both ? <DashboardOverview ws="homehub" current={curCode} compact /> : null,
                },
              ]
            : []),
        ]}
      />
    </>
  );
}
