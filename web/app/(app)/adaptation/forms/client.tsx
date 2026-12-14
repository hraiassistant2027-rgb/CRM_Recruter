'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import type { FormStatus } from '@/lib/onboarding-forms';
import { deleteForm, deleteResponse, setFormStatus } from './actions';

const btn = 'rounded-xl border border-line bg-white px-3 py-1.5 text-xs font-semibold hover:bg-panel disabled:opacity-50';

// Запустити / завершити / видалити опитувальник
export function FormControls({ id, status, title, responses }: { id: string; status: FormStatus; title: string; responses: number }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setErr(r.error ?? null);
      if (!r.error) {
        after?.();
        router.refresh();
      }
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status !== 'active' && (
        <button type="button" className={btn} disabled={busy} onClick={() => run(() => setFormStatus(id, 'active'))}>
          {status === 'closed' ? 'Відкрити знову' : 'Запустити'}
        </button>
      )}
      {status === 'active' && (
        <button type="button" className={btn} disabled={busy} onClick={() => window.confirm('Завершити опитування? Посилання перестане приймати відповіді, результати залишаться.') && run(() => setFormStatus(id, 'closed'))}>
          Завершити
        </button>
      )}
      <button
        type="button"
        className={`${btn} text-danger hover:bg-danger-soft`}
        disabled={busy}
        onClick={() =>
          window.confirm(`Видалити опитувальник «${title}»${responses ? ` разом із ${responses} відповідями` : ''}? Це не можна скасувати.`) &&
          run(() => deleteForm(id), () => router.push('/adaptation?tab=forms'))
        }
      >
        Видалити
      </button>
      {err && <span className="text-xs text-danger">{err}</span>}
    </div>
  );
}

export function DeleteResponse({ id }: { id: string }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  return (
    <button
      type="button"
      disabled={busy}
      title="Видалити відповідь"
      aria-label="Видалити відповідь"
      className="rounded-lg p-1.5 text-ink-soft hover:bg-danger-soft hover:text-danger disabled:opacity-50"
      onClick={() =>
        window.confirm('Видалити цю відповідь із результатів?') &&
        start(async () => {
          const r = await deleteResponse(id);
          if (!r.error) router.refresh();
        })
      }
    >
      <Trash2 className="h-4 w-4" />
    </button>
  );
}
