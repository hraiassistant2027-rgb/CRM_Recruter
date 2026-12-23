import { expect, test } from 'vitest';
import { oneAtATime } from './one-at-a-time';

test('задачі йдуть по черзі, помилка однієї не зупиняє інші', async () => {
  let active = 0;
  let peak = 0;
  const task = (fail: boolean) => async () => {
    peak = Math.max(peak, ++active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
    if (fail) throw new Error('x');
    return 'ok';
  };
  const r = await Promise.allSettled([oneAtATime(task(false)), oneAtATime(task(true)), oneAtATime(task(false))]);
  expect(peak).toBe(1);
  expect(r.map((x) => x.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
});

test('задача, що зависла, звільняє чергу', async () => {
  const stuck = oneAtATime(() => new Promise<never>(() => undefined), 10);
  const next = oneAtATime(async () => 'ok');
  await expect(stuck).rejects.toThrow('timeout');
  await expect(next).resolves.toBe('ok');
});
