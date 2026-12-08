'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Bell, CalendarDays, Pencil, Trash2 } from 'lucide-react';
import { deleteTask, setTaskDone } from '@/app/(app)/tasks/actions';
import { TASKS_CHANGED, type Task } from '@/lib/tasks';
import { TaskForm } from '@/components/task-form';

const DAY = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'long', timeZone: 'UTC' });
const REMIND = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Kyiv' });
const TIME = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Kyiv' });

export function taskWhen(t: Pick<Task, 'due_date' | 'due_at'>): string | null {
  if (!t.due_date) return null;
  const day = DAY.format(new Date(`${t.due_date}T00:00:00Z`));
  return t.due_at ? `${day}, ${TIME.format(new Date(t.due_at))}` : day;
}

// Один рядок списку задач: позначити виконаною, змінити, видалити
export function TaskItem({ task, overdue = false, startEditing = false }: { task: Task; overdue?: boolean; startEditing?: boolean }) {
  const [editing, setEditing] = useState(startEditing);
  const [pending, start] = useTransition();
  const ref = useRef<HTMLLIElement>(null);
  const done = !!task.done_at;
  const when = taskWhen(task);
  const changed = () => window.dispatchEvent(new Event(TASKS_CHANGED));

  useEffect(() => {
    if (startEditing) ref.current?.scrollIntoView({ block: 'center' });
  }, [startEditing]);

  if (editing) {
    return (
      <li ref={ref} id={`task-${task.id}`} className="py-3">
        <TaskForm task={task} onDone={() => setEditing(false)} />
      </li>
    );
  }
  return (
    <li ref={ref} id={`task-${task.id}`} className={`group flex items-start gap-3 py-3 ${pending ? 'opacity-50' : ''}`}>
      <input
        type="checkbox"
        checked={done}
        disabled={pending}
        onChange={(e) => start(async () => {
          await setTaskDone(task.id, e.target.checked);
          changed();
        })}
        className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-[var(--color-accent-strong,#1A1A7A)]"
        aria-label={done ? 'Повернути в роботу' : 'Позначити виконаною'}
        title={done ? 'Повернути в роботу' : 'Позначити виконаною'}
      />
      <div className="min-w-0 flex-1">
        <p className={`whitespace-pre-wrap break-words text-sm ${done ? 'text-ink-soft line-through' : 'text-ink'}`}>{task.body}</p>
        {(when || task.remind_at) && (
          <p className="mt-1 flex flex-wrap items-center gap-3 text-xs">
            {when && (
              <span className={`inline-flex items-center gap-1 ${overdue && !done ? 'font-semibold text-danger' : 'text-ink-soft'}`}>
                <CalendarDays className="h-3.5 w-3.5" aria-hidden />
                {when}
              </span>
            )}
            {task.remind_at && !done && (
              <span className="inline-flex items-center gap-1 text-ink-soft" title="Нагадування">
                <Bell className="h-3.5 w-3.5" aria-hidden />
                {task.reminded_at ? 'нагадано' : `нагадаю ${REMIND.format(new Date(task.remind_at))}`}
              </span>
            )}
          </p>
        )}
      </div>
      <div className="flex shrink-0 gap-1 opacity-60 group-hover:opacity-100">
        {!done && (
          <button type="button" onClick={() => setEditing(true)} className="rounded-lg p-1.5 hover:bg-panel" title="Змінити" aria-label="Змінити задачу">
            <Pencil className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (!window.confirm('Видалити задачу?')) return;
            start(async () => {
              await deleteTask(task.id);
              changed();
            });
          }}
          className="rounded-lg p-1.5 text-danger hover:bg-danger-soft"
          title="Видалити"
          aria-label="Видалити задачу"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>
    </li>
  );
}
