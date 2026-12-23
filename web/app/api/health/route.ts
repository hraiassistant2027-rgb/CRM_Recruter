import { readFile } from 'node:fs/promises';

// Перевірка, що сайт працює (для моніторингу). Без даних і без бази.
// uptime_s — скільки секунд тому запустився сервер (мале число = щойно перезапускався),
// memory_mb / memory_limit_mb — зайнята пам'ять і межа контейнера: так видно причину помилок 502.
export const dynamic = 'force-dynamic';

const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

async function memoryLimit(): Promise<number | null> {
  for (const path of ['/sys/fs/cgroup/memory.max', '/sys/fs/cgroup/memory/memory.limit_in_bytes']) {
    const n = Number(await readFile(path, 'utf8').catch(() => ''));
    if (Number.isFinite(n) && n > 0 && n < 2 ** 50) return mb(n);
  }
  return null;
}

export async function GET() {
  return Response.json(
    {
      ok: true,
      time: new Date().toISOString(),
      uptime_s: Math.round(process.uptime()),
      memory_mb: mb(process.memoryUsage.rss()),
      memory_limit_mb: await memoryLimit(),
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
