'use client';
import { useActionState, useEffect, useRef, useState, useTransition, type TextareaHTMLAttributes } from 'react';
import { useRouter } from 'next/navigation';
import { Check, EyeOff, Eye, Link2, Paperclip, RefreshCw, Trash2 } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import type { FormState } from '@/lib/form-state';
import { TASKS_CHANGED } from '@/lib/tasks';
import { ITEM_TYPE_LABELS, LEARNING_TOPICS, MATERIAL_ACCEPT, type LearningEvent, type LearningKind } from '@/lib/learning';
import { addEventFromLink, addLearningEvent, addLearningMaterial, deleteLearningEvent, deleteLearningMaterial, hideLearningEvent, scanLearningNow, toggleLearningEvent, updateLearningEvent } from './actions';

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
export function SeenMarker({ name, now }: { name: string; now: string }) {
  useEffect(() => {
    const save = () => {
      document.cookie = `${name}=${encodeURIComponent(now)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
    };
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [now]);
  return null;
}

type UniOption = { id: string; name: string; short_name: string | null };

// Форма заходу. kind — у який підрозділ; universityId — додавання в графік конкретного вузу
export function AddEventForm({
  kind = 'training',
  universities = [],
  universityId,
  event,
}: {
  kind?: LearningKind;
  universities?: UniOption[];
  universityId?: string;
  event?: LearningEvent;
}) {
  const [state, action] = useActionState<FormState, FormData>(event ? updateLearningEvent : addLearningEvent, {});
  const [format, setFormat] = useState<string>(event?.format ?? 'online');
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (state.ok && !event) {
      formRef.current?.reset();
      setFormat('online');
    }
    if (state.ok && event) router.refresh();
  }, [state, event, router]);
  const v = (k: keyof LearningEvent) => (event?.[k] as string | null | undefined) ?? undefined;
  const uniId = event ? (event.university_id ?? '') : universityId;
  return (
    <form ref={formRef} action={action} className="space-y-4" key={event?.id}>
      {event && <input type="hidden" name="id" value={event.id} />}
      <input type="hidden" name="kind" value={kind} />
      {uniId && (universityId || !universities.length) && <input type="hidden" name="university_id" value={uniId} />}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label={kind === 'training' ? 'Назва' : 'Назва заходу'} htmlFor="le-title">
          <Input id="le-title" name="title" defaultValue={v('title')} required maxLength={300} placeholder={kind === 'career' ? 'День кар’єри' : 'HR-конференція 2027'} />
        </Field>
        <Field label={kind === 'career' ? 'Хто організовує' : 'Хто надає навчання'} htmlFor="le-provider">
          <Input id="le-provider" name="provider" defaultValue={v('provider')} maxLength={200} placeholder={kind === 'career' ? 'Центр кар’єри / організатор' : 'Організатор / школа'} />
        </Field>
        <Field label="Посилання" htmlFor="le-url" hint={kind === 'career' ? 'Необов’язково для заходу у вузі' : undefined}>
          <Input id="le-url" name="url" type="url" defaultValue={v('url')} required={kind !== 'career'} maxLength={1000} placeholder="https://…" />
        </Field>
        <Field label="Вартість" htmlFor="le-price">
          <Input id="le-price" name="price" defaultValue={v('price')} maxLength={100} placeholder="Безкоштовно / 2 500 грн" />
        </Field>
        <Field label="Дата початку" htmlFor="le-start">
          <Input id="le-start" name="start_date" type="date" defaultValue={v('starts_on')} />
        </Field>
        <Field label="Дата завершення" htmlFor="le-end" hint="Для заходу на кілька днів">
          <Input id="le-end" name="end_date" type="date" defaultValue={v('ends_on')} />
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
            <Input id="le-city" name="city" defaultValue={v('city')} maxLength={100} placeholder="Київ" />
          </Field>
        )}
        {kind === 'career' && !universityId && universities.length > 0 && (
          <Field label="Вуз" htmlFor="le-uni" hint="Захід з’явиться і в графіку вузу">
            <Select id="le-uni" name="university_id" defaultValue={event?.university_id ?? ''}>
              <option value="">— не у вузі —</option>
              {universities.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.short_name ? `${u.short_name} — ${u.name}` : u.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Україна чи світ" htmlFor="le-region">
          <Select id="le-region" name="region" defaultValue={event?.region ?? 'ua'}>
            <option value="ua">Україна</option>
            <option value="intl">Світ</option>
          </Select>
        </Field>
        <Field label="Тема" htmlFor="le-topic">
          <Input id="le-topic" name="topic" defaultValue={v('topic')} list="le-topics" maxLength={100} placeholder={kind === 'career' ? 'Ярмарок вакансій, стажування…' : 'Рекрутинг, HR-аналітика…'} />
        </Field>
        <datalist id="le-topics">
          {LEARNING_TOPICS.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>
        {kind === 'training' && (
          <Field label="Тип" htmlFor="le-type">
            <Select id="le-type" name="item_type" defaultValue={event?.item_type ?? 'event'}>
              {Object.entries(ITEM_TYPE_LABELS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {kind === 'training' && (
          <Field label="Дата публікації" htmlFor="le-pub" hint="Для статті, дослідження, кейсу">
            <Input id="le-pub" name="published_date" type="date" defaultValue={v('published_on')} />
          </Field>
        )}
        <Field label="Короткий зміст" htmlFor="le-summary">
          <Textarea id="le-summary" name="summary" maxLength={1000} defaultValue={v('summary')} />
        </Field>
        {kind === 'training' && (
          <Field label="Практична цінність для нас" htmlFor="le-value">
            <Textarea id="le-value" name="value" maxLength={1000} defaultValue={v('value')} placeholder="Що саме можемо взяти і застосувати" />
          </Field>
        )}
        <Field label="Дати словами" htmlFor="le-dates" hint="Якщо точної дати немає: «щочетверга», «у власному темпі»">
          <Input id="le-dates" name="dates_text" maxLength={200} defaultValue={v('dates_text')} />
        </Field>
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
      <SubmitButton pendingText={event ? 'Зберігаю…' : 'Додаю…'}>{event ? 'Зберегти зміни' : 'Додати захід'}</SubmitButton>
    </form>
  );
}

// Поле «вставте посилання» — спільне для заходів і вузів
export function LinkField({ id, pending, label, hint }: { id: string; pending: boolean; label: string; hint: string }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
      <div className="min-w-0 flex-1">
        <Field label={label} htmlFor={id} hint={hint}>
          <Input id={id} name="url" type="url" required maxLength={1000} placeholder="https://…" disabled={pending} />
        </Field>
      </div>
      <Button type="submit" disabled={pending} className="sm:mb-[1.35rem]">
        <Link2 className={`h-4 w-4 ${pending ? 'animate-pulse' : ''}`} aria-hidden />
        {pending ? 'Читаю сторінку…' : 'Заповнити з посилання'}
      </Button>
    </div>
  );
}

// «Додати за посиланням»: AI сам заповнює назву, організатора, дати, форму, вартість
export function EventLinkForm({ kind = 'training', universityId }: { kind?: LearningKind; universityId?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addEventFromLink, {});
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      router.refresh();
    }
  }, [state, router]);
  return (
    <form ref={formRef} action={action} className="space-y-3">
      <input type="hidden" name="kind" value={kind} />
      {universityId && <input type="hidden" name="university_id" value={universityId} />}
      <LinkField
        id={`link-${kind}-${universityId ?? 'all'}`}
        pending={pending}
        label="Посилання на захід"
        hint="Вставте посилання на сторінку заходу — CRM сама заповнить назву, організатора, дати, форму і вартість (до хвилини)"
      />
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
    </form>
  );
}

// Текстове поле на кілька рядків у стилі Input
function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea rows={3} {...props} className="block w-full rounded-xl border border-field-line bg-field px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/70 transition-colors hover:border-ink-soft/40 focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15" />;
}

// Додати матеріал до курсу: файл або посилання
export function MaterialForm({ eventId, projectId }: { eventId?: string; projectId?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(addLearningMaterial, {});
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      router.refresh();
    }
  }, [state, router]);
  return (
    <form ref={formRef} action={action} className="space-y-3">
      {eventId && <input type="hidden" name="event_id" value={eventId} />}
      {projectId && <input type="hidden" name="project_id" value={projectId} />}
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Файл" htmlFor="lm-file" hint="PDF, Word, Excel, PowerPoint, картинка, ZIP — до 20 МБ">
          <Input id="lm-file" name="file" type="file" accept={MATERIAL_ACCEPT} disabled={pending} className="file:mr-3 file:rounded-lg file:border-0 file:bg-panel file:px-3 file:py-1.5 file:text-sm file:font-semibold" />
        </Field>
        <Field label="Або посилання" htmlFor="lm-url" hint="Запис вебінару, презентація, стаття">
          <Input id="lm-url" name="url" type="url" maxLength={1000} placeholder="https://…" disabled={pending} />
        </Field>
        <Field label="Назва" htmlFor="lm-title" hint="Необов’язково — інакше візьмемо назву файлу">
          <Input id="lm-title" name="title" maxLength={300} placeholder="Презентація з модуля 1" disabled={pending} />
        </Field>
        <Field label="Коментар" htmlFor="lm-note">
          <Input id="lm-note" name="note" maxLength={1000} placeholder="Що тут корисного" disabled={pending} />
        </Field>
      </div>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
      <Button type="submit" disabled={pending}>
        <Paperclip className={`h-4 w-4 ${pending ? 'animate-pulse' : ''}`} aria-hidden />
        {pending ? 'Завантажую…' : 'Додати матеріал'}
      </Button>
    </form>
  );
}

export function DeleteMaterialButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [toast, show] = useToast();
  const router = useRouter();
  return (
    <>
      {ask ? (
        <span className="inline-flex items-center gap-1 text-xs">
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              start(async () => {
                show(await deleteLearningMaterial(id));
                setAsk(false);
                router.refresh();
              })
            }
            className="rounded-lg bg-danger px-2 py-1 font-semibold text-white"
          >
            Видалити
          </button>
          <button type="button" onClick={() => setAsk(false)} className="rounded-lg px-2 py-1 text-ink-soft">
            Ні
          </button>
        </span>
      ) : (
        <button type="button" title="Видалити матеріал" aria-label="Видалити матеріал" onClick={() => setAsk(true)} className="rounded-lg p-1.5 text-ink-soft transition hover:bg-danger-soft hover:text-danger">
          <Trash2 className="h-4 w-4" aria-hidden />
        </button>
      )}
      {toast}
    </>
  );
}
