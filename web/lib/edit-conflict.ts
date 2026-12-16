// Захист від тихого перезапису, коли кілька людей одночасно редагують ту саму картку.
// Форма запам'ятовує значення полів на момент відкриття; перед збереженням сервер звіряє їх
// з поточними в базі. Якщо хтось інший тим часом змінив поле — збереження зупиняється.
// Звіряються лише поля самої форми, тож відкриття картки колегою чи зміна етапу не заважають.

export const EDIT_SNAPSHOT_FIELD = 'edit_snapshot';

export function editSnapshot(row: Record<string, unknown>, keys: readonly string[]): string {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = row[k] ?? null;
  return JSON.stringify(out);
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

// Назви полів, які в базі вже не такі, як були при відкритті форми
export function changedSince(snapshotRaw: unknown, current: Record<string, unknown> | null): string[] {
  if (typeof snapshotRaw !== 'string' || !snapshotRaw || !current) return [];
  let snap: Record<string, unknown>;
  try {
    snap = JSON.parse(snapshotRaw) as Record<string, unknown>;
  } catch {
    return [];
  }
  if (!snap || typeof snap !== 'object') return [];
  return Object.keys(snap).filter((k) => k in current && !same(snap[k], current[k]));
}

export function conflictMessage(labels: string[]): string {
  const list = labels.length ? ` (${labels.join(', ')})` : '';
  return `Поки ви редагували, цю картку змінив інший користувач${list}. Ваші зміни не збережено, щоб не стерти чужі. Відкрийте картку заново і внесіть свої зміни ще раз.`;
}
