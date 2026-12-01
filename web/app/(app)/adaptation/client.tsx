'use client';
import { useState, useTransition } from 'react';
import { Copy, Check } from 'lucide-react';
import { removeQuestion, saveQuestion } from './actions';
import { Alert, Button, Input, Select } from '@/components/ui';
import { KIND_LABELS, type AQuestion } from '@/lib/adaptation';

export function CopyLink({ url }: { url: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          window.prompt('Скопіюйте посилання на анкету:', url);
        }
      }}
      className="inline-flex items-center gap-1 text-xs text-ink-soft underline hover:text-ink"
      title="Посилання на анкету для працівника — можна надіслати в месенджер"
    >
      {done ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {done ? 'скопійовано' : 'посилання'}
    </button>
  );
}

const ROUNDS: Record<number, string> = { 0: 'усі анкети', 1: 'лише 30 днів', 2: 'лише 60 днів', 3: 'лише 90 днів' };

function QuestionRow({ q }: { q?: AQuestion }) {
  const [text, setText] = useState(q?.text ?? '');
  const [kind, setKind] = useState<string>(q?.kind ?? 'scale');
  const [round, setRound] = useState(q?.round ?? 0);
  const [order, setOrder] = useState(String(q?.sort_order ?? 50));
  const [options, setOptions] = useState((q?.options ?? []).join('; '));
  const [msg, setMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2 py-3">
      <div className="grid gap-2 md:grid-cols-[4rem_minmax(0,1fr)_10rem_11rem_auto]">
        <Input value={order} onChange={(e) => setOrder(e.target.value)} inputMode="numeric" aria-label="Порядок" title="Порядок у анкеті" />
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Текст питання" aria-label="Текст питання" maxLength={500} />
        <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Тип відповіді">
          {Object.entries(KIND_LABELS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <Select value={round} onChange={(e) => setRound(Number(e.target.value))} aria-label="У яких анкетах">
          {Object.entries(ROUNDS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </Select>
        <div className="flex gap-1">
          <Button
            type="button"
            disabled={busy}
            onClick={() =>
              start(async () => {
                const r = await saveQuestion({ id: q?.id, round, text, kind, options: options.split(';'), sort_order: Number(order) || 0 });
                setMsg(r);
                if (!q && !r.error) {
                  setText('');
                  setOptions('');
                }
              })
            }
          >
            {q ? 'Зберегти' : 'Додати'}
          </Button>
          {q && (
            <Button type="button" variant="ghost" disabled={busy} onClick={() => window.confirm('Прибрати це питання з анкет?') && start(async () => setMsg(await removeQuestion(q.id)))}>
              Прибрати
            </Button>
          )}
        </div>
      </div>
      {kind === 'choice' && (
        <Input value={options} onChange={(e) => setOptions(e.target.value)} placeholder="Варіанти через крапку з комою: Так; Скоріше так; Ні" aria-label="Варіанти відповіді" />
      )}
      {msg?.error && <Alert>{msg.error}</Alert>}
      {msg?.ok && <p className="text-xs text-ok">{msg.ok}</p>}
    </div>
  );
}

export function QuestionsEditor({ questions }: { questions: AQuestion[] }) {
  return (
    <div>
      <div className="divide-y divide-line">
        {questions.map((q) => (
          <QuestionRow key={`${q.id}-${q.text}-${q.kind}-${q.round}-${q.sort_order}`} q={q} />
        ))}
      </div>
      <div className="mt-4 rounded-2xl bg-panel px-4">
        <p className="pt-3 text-sm font-semibold">Нове питання</p>
        <QuestionRow />
      </div>
    </div>
  );
}
