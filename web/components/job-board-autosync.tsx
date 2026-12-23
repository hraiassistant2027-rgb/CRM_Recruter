'use client';
import { useEffect } from 'react';
import { autoSyncJobBoards } from '@/app/(app)/dashboard-actions';
import { dueInBrowser } from '@/lib/run-once-per';

// Поки CRM відкрита — раз на 15 хвилин просимо сервер забрати нові відгуки з Work.ua і robota.ua.
// Сервер сам пропускає кабінети, які вже оновлювались нещодавно.
export function JobBoardAutoSync({ scope }: { scope: string }) {
  useEffect(() => {
    const run = () => {
      if (dueInBrowser(`boards:${scope}`, 5 * 60_000)) void autoSyncJobBoards().catch(() => undefined);
    };
    const first = setTimeout(run, 5000);
    const every = setInterval(run, 15 * 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  }, [scope]);
  return null;
}
