import type { Metadata } from 'next';
import { formatBytes, loadStorageUsage } from '@/lib/storage-usage';
import Link from 'next/link';
import { requireSession } from '@/lib/auth';
import { Alert } from '@/components/ui';
import { DeskWork } from '@/components/desk-work';
import { createClient } from '@/lib/supabase/server';
import { can } from '@/lib/permissions';
import { WorkspaceStats } from '@/components/workspace-stats';
import { DashboardOverview } from '@/components/dashboard-overview';
import { HrKpisSection } from '@/components/hr-kpis';
import { SplitView } from '@/components/split-view';
import { DashboardSwitch, type DashboardView } from '@/components/dashboard-switch';
import { RecruiterDesk } from '@/components/recruiter-desk';
import { getWorkspaces } from '@/lib/workspace-server';
import type { WorkspaceCode } from '@/lib/workspace';

export const metadata: Metadata = { title: 'Dashboard' };

// Шапка простору на дашборді — готовий банер (фото проєкту, логотип і назва вже на зображенні)
const HEADERS: Record<string, { src: string; alt: string; w: number; h: number }> = {
  kan: { src: '/banners/kan-header.webp?v=2', alt: 'KAN Talent', w: 1500, h: 343 },
  homehub: { src: '/banners/homehub-header.webp?v=2', alt: 'HomeHub', w: 1500, h: 363 },
};

function WorkspaceHeading({ code }: { code: string }) {
  const h = HEADERS[code] ?? HEADERS.kan;
  return (
    <div className="flex items-end">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={h.src} alt={h.alt} width={h.w} height={h.h} className="block h-auto w-full select-none" draggable={false} />
    </div>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSession();
  const viewParam = (await searchParams).view;
  // Попередження адміністраторам, коли сховище файлів майже заповнене
  const storage = can(session.permissions, 'settings.manage') ? await loadStorageUsage(await createClient()) : null;
  const p = session.permissions;

  const { current, list: workspaces } = await getWorkspaces();
  const curCode: WorkspaceCode = current?.code ?? 'kan';
  // У KAN Talent адміністратор може показати під основним дашборд HomeHub
  const homehub = curCode === 'kan' ? workspaces.find((w) => w.code === 'homehub') : undefined;
  const view: DashboardView = viewParam === 'desk' ? 'desk' : viewParam === 'kan' || !homehub ? 'kan' : 'both';
  const controls = <DashboardSwitch view={view} homehub={Boolean(homehub)} label={current?.name ?? 'KAN Talent'} />;
  if (view === 'desk') return <RecruiterDesk controls={controls} extra={<DeskWork userId={session.userId} permissions={p} />} />;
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
        controls={controls}
        rows={[
          {
            key: 'heading',
            left: <WorkspaceHeading code={curCode} />,
            right: homehub && both ? <WorkspaceHeading code="homehub" /> : null,
          },
          {
            key: 'stats',
            left: <WorkspaceStats ws={curCode} current={curCode} permissions={p} compact={both} />,
            right: homehub && both ? <WorkspaceStats ws="homehub" current={curCode} permissions={p} compact /> : null,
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
