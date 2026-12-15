'use client';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { Camera, ImagePlus, Trash2 } from 'lucide-react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import type { FormState } from '@/lib/form-state';
import { LinkField } from '../learning/client';
import { addUniversityContact, addUniversityFromLink, deleteUniversity, deleteUniversityContact, removeUniversityLogo, removeUniversityPhoto, saveUniversity, uploadUniversityLogo, uploadUniversityPhoto } from './actions';

export type UniversityRow = {
  id: string;
  name: string;
  short_name: string | null;
  city: string | null;
  website: string | null;
  description: string | null;
  photo_path: string | null;
  photo_updated_at: string | null;
  logo_path: string | null;
  logo_updated_at: string | null;
  created_by: string | null;
};

const area =
  'block w-full rounded-xl border border-field-line bg-field px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/60 focus:border-accent-strong focus:outline-none focus:bg-white focus:ring-4 focus:ring-accent/15';

export function UniversityForm({ uni, onDone }: { uni?: UniversityRow; onDone?: () => void }) {
  const [state, action] = useActionState<FormState, FormData>(saveUniversity, {});
  useEffect(() => {
    if (state.ok) onDone?.();
  }, [state, onDone]);
  const p = uni?.id ?? 'new';
  return (
    <form action={action} className="space-y-4">
      {uni && <input type="hidden" name="id" value={uni.id} />}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Назва навчального закладу" htmlFor={`u-name-${p}`}>
          <Input id={`u-name-${p}`} name="name" required maxLength={300} defaultValue={uni?.name ?? ''} placeholder="Київський національний університет будівництва і архітектури" />
        </Field>
        <Field label="Скорочено" htmlFor={`u-short-${p}`} hint="За ним CRM впізнає заходи цього вузу в автопошуку">
          <Input id={`u-short-${p}`} name="short_name" maxLength={50} defaultValue={uni?.short_name ?? ''} placeholder="КНУБА" />
        </Field>
        <Field label="Місто" htmlFor={`u-city-${p}`}>
          <Input id={`u-city-${p}`} name="city" maxLength={100} defaultValue={uni?.city ?? ''} placeholder="Київ" />
        </Field>
        <Field label="Сайт" htmlFor={`u-site-${p}`}>
          <Input id={`u-site-${p}`} name="website" type="url" maxLength={500} defaultValue={uni?.website ?? ''} placeholder="https://…" />
        </Field>
      </div>
      <Field label="Опис" htmlFor={`u-desc-${p}`} hint="Спеціальності, кількість студентів, з ким домовлялись, що вже робили разом">
        <textarea id={`u-desc-${p}`} name="description" rows={4} maxLength={4000} defaultValue={uni?.description ?? ''} className={area} />
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
      <SubmitButton pendingText="Зберігаю…">{uni ? 'Зберегти' : 'Додати вуз'}</SubmitButton>
    </form>
  );
}

// Редагування картки — розгортається на місці
export function EditUniversity({ uni }: { uni: UniversityRow }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
        Редагувати
      </Button>
    );
  return (
    <div className="mt-4 w-full rounded-3xl bg-white p-5 shadow-card">
      <UniversityForm uni={uni} onDone={() => setOpen(false)} />
      <button type="button" className="mt-3 text-sm text-ink-soft hover:text-ink" onClick={() => setOpen(false)}>
        Скасувати
      </button>
    </div>
  );
}

export function PhotoControls({ id, hasPhoto, logo = false }: { id: string; hasPhoto: boolean; logo?: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<FormState | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const fd = new FormData();
          fd.set('file', f);
          start(async () => {
            setMsg(await (logo ? uploadUniversityLogo : uploadUniversityPhoto)(id, fd));
            router.refresh();
          });
          e.target.value = '';
        }}
      />
      <Button type="button" variant="secondary" disabled={pending} onClick={() => input.current?.click()}>
        {logo ? <ImagePlus className="h-4 w-4" aria-hidden /> : <Camera className="h-4 w-4" aria-hidden />}
        {pending ? 'Завантажую…' : logo ? (hasPhoto ? 'Змінити логотип' : 'Додати логотип') : hasPhoto ? 'Змінити фото' : 'Додати фото'}
      </Button>
      {hasPhoto && (
        <Button
          type="button"
          variant="ghost"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setMsg(await (logo ? removeUniversityLogo : removeUniversityPhoto)(id));
              router.refresh();
            })
          }
        >
          {logo ? 'Прибрати логотип' : 'Прибрати фото'}
        </Button>
      )}
      {msg?.error && <span className="text-sm text-danger">{msg.error}</span>}
    </div>
  );
}

export function ContactForm({ universityId }: { universityId: string }) {
  const [state, action] = useActionState<FormState, FormData>(addUniversityContact, {});
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);
  return (
    <form ref={formRef} action={action} className="space-y-3">
      <input type="hidden" name="university_id" value={universityId} />
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="ПІБ" htmlFor="c-name">
          <Input id="c-name" name="full_name" required maxLength={200} placeholder="Олена Петренко" />
        </Field>
        <Field label="Посада" htmlFor="c-pos">
          <Input id="c-pos" name="position" maxLength={200} placeholder="Керівник центру кар’єри" />
        </Field>
        <Field label="Телефон" htmlFor="c-phone">
          <Input id="c-phone" name="phone" type="tel" maxLength={50} placeholder="+380…" />
        </Field>
        <Field label="Email" htmlFor="c-email">
          <Input id="c-email" name="email" type="email" maxLength={200} />
        </Field>
      </div>
      <Field label="Примітка" htmlFor="c-note">
        <Input id="c-note" name="note" maxLength={1000} placeholder="Відповідає за дні кар’єри, краще писати у Viber" />
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
      <SubmitButton pendingText="Додаю…">Додати контакт</SubmitButton>
    </form>
  );
}

export function DeleteContact({ id, universityId }: { id: string; universityId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <button
      type="button"
      disabled={pending}
      title="Видалити контакт"
      aria-label="Видалити контакт"
      onClick={() =>
        start(async () => {
          await deleteUniversityContact(id, universityId);
          router.refresh();
        })
      }
      className="rounded-lg p-1.5 text-ink-soft transition hover:bg-danger-soft hover:text-danger disabled:opacity-50"
    >
      <Trash2 className="h-4 w-4" aria-hidden />
    </button>
  );
}

export function DeleteUniversity({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState('');
  if (!ask)
    return (
      <Button type="button" variant="ghost" onClick={() => setAsk(true)}>
        Видалити картку
      </Button>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm">
      Видалити вуз разом з контактами?
      <Button
        type="button"
        variant="danger"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await deleteUniversity(id);
            if (r?.error) setErr(r.error);
          })
        }
      >
        Так, видалити
      </Button>
      <Button type="button" variant="ghost" onClick={() => setAsk(false)}>
        Ні
      </Button>
      {err && <span className="text-danger">{err}</span>}
    </span>
  );
}

// «Додати за посиланням»: AI читає сторінку (наприклад, «Контакти» вузу) і створює картку сам
export function UniversityLinkForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(addUniversityFromLink, {});
  return (
    <form action={action} className="space-y-3">
      <LinkField
        id="uni-link"
        pending={pending}
        label="Посилання на сайт вузу"
        hint="Наприклад, сторінка «Контакти» або центру кар’єри. CRM сама заповнить назву, сайт, опис, фото і контактних осіб з телефонами (до хвилини)"
      />
      {state.error && <Alert>{state.error}</Alert>}
    </form>
  );
}
