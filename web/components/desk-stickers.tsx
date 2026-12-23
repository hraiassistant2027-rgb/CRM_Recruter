'use client';
import Link from '@/components/link';
import { useState, useTransition } from 'react';
import { Check, Plus, StickyNote } from 'lucide-react';
import { setTaskDone } from '@/app/(app)/tasks/actions';
import { TASKS_CHANGED, type Task } from '@/lib/tasks';

const TIME = new Intl.DateTimeFormat('uk-UA', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Kyiv' });
// Пастельні кольори стікерів (однакові в усіх темах, текст завжди темний)
const COLORS = ['#FEF3C7', '#FCE7F3', '#DCFCE7', '#E0F2FE', '#EDE9FE'];
const TILT = ['-rotate-1', 'rotate-1', '-rotate-[0.5deg]', 'rotate-[0.5deg]'];

function Sticker({ task, i, overdue }: { task: Task; i: number; overdue: boolean }) {
  const [pending, start] = useTransition();
  const [gone, setGone] = useState(false);
  if (gone) return null;
  return (
    <li
      className={`desk-sticker relative flex w-40 shrink-0 md:w-52 flex-col rounded-md p-3 pr-9 text-[#2B2400] shadow-[0_6px_14px_-6px_rgb(0_0_0/0.35)] ${TILT[i % TILT.length]} ${pending ? 'opacity-50' : ''}`}
      style={{ background: COLORS[i % COLORS.length] }}
    >
      <span aria-hidden className="absolute -top-2 left-1/2 h-4 w-10 -translate-x-1/2 rounded-sm bg-white/60 shadow-sm" />
      <span className={`text-[11px] font-bold uppercase tracking-wide ${overdue ? 'text-[#B42318]' : 'text-[#6B5B00]'}`}>
        {overdue ? 'Прострочено' : task.due_at ? TIME.format(new Date(task.due_at)) : 'Сьогодні'}
      </span>
      <Link href={`/tasks?edit=${task.id}`} className="mt-1 line-clamp-3 whitespace-pre-wrap md:line-clamp-4 break-words text-sm font-medium leading-snug hover:underline" title={task.body}>
        {task.body}
      </Link>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await setTaskDone(task.id, true);
            setGone(true);
            window.dispatchEvent(new Event(TASKS_CHANGED));
          })
        }
        className="absolute right-2 top-2 grid h-6 w-6 place-items-center rounded-full border border-[#2B2400]/30 bg-white/70 hover:bg-white"
        title="Виконано"
        aria-label="Позначити виконаною"
      >
        <Check className="h-3.5 w-3.5" aria-hidden />
      </button>
    </li>
  );
}

// Стікери «на сьогодні» вгорі «Мого столу»: задачі на сьогодні і прострочені, висять поверх під час прокрутки
export function DeskStickers({ tasks, today }: { tasks: Task[]; today: string }) {
  const now = Date.now();
  const isOverdue = (t: Task) => (t.due_at ? new Date(t.due_at).getTime() < now : !!t.due_date && t.due_date < today);
  return (
    <div className={`desk-stickers top-0 z-20 -mx-1 rounded-b-2xl bg-surface/85 px-1 pb-3 pt-3 backdrop-blur max-md:bg-surface md:sticky`}>
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-ink-soft">
        <StickyNote className="h-4 w-4 text-accent-strong" aria-hidden />
        Задачі на сьогодні
        <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold text-accent-strong">{tasks.length}</span>
        <Link href="/tasks" className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs hover:bg-panel hover:text-ink">
          <Plus className="h-3.5 w-3.5" aria-hidden /> Нова задача
        </Link>
      </div>
      {tasks.length === 0 ? (
        <p className="text-sm text-ink-soft">На сьогодні задач немає.</p>
      ) : (
        <ul className="flex snap-x gap-3 overflow-x-auto px-1 pb-1 pt-2 md:gap-4">
          {tasks.map((t, i) => (
            <Sticker key={t.id} task={t} i={i} overdue={isOverdue(t)} />
          ))}
        </ul>
      )}
    </div>
  );
}
