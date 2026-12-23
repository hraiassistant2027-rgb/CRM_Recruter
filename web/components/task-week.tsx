import Link from '@/components/link';
import { Bell } from 'lucide-react';
import type { Task } from '@/lib/tasks';
import { addDays, dateToKyiv, formatTime } from '@/lib/time';

const SLOT_MIN = 30;
const SLOT_PX = 44;
const DAY_START = 9 * 60;
const DAY_END = 18 * 60;
const DAY_HEAD = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const PHONE_DAY = new Intl.DateTimeFormat('uk-UA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const label = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function minutesOf(iso: string): number {
  const [h, m] = dateToKyiv(iso).time.split(':').map(Number);
  return h * 60 + m;
}

function TaskChip({ t, now }: { t: Task; now: number }) {
  const done = !!t.done_at;
  const late = !done && (t.due_at ? new Date(t.due_at).getTime() < now : false);
  return (
    <Link
      href={`/tasks?edit=${t.id}`}
      title={t.body}
      className={`block h-full overflow-hidden rounded-lg border-l-4 px-1.5 py-1 text-[11px] leading-tight shadow-sm hover:ring-2 hover:ring-accent/40 ${
        done ? 'border-ok bg-ok-soft text-ink-soft line-through' : late ? 'border-danger bg-danger-soft text-ink' : 'border-accent-strong bg-accent-soft text-ink'
      }`}
    >
      <span className="font-semibold">
        {t.due_at && `${formatTime(t.due_at)} `}
        {t.remind_at && !done && <Bell className="inline h-3 w-3" aria-label="з нагадуванням" />}
      </span>{' '}
      {t.body}
    </Link>
  );
}

// «Календар задач»: персональні задачі рекрутера на тижневій сітці
export function TaskWeek({ week, today, tasks }: { week: string; today: string; tasks: Task[] }) {
  const now = Date.now();
  const allDays = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const days = allDays.filter((d, i) => i < 5 || tasks.some((t) => t.due_date === d));
  const timed = tasks.filter((t) => t.due_at);
  const allDay = tasks.filter((t) => !t.due_at);
  const starts = timed.map((t) => minutesOf(t.due_at!));
  const gridStart = Math.min(DAY_START, ...starts.map((m) => Math.floor(m / SLOT_MIN) * SLOT_MIN));
  const gridEnd = Math.max(DAY_END, ...starts.map((m) => Math.ceil((m + 30) / SLOT_MIN) * SLOT_MIN));
  const slots = Array.from({ length: Math.max(1, (Math.min(gridEnd, 24 * 60) - gridStart) / SLOT_MIN) }, (_, i) => gridStart + i * SLOT_MIN);
  const height = slots.length * SLOT_PX;
  const cols = { gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` };

  return (
    <>
      {/* Телефон: задачі тижня списком по днях */}
      <div className="space-y-4 md:hidden">
        {allDays
          .filter((d) => d === today || tasks.some((t) => t.due_date === d))
          .map((d) => {
            const list = tasks
              .filter((t) => t.due_date === d)
              .sort((a, b) => (a.due_at ?? '').localeCompare(b.due_at ?? ''));
            return (
              <section key={d}>
                <h2 className={`mb-2 px-1 text-sm font-semibold first-letter:uppercase ${d === today ? 'text-accent-strong' : 'text-ink-soft'}`}>
                  {PHONE_DAY.format(new Date(`${d}T00:00:00Z`))}
                  {d === today && ' · сьогодні'}
                </h2>
                {list.length === 0 ? (
                  <p className="rounded-2xl bg-white px-4 py-3 text-sm text-ink-soft shadow-card">Задач немає</p>
                ) : (
                  <ul className="space-y-2 text-sm">
                    {list.map((t) => (
                      <li key={t.id} className="[&>a]:rounded-xl [&>a]:px-3 [&>a]:py-2.5 [&>a]:text-sm">
                        <TaskChip t={t} now={now} />
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
      </div>
      <div className="overflow-x-auto rounded-3xl bg-white shadow-card max-md:hidden">
        <div className={days.length > 5 ? 'min-w-[1050px]' : 'min-w-[800px]'}>
          <div className="grid border-b border-line bg-surface text-xs" style={cols}>
            <div />
            {days.map((d) => (
              <div key={d} className={`border-l border-line px-2 py-2 text-center ${d === today ? 'bg-accent-soft font-semibold' : 'font-medium'}`}>
                {DAY_HEAD.format(new Date(`${d}T00:00:00Z`))}
              </div>
            ))}
          </div>
          {allDay.length > 0 && (
            <div className="grid border-b border-line text-xs" style={cols}>
              <div className="px-1 py-2 text-right text-[10px] text-ink-soft">без часу</div>
              {days.map((d) => (
                <div key={d} className="space-y-1 border-l border-line p-1">
                  {allDay
                    .filter((t) => t.due_date === d)
                    .map((t) => (
                      <TaskChip key={t.id} t={t} now={now} />
                    ))}
                </div>
              ))}
            </div>
          )}
          <div className="grid" style={{ ...cols, height }}>
            <div className="relative">
              {slots.map((m, i) => (
                <div key={m} className={`absolute right-2 text-[11px] ${m % 60 === 0 ? 'font-medium text-ink' : 'text-ink-soft'}`} style={{ top: i * SLOT_PX + 2 }}>
                  {label(m)}
                </div>
              ))}
            </div>
            {days.map((d) => {
              const list = timed.filter((t) => t.due_date === d).sort((a, b) => a.due_at!.localeCompare(b.due_at!));
              // Задачі, що перетинаються в часі, стоять поруч
              const lanesEnd: number[] = [];
              const placed = list.map((t) => {
                const start = minutesOf(t.due_at!);
                const end = start + Math.max(30, t.duration_min);
                let lane = lanesEnd.findIndex((e) => e <= start);
                if (lane === -1) {
                  lane = lanesEnd.length;
                  lanesEnd.push(end);
                } else lanesEnd[lane] = end;
                return { t, start, end, lane };
              });
              const lanes = Math.max(1, lanesEnd.length);
              return (
                <div key={d} className={`relative border-l border-line ${d === today ? 'bg-accent-soft/20' : ''}`}>
                  {slots.map((m, i) => (
                    <div key={m} className={`absolute inset-x-0 border-t ${m % 60 === 0 ? 'border-line' : 'border-dashed border-line/60'}`} style={{ top: i * SLOT_PX }} />
                  ))}
                  {placed.map(({ t, start, end, lane }) => (
                    <div
                      key={t.id}
                      className="absolute z-10"
                      style={{
                        top: ((start - gridStart) / SLOT_MIN) * SLOT_PX + 1,
                        height: Math.max(((end - start) / SLOT_MIN) * SLOT_PX - 2, 40),
                        left: `calc(${(lane / lanes) * 100}% + 2px)`,
                        width: `calc(${100 / lanes}% - 4px)`,
                      }}
                    >
                      <TaskChip t={t} now={now} />
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
      {tasks.length === 0 && <p className="mt-3 text-sm text-ink-soft">На цьому тижні задач із датою немає.</p>}
    </>
  );
}
