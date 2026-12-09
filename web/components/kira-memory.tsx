'use client';
import { useEffect, useState, useTransition } from 'react';
import { Trash2, Zap } from 'lucide-react';
import { forgetAssistantMemory, listAssistantMemory, type MemoryRow } from '@/app/(app)/assistant-actions';
import { ASSISTANT_NAME } from '@/lib/assistant/plan';
import { Badge, Button } from '@/components/ui';

// Що KIRA запам'ятала про рекрутера: словничок і вивчені команди. Можна забути окремий запис або все.
export function KiraMemory() {
  const [rows, setRows] = useState<MemoryRow[] | null>(null);
  const [pending, start] = useTransition();
  const load = () => listAssistantMemory().then(setRows);
  useEffect(() => {
    void load();
  }, []);
  const forget = (id: string | 'all') =>
    start(async () => {
      await forgetAssistantMemory(id);
      await load();
    });

  if (!rows) return <p className="text-sm text-ink-soft">Завантаження…</p>;
  const aliases = rows.filter((r) => r.kind === 'alias');
  const phrases = rows.filter((r) => r.kind === 'phrase');
  if (!rows.length)
    return <p className="text-sm text-ink-soft">Поки порожньо. Натисніть мікрофон унизу праворуч (або Alt+K) і скажіть команду — {ASSISTANT_NAME} запам’ятає, як ви говорите.</p>;

  const item = (r: MemoryRow) => (
    <li key={r.id} className="flex items-start gap-2 py-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          «{r.phrase}»{' '}
          {r.instant && (
            <span title="Виконується миттєво, без AI" className="inline-flex align-middle text-accent-strong">
              <Zap className="h-3.5 w-3.5" aria-label="миттєво" />
            </span>
          )}
        </p>
        <p className="truncate text-xs text-ink-soft">{r.meaning}</p>
      </div>
      {r.kind === 'phrase' && <Badge>{r.uses}×</Badge>}
      <button type="button" disabled={pending} onClick={() => forget(r.id)} className="rounded-lg p-1.5 text-ink-soft hover:bg-panel hover:text-danger" aria-label={`Забути «${r.phrase}»`}>
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  );

  return (
    <div className="space-y-4 text-sm">
      {aliases.length > 0 && (
        <div>
          <h3 className="mb-1 font-semibold">Мій словничок</h3>
          <ul className="divide-y divide-line">{aliases.map(item)}</ul>
        </div>
      )}
      {phrases.length > 0 && (
        <div>
          <h3 className="mb-1 font-semibold">Вивчені команди</h3>
          <ul className="max-h-72 divide-y divide-line overflow-y-auto">{phrases.map(item)}</ul>
        </div>
      )}
      <Button variant="secondary" disabled={pending} onClick={() => forget('all')}>
        Забути все
      </Button>
    </div>
  );
}
