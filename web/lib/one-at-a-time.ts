// Важкі для пам'яті задачі (розбір PDF) виконуються по одній на весь сервер: кілька одночасно
// не вміщаються в 512 МБ, і Render перезапускає сервер (помилка 502).
// Черга спільна через globalThis: Next.js може зібрати цей модуль окремо для різних сторінок.
const store = globalThis as typeof globalThis & { __heavyQueue?: Promise<unknown> };

const LIMIT_MS = 60_000; // задача, що зависла, не тримає чергу вічно

export function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([p, late]).finally(() => clearTimeout(timer));
}

export function oneAtATime<T>(task: () => Promise<T>, limitMs = LIMIT_MS): Promise<T> {
  const start = () => within(limitMs, task());
  const run = (store.__heavyQueue ?? Promise.resolve()).then(start, start);
  store.__heavyQueue = run.catch(() => undefined);
  return run;
}
