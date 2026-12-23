'use client';
import Link from '@/components/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, Clock, UserRoundPlus, ClipboardList, MessageSquareWarning } from 'lucide-react';
import { clearNotifications, loadNotifications, markNotificationsRead, type Notice } from '@/app/(app)/notifications-actions';
import { dueInBrowser } from '@/lib/run-once-per';

const WHEN = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Kyiv' });
const KIND_ICON: Record<string, typeof Bell> = { stuck: Clock, transfer: UserRoundPlus, adaptation: ClipboardList, feedback: MessageSquareWarning };

// Дзвіночок: нагадування про «завислих» кандидатів, передані колегами кандидати, анкети адаптації
export function NotificationBell({ scope }: { scope: string }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notice[]>([]);
  const [unread, setUnread] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async (generate = false) => {
    const r = await loadNotifications(generate).catch(() => null);
    if (r) {
      setItems(r.items);
      setUnread(r.unread);
    }
  }, []);

  useEffect(() => {
    // Нагадування і фонові задачі — не частіше ніж раз на 3 хв, а не після кожної відкритої сторінки
    const load = () => refresh(dueInBrowser(`bell:${scope}`, 3 * 60_000));
    const visible = () => document.visibilityState === 'visible';
    const first = setTimeout(load, 3000);
    const check = setInterval(() => visible() && refresh(false), 60_000); // нові сповіщення — щохвилини, поки вкладка відкрита на екрані
    const gen = setInterval(load, 15 * 60_000); // нагадування — раз на 15 хв
    const onVisible = () => visible() && void refresh(false);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(check);
      clearInterval(gen);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, scope]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const readAll = async () => {
    await markNotificationsRead('all');
    setItems((l) => l.map((n) => ({ ...n, read_at: n.read_at ?? new Date().toISOString() })));
    setUnread(0);
  };

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="relative rounded-xl bg-white p-2 text-ink shadow-card hover:bg-panel"
        aria-label={`Сповіщення${unread ? `: непрочитаних ${unread}` : ''}`}
        title="Сповіщення"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 min-w-5 rounded-full bg-danger px-1 text-center text-[11px] font-bold leading-5 text-[#fff]">{unread > 99 ? '99+' : unread}</span>
        )}
      </button>
      {open && (
        <div className="z-50 mt-2 overflow-hidden max-md:fixed max-md:inset-x-3 max-md:top-16 md:absolute md:right-0 md:w-[24rem] md:max-w-[90vw] rounded-2xl bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <span className="font-bold">Сповіщення</span>
            <span className="flex gap-3 text-xs">
              {unread > 0 && (
                <button type="button" onClick={readAll} className="text-accent-strong underline">
                  прочитати всі
                </button>
              )}
              {items.some((n) => n.read_at) && (
                <button
                  type="button"
                  onClick={async () => {
                    await clearNotifications();
                    setItems((l) => l.filter((n) => !n.read_at));
                  }}
                  className="text-ink-soft underline"
                >
                  очистити прочитані
                </button>
              )}
            </span>
          </div>
          <ul className="max-h-[60vh] divide-y divide-line overflow-y-auto">
            {items.length === 0 && <li className="px-4 py-8 text-center text-sm text-ink-soft">Сповіщень немає</li>}
            {items.map((n) => {
              const Icon = KIND_ICON[n.kind] ?? Bell;
              const body = (
                <span className="flex gap-3">
                  <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${n.kind === 'stuck' ? 'text-danger' : 'text-accent-strong'}`} aria-hidden />
                  <span className="min-w-0">
                    <span className={`block text-sm ${n.read_at ? 'text-ink-soft' : 'font-semibold text-ink'}`}>{n.title}</span>
                    {n.body && <span className="mt-0.5 block text-xs text-ink-soft">{n.body}</span>}
                    <span className="mt-1 block text-[10px] text-ink-soft">{WHEN.format(new Date(n.created_at))}</span>
                  </span>
                </span>
              );
              const onClick = () => {
                setOpen(false);
                if (!n.read_at) {
                  void markNotificationsRead([n.id]);
                  setItems((l) => l.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
                  setUnread((u) => Math.max(0, u - 1));
                }
              };
              return (
                <li key={n.id} className={n.read_at ? '' : 'bg-accent-soft/40'}>
                  {n.link ? (
                    <Link href={n.link} onClick={onClick} className="block px-4 py-3 hover:bg-panel">
                      {body}
                    </Link>
                  ) : (
                    <button type="button" onClick={onClick} className="block w-full px-4 py-3 text-left hover:bg-panel">
                      {body}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
