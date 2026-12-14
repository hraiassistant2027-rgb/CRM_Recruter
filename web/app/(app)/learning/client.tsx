'use client';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Check, EyeOff, Eye, RefreshCw, Trash2 } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import type { FormState } from '@/lib/form-state';
import { TASKS_CHANGED } from '@/lib/tasks';
import { addLearningEvent, deleteLearningEvent, hideLearningEvent, scanLearningNow, toggleLearningEvent } from './actions';

// Коротке повідомлення внизу екрана (3,5 с)
function useToast() {
  const [msg, setMsg] = useState<FormState | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 3500);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? (
    <div role="status" className="fixed inset-x-3 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md md:bottom-6">
      <Alert kind={msg.error ? 'error' : 'success'}>{msg.error ?? msg.ok}</Alert>
    </div>
  ) : null;
  return [node, setMsg] as const;
}

// Галочка чек-листа: відмічено — захід у «Календарі задач»
export function EventCheck({ id, picked, title }: { id: string; picked: boolean; title: string }) {
  const [on, setOn] = useState(picked);
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  const router = useRouter();
  useEffect(() => setOn(picked), [picked]);
  return (
    <>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        aria-label={on ? `Прибрати з календаря: ${title}` : `Поставити в календар: ${title}`}
        title={on ? 'У календарі. Натисніть, щоб прибрати' : 'Відмітити — захід стане у ваш календар'}
        disabled={pending}
        onClick={() => {
          const next = !on;
          setOn(next);
          start(async () => {
            const r = await toggleLearningEvent(id, next);
            if (r.error) setOn(!next);
            show(r);
            window.dispatchEvent(new Event(TASKS_CHANGED));
            router.refresh();
          });
        }}
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg border-2 transition hover:scale-110 disabled:opacity-60 ${
          on ? 'border-accent bg-accent text-on-accent' : 'border-ink-soft/50 bg-white text-transparent hover:border-accent'
        }`}
      >
        <Check className="h-4 w-4" strokeWidth={3} aria-hidden />
      </button>
      {toast}
    </>
  );
}

export function HideButton({ id, hidden }: { id: string; hidden: boolean }) {
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  const router = useRouter();
  const Icon = hidden ? Eye : EyeOff;
  return (
    <>
      <button
        type="button"
        disabled={pending}
        title={hidden ? 'Повернути в список' : 'Не цікаво — приховати зі свого списку'}
        aria-label={hidden ? 'Повернути в список' : 'Приховати'}
        onClick={() =>
          start(async () => {
            show(await hideLearningEvent(id, !hidden));
            router.refresh();
          })
        }
        className="rounded-lg p-1.5 text-ink-soft transition hover:bg-surface hover:text-ink disabled:opacity-50"
      >
        <Icon className="h-4 w-4" aria-hidden />
      </button>
      {toast}
    </>
  );
}

export function DeleteEventButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  const [ask, setAsk] = useState(false);
  const router = useRouter();
  return (
    <>
      {ask ? (
        <span className="inline-flex items-center gap-1 text-xs">
          <button
            type="button"
            disabled={pending}
            className="rounded-lg bg-danger-soft px-2 py-1 font-semibold text-danger"
            onClick={() =>
              start(async () => {
                show(await deleteLearningEvent(id));
                setAsk(false);
                router.refresh();
              })
            }
          >
            Видалити
          </button>
          <button type="button" className="rounded-lg px-2 py-1 text-ink-soft" onClick={() => setAsk(false)}>
            Ні
          </button>
        </span>
      ) : (
        <button type="button" title="Видалити захід (ви додали його вручну)" aria-label="Видалити захід" onClick={() => setAsk(true)} className="rounded-lg p-1.5 text-ink-soft transition hover:bg-danger-soft hover:text-danger">
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      )}
      {toast}
    </>
  );
}

export function ScanButton({ running }: { running: boolean }) {
  const [pending, start] = useTransition();
  const [toast, show] = useToast();
  const router = useRouter();
  const busy = pending || running;
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        disabled={busy}
        onClick={() =>
          start(async () => {
            show(await scanLearningNow());
            router.refresh();
          })
        }
      >
        <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} aria-hidden />
        {running ? 'Шукаю…' : 'Шукати зараз'}
      </Button>
      {toast}
    </>
  );
}

// Поки йде пошук — оновлювати сторінку кожні 20 секунд
export function RefreshWhileRunning({ running }: { running: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(t);
  }, [running, router]);
  return null;
}

// Запам'ятати, що користувач бачив список (позначка «Нове» — для заходів, знайдених після цього)
// Записується, коли користувач іде зі сторінки, щоб позначки не зникали під час роботи зі списком.
export function SeenMarker({ now }: { now: string }) {
  useEffect(() => {
    const save = () => {
      document.cookie = `kt_learn_seen=${encodeURIComponent(now)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    };
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [now]);
  return null;
}

export function AddEventForm() {
  const [state, action] = useActionState<FormState, FormData>(addLearningEvent, {});
  const [format, setFormat] = useState('online');
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      setFormat('online');
    }
  }, [state]);
  return (
    <form ref={formRef} action={action} className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Назва заходу" htmlFor="le-title">
          <Input id="le-title" name="title" required maxLength={300} placeholder="HR-конференція 2027" />
        </Field>
        <Field label="Хто надає навчання" htmlFor="le-provider">
          <Input id="le-provider" name="provider" maxLength={200} placeholder="Організатор / школа" />
        </Field>
        <Field label="Посилання" htmlFor="le-url">
          <Input id="le-url" name="url" type="url" required maxLength={1000} placeholder="https://…" />
        </Field>
        <Field label="Вартість" htmlFor="le-price">
          <Input id="le-price" name="price" maxLength={100} placeholder="Безкоштовно / 2 500 грн" />
        </Field>
        <Field label="Дата початку" htmlFor="le-start">
          <Input id="le-start" name="start_date" type="date" />
        </Field>
        <Field label="Дата завершення" htmlFor="le-end" hint="Для заходу на кілька днів">
          <Input id="le-end" name="end_date" type="date" />
        </Field>
        <Field label="Форма" htmlFor="le-format">
          <Select id="le-format" name="format" value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="online">Онлайн</option>
            <option value="offline">Офлайн</option>
            <option value="hybrid">Онлайн + офлайн</option>
          </Select>
        </Field>
        {format !== 'online' && (
          <Field label="Місто" htmlFor="le-city">
            <Input id="le-city" name="city" maxLength={100} placeholder="Київ" />
          </Field>
        )}
        <Field label="Україна чи світ" htmlFor="le-region">
          <Select id="le-region" name="region" defaultValue="ua">
            <option value="ua">Україна</option>
            <option value="intl">Світ</option>
          </Select>
        </Field>
        <Field label="Тема" htmlFor="le-topic">
          <Input id="le-topic" name="topic" maxLength={100} placeholder="Рекрутинг, HR-аналітика…" />
        </Field>
        <Field label="Дати словами" htmlFor="le-dates" hint="Якщо точної дати немає: «щочетверга», «у власному темпі»">
          <Input id="le-dates" name="dates_text" maxLength={200} />
        </Field>
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
      <SubmitButton pendingText="Додаю…">Додати захід</SubmitButton>
    </form>
  );
}
