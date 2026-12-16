import type { Metadata } from 'next';
import { requirePermission } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { translateError } from '@/lib/errors';
import { Alert, PageHeader } from '@/components/ui';
import { FEEDBACK_STATUS_ORDER, type FeedbackStatus } from '@/lib/feedback';
import { FeedbackList, type FeedbackRow } from './client';

export const metadata: Metadata = { title: 'Доробки' };

// «Доробки»: помилки і пропозиції, які команда надсилає кнопкою в шапці. Бачить лише суперадмін.
export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ status?: string; open?: string }> }) {
  await requirePermission('feedback.manage');
  const sp = await searchParams;
  const supabase = await createClient();
  const [{ data, error }, { data: people }] = await Promise.all([
    supabase
      .from('feedback_items')
      .select('id, kind, status, comment, page_path, page_title, screenshot_path, admin_note, created_by, created_at, done_at')
      .order('created_at', { ascending: false })
      .limit(500),
    supabase.from('profiles').select('id, full_name, email'),
  ]);
  const names = new Map(((people ?? []) as { id: string; full_name: string | null; email: string }[]).map((p) => [p.id, p.full_name || p.email]));
  type Raw = Omit<FeedbackRow, 'author' | 'has_shot'> & { screenshot_path: string | null };
  const rows: FeedbackRow[] = ((data ?? []) as Raw[]).map(({ screenshot_path, ...r }) => ({
    ...r,
    author: (r.created_by && names.get(r.created_by)) || 'Колега',
    has_shot: !!screenshot_path,
  }));
  const filter = (['all', ...FEEDBACK_STATUS_ORDER] as string[]).includes(sp.status ?? '') ? (sp.status as FeedbackStatus | 'all') : 'open';

  return (
    <div className="page-in space-y-5">
      <PageHeader
        title="Доробки"
        description="Помилки і пропозиції від команди. Кожен може надіслати їх кнопкою в шапці (виділити місце на екрані і написати коментар). Позначайте, що термінове, а що виконано."
      />
      {error && <Alert>{translateError(error)}</Alert>}
      <FeedbackList rows={rows} filter={filter} openId={sp.open ?? null} />
    </div>
  );
}
