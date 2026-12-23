// Чи час запускати фонову задачу: не частіше ніж раз на everyMs на всі вкладки цього браузера.
// Раніше такі задачі стартували після кожного відкриття сторінки і навантажували сервер.
export function dueInBrowser(key: string, everyMs: number, now = Date.now()): boolean {
  try {
    const last = Number(window.localStorage.getItem(`kt_job:${key}`));
    if (last && now >= last && now - last < everyMs) return false;
    window.localStorage.setItem(`kt_job:${key}`, String(now));
  } catch {
    /* сховище браузера вимкнене — просто запускаємо */
  }
  return true;
}
