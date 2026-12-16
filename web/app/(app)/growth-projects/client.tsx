'use client';
import { useActionState, useState, useTransition } from 'react';
import { Trash2 } from 'lucide-react';
import { Alert, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import type { FormState } from '@/lib/form-state';
import type { GrowthProject } from '@/lib/projects';
import { deleteProject, saveProject } from './actions';

type Opt = { id: string; label: string };

const area =
  'block w-full rounded-xl border border-field-line bg-field px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-soft/70 transition-colors hover:border-ink-soft/40 focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15';

// Форма проєкту участі (створення і редагування)
export function ProjectForm({
  project,
  universities,
  events,
  people,
  defaults,
}: {
  project?: GrowthProject;
  universities: Opt[];
  events: Opt[];
  people: Opt[];
  defaults?: { university_id?: string; event_id?: string; title?: string; starts_on?: string; ends_on?: string };
}) {
  const [state, action] = useActionState<FormState, FormData>(saveProject, {});
  const [picked, setPicked] = useState<string[]>(project?.participant_ids ?? []);
  const p = project;
  return (
    <form action={action} className="space-y-4">
      {p && <input type="hidden" name="id" value={p.id} />}
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Назва проєкту" htmlFor="gp-title" hint="Напр. «День кар’єри КНУБА, весна 2027»">
          <Input id="gp-title" name="title" required minLength={3} maxLength={300} defaultValue={p?.title ?? defaults?.title} />
        </Field>
        <Field label="Вуз" htmlFor="gp-uni" hint="Проєкт з’явиться і в картці вузу">
          <Select id="gp-uni" name="university_id" defaultValue={p?.university_id ?? defaults?.university_id ?? ''}>
            <option value="">— без вузу —</option>
            {universities.map((u) => (
              <option key={u.id} value={u.id}>
                {u.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Дата початку" htmlFor="gp-start">
          <Input id="gp-start" name="starts_on" type="date" defaultValue={p?.starts_on ?? defaults?.starts_on ?? ''} />
        </Field>
        <Field label="Дата завершення" htmlFor="gp-end" hint="Для проєкту на кілька днів">
          <Input id="gp-end" name="ends_on" type="date" defaultValue={p?.ends_on ?? defaults?.ends_on ?? ''} />
        </Field>
        <Field label="Захід" htmlFor="gp-event" hint="Захід із «Навчання» чи «Кар’єрних заходів», якщо є">
          <Select id="gp-event" name="event_id" defaultValue={p?.event_id ?? defaults?.event_id ?? ''}>
            <option value="">— не вибрано —</option>
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Позначка в базі «Студенти»" htmlFor="gp-se" hint="За нею рахуємо студентів-контактів. Порожньо — «Вуз, місяць рік»">
          <Input id="gp-se" name="student_event" maxLength={200} placeholder="КНУБА, березень 2027" defaultValue={p?.student_event ?? ''} />
        </Field>
      </div>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold text-ink">Учасники від команди</legend>
        <div className="flex flex-wrap gap-2">
          {people.map((u) => {
            const on = picked.includes(u.id);
            return (
              <label
                key={u.id}
                className={`cursor-pointer rounded-full px-3 py-1.5 text-sm font-semibold transition hover:-translate-y-0.5 ${on ? 'bg-accent text-on-accent' : 'bg-panel text-ink-soft hover:text-ink'}`}
              >
                <input
                  type="checkbox"
                  name="participant_ids"
                  value={u.id}
                  checked={on}
                  onChange={() => setPicked((x) => (on ? x.filter((i) => i !== u.id) : [...x, u.id]))}
                  className="sr-only"
                />
                {u.label}
              </label>
            );
          })}
        </div>
      </fieldset>
      <Field label="Інші учасники" htmlFor="gp-pn" hint="Партнери, представники вузу, гості">
        <Input id="gp-pn" name="participants_note" maxLength={500} defaultValue={p?.participants_note ?? ''} />
      </Field>
      <Field label="Підсумок" htmlFor="gp-sum" hint="Що зробили, результати, ідеї на наступний раз">
        <textarea id="gp-sum" name="summary" rows={4} maxLength={3000} defaultValue={p?.summary ?? ''} className={area} />
      </Field>
      {state.error && <Alert>{state.error}</Alert>}
      {state.ok && <Alert kind="success">{state.ok}</Alert>}
      <SubmitButton pendingText="Зберігаю…">{p ? 'Зберегти зміни' : 'Створити проєкт'}</SubmitButton>
    </form>
  );
}

export function DeleteProjectButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [ask, setAsk] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  return ask ? (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm">
      <span>Видалити проєкт разом із матеріалами?</span>
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await deleteProject(id);
            if (r?.error) setMsg(r.error);
          })
        }
        className="rounded-lg bg-danger px-3 py-1.5 font-semibold text-white"
      >
        Видалити
      </button>
      <button type="button" onClick={() => setAsk(false)} className="rounded-lg px-3 py-1.5 text-ink-soft">
        Ні
      </button>
      {msg && <span className="text-danger">{msg}</span>}
    </span>
  ) : (
    <button type="button" onClick={() => setAsk(true)} className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold text-ink-soft transition hover:bg-danger-soft hover:text-danger">
      <Trash2 className="h-4 w-4" aria-hidden /> Видалити проєкт
    </button>
  );
}
