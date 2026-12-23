import type { Metadata } from 'next';
import Link from '@/components/link';
import { requireSession } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { Card, PageHeader } from '@/components/ui';
import { TaskForm } from '@/components/task-form';
import { TaskItem } from '@/components/task-item';
import { BrowserNotifyButton } from '@/components/task-reminders';
import { TASK_COLUMNS, type Task } from '@/lib/tasks';
import { addDays, todayKyiv } from '@/lib/time';

export const metadata: Metadata = { title: 'Мої задачі' };

function Group({ title, tasks, tone, editId, overdue = false }: { title: string; tasks: Task[]; tone?: 'danger'; editId?: string; overdue?: boolean }) {
  if (!tasks.length) return null;
  return (
    <Card className="mb-4">
      <h2 className={`mb-1 text-sm font-bold uppercase tracking-wide ${tone === 'danger' ? 'text-danger' : 'text-ink-soft'}`}>
        {title} · {tasks.length}
      </h2>
      <ul className="divide-y divide-line">
        {tasks.map((t) => (
          <TaskItem key={t.id} task={t} overdue={overdue} startEditing={t.id === editId} />
        ))}
      </ul>
    </Card>
  );
}

const byWhen = (a: Task, b: Task) =>
  (a.due_date ?? '').localeCompare(b.due_date ?? '') || (a.due_at ?? '').localeCompare(b.due_at ?? '') || a.created_at.localeCompare(b.created_at);

export default async function TasksPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireSession();
  const sp = await searchParams;
  const editId = typeof sp.edit === 'string' ? sp.edit : undefined;
  const supabase = await createClient();
  const [{ data: open }, { data: closed }] = await Promise.all([
    supabase.from('recruiter_tasks').select(TASK_COLUMNS).is('done_at', null).limit(500),
    supabase.from('recruiter_tasks').select(TASK_COLUMNS).not('done_at', 'is', null).order('done_at', { ascending: false }).limit(30),
  ]);
  const tasks = ((open ?? []) as Task[]).sort(byWhen);
  const done = (closed ?? []) as Task[];
  const today = todayKyiv();
  const tomorrow = addDays(today, 1);
  const now = Date.now();
  const isOverdue = (t: Task) => (t.due_at ? new Date(t.due_at).getTime() < now : !!t.due_date && t.due_date < today);

  const overdue = tasks.filter(isOverdue);
  const todays = tasks.filter((t) => t.due_date === today && !isOverdue(t));
  const tomorrows = tasks.filter((t) => t.due_date === tomorrow);
  const later = tasks.filter((t) => t.due_date && t.due_date > tomorrow);
  const noDate = tasks.filter((t) => !t.due_date).sort((a, b) => b.created_at.localeCompare(a.created_at));

  return (
    <>
      <PageHeader
        title="Мої задачі"
        description="Особистий планінг: бачите лише ви. Задачі з датою з’являються в «Календарі задач»."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <BrowserNotifyButton />
            <Link href="/calendar?view=tasks" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-medium hover:bg-panel">
              Календар задач
            </Link>
          </div>
        }
      />
      <Card className="mb-6">
        <h2 className="mb-3 font-bold">Нова задача</h2>
        <TaskForm />
      </Card>

      <Group title="Прострочені" tasks={overdue} tone="danger" editId={editId} overdue />
      <Group title="Сьогодні" tasks={todays} editId={editId} />
      <Group title="Завтра" tasks={tomorrows} editId={editId} />
      <Group title="Пізніше" tasks={later} editId={editId} />
      <Group title="Без дати" tasks={noDate} editId={editId} />
      {!tasks.length && <p className="mb-6 text-sm text-ink-soft">Відкритих задач немає. Додайте першу вище.</p>}

      {done.length > 0 && (
        <details className="rounded-3xl bg-white p-6 shadow-card">
          <summary className="cursor-pointer text-sm font-bold uppercase tracking-wide text-ink-soft">Виконані (останні {done.length})</summary>
          <ul className="mt-2 divide-y divide-line">
            {done.map((t) => (
              <TaskItem key={t.id} task={t} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
