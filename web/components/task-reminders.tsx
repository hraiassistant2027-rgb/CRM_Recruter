'use client';
import Link from '@/components/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CalendarClock, Check, Clock, Video } from 'lucide-react';
import { answerReminder } from '@/app/(app)/tasks/actions';
import { answerMeetingReminder, loadReminders } from '@/app/(app)/reminders-actions';
import { TASKS_CHANGED } from '@/lib/tasks';
import type { Reminder } from '@/lib/reminders';

// Короткий сигнал (якщо браузер дозволяє звук без натискання)
function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.25].forEach((at) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, ctx.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.2);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + 0.2);
    });
    setTimeout(() => void ctx.close(), 1000);
  } catch {
    /* звук недоступний — не страшно */
  }
}

// Системне сповіщення браузера (видно, навіть коли відкрита інша вкладка чи програма)
function systemNotify(r: Reminder) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(r.title, {
      body: [r.when, r.body].filter(Boolean).join('\n'),
      // Той самий тег, що й у push-сповіщення: на пристрої лишається одне сповіщення, а не два
      tag: `kt-${r.source === 'task' ? 't' : 'm'}:${r.id}`,
      icon: '/pwa/icon-192.png',
      requireInteraction: true,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* деякі браузери не дозволяють сповіщення без service worker */
  }
}

const SNOOZE = [
  { min: 10, label: '10 хв' },
  { min: 30, label: '30 хв' },
  { min: 60, label: '1 год' },
];

// Нагадування про задачі, зустрічі, співбесіди й дзвінки: вікно поверх усіх сторінок CRM
export function TaskReminders() {
  const [pending, setPending] = useState<Reminder[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const shown = useRef(new Set<string>());

  const load = useCallback(async () => {
    const list = await loadReminders().catch(() => null);
    if (list) setPending(list);
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 1500);
    const refetch = setInterval(load, 2 * 60_000);
    const tick = setInterval(() => setNow(Date.now()), 10_000);
    const onFocus = () => document.visibilityState === 'visible' && void load();
    window.addEventListener(TASKS_CHANGED, load);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearTimeout(first);
      clearInterval(refetch);
      clearInterval(tick);
      window.removeEventListener(TASKS_CHANGED, load);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [load]);

  const due = pending.filter((r) => new Date(r.remind_at).getTime() <= now);

  // Звук і системне сповіщення — один раз для кожного нового нагадування
  useEffect(() => {
    const fresh = due.filter((r) => !shown.current.has(`${r.key}:${r.remind_at}`));
    if (!fresh.length) return;
    fresh.forEach((r) => shown.current.add(`${r.key}:${r.remind_at}`));
    beep();
    if (document.visibilityState !== 'visible' || !document.hasFocus()) fresh.forEach(systemNotify);
  }, [due]);

  const answer = async (r: Reminder, action: 'ok' | 'done' | 'snooze', minutes?: number) => {
    setPending((l) => l.filter((x) => x.key !== r.key));
    if (r.source === 'task') await answerReminder(r.id, action, minutes);
    else await answerMeetingReminder(r.id, r.starts_at!, action === 'snooze' ? 'snooze' : 'ok', minutes);
    window.dispatchEvent(new Event(TASKS_CHANGED));
  };

  if (!due.length) return null;
  return (
    <div className="fixed inset-0 z-[1000] flex items-start justify-center overflow-y-auto bg-black/40 p-4 pt-[10vh]" role="alertdialog" aria-modal="true" aria-label="Нагадування">
      <div className="w-full max-w-lg space-y-3">
        {due.map((r) => {
          const Icon = r.source === 'task' ? BellRing : CalendarClock;
          return (
            <div key={r.key} className="rounded-3xl bg-white p-5 shadow-2xl ring-4 ring-accent/40">
              <div className="mb-2 flex items-center gap-2 text-sm font-bold text-accent-strong">
                <Icon className="h-5 w-5 animate-bounce" aria-hidden />
                {r.title}
              </div>
              {r.when && (
                <p className="mb-1 inline-flex items-center gap-1 text-base font-semibold text-ink">
                  <Clock className="h-4 w-4" aria-hidden />
                  {r.when}
                </p>
              )}
              {r.body && <p className="whitespace-pre-wrap break-words text-base text-ink">{r.body}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {r.source === 'task' && (
                  <button
                    type="button"
                    onClick={() => answer(r, 'done')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent-strong"
                  >
                    <Check className="h-4 w-4" aria-hidden /> Виконано
                  </button>
                )}
                {r.meet_link && (
                  <a
                    href={r.meet_link}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => answer(r, 'ok')}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent-strong"
                  >
                    <Video className="h-4 w-4" aria-hidden /> Google Meet
                  </a>
                )}
                <button type="button" onClick={() => answer(r, 'ok')} className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold hover:bg-panel">
                  Зрозуміло
                </button>
                <span className="ml-auto flex items-center gap-1 text-xs text-ink-soft">
                  Нагадати через:
                  {SNOOZE.map((s) => (
                    <button key={s.min} type="button" onClick={() => answer(r, 'snooze', s.min)} className="rounded-lg border border-line px-2 py-1 font-medium text-ink hover:bg-panel">
                      {s.label}
                    </button>
                  ))}
                </span>
              </div>
              <Link href={r.link} onClick={() => answer(r, 'ok')} className="mt-3 inline-block text-xs text-ink-soft underline">
                {r.source === 'task' ? 'Відкрити задачу' : 'Відкрити картку кандидата'}
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Кнопка «Увімкнути сповіщення» — дозвіл браузера показувати нагадування поверх інших програм
export function BrowserNotifyButton() {
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported' | null>(null);
  useEffect(() => {
    setPerm(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  }, []);
  if (perm === null || perm === 'unsupported') return null;
  if (perm === 'granted') return <span className="text-xs text-ok">✓ Сповіщення браузера увімкнені</span>;
  if (perm === 'denied')
    return <span className="max-w-xs text-xs text-ink-soft">Сповіщення браузера заблоковані. Дозвольте їх для сайту (значок замка біля адреси).</span>;
  return (
    <button
      type="button"
      onClick={async () => setPerm(await Notification.requestPermission())}
      className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-on-accent hover:bg-accent-strong"
      title="Нагадування з’являтимуться, навіть коли CRM згорнута або відкрита інша програма"
    >
      <BellRing className="h-4 w-4" aria-hidden /> Увімкнути сповіщення
    </button>
  );
}
