'use client';
import { useActionState, useState, useTransition } from 'react';
import { addJobBoardAccount, deleteJobBoardAccount, diagnoseJobBoard, type DiagnoseRow, linkJobBoardVacancy, syncJobBoardsNow, updateJobBoardPassword } from './actions';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';
import { initialFormState, type FormState } from '@/lib/form-state';
import type { ProbeStep } from '@/lib/workua';

function Msg({ s }: { s: FormState | null }) {
  if (!s) return null;
  return s.error ? <Alert>{s.error}</Alert> : s.ok ? <Alert kind="success">{s.ok}</Alert> : null;
}

type AddState = FormState & { attempt: number; values: { provider: string; label: string; login: string } };
const emptyAdd: AddState = { ...initialFormState, attempt: 0, values: { provider: 'work_ua', label: '', login: '' } };

export function AddAccountForm() {
  // Після відправлення форма очищується. Якщо вхід не вдався — повертаємо сайт, назву і логін (пароль — ні)
  const [state, action] = useActionState(async (prev: AddState, data: FormData): Promise<AddState> => {
    const result = await addJobBoardAccount(prev, data);
    const provider = String(data.get('provider') ?? 'work_ua');
    const values = result.error ? { provider, label: String(data.get('label') ?? ''), login: String(data.get('login') ?? '') } : { provider, label: '', login: '' };
    return { error: result.error, ok: result.ok, attempt: prev.attempt + 1, values };
  }, emptyAdd);
  return (
    <form action={action} className="space-y-3">
      <div key={state.attempt} className="grid gap-3 md:grid-cols-4">
        <Field label="Сайт" htmlFor="jb-provider">
          <Select id="jb-provider" name="provider" defaultValue={state.values.provider}>
            <option value="work_ua">Work.ua</option>
            <option value="robota_ua">robota.ua</option>
          </Select>
        </Field>
        <Field label="Назва (для себе)" htmlFor="jb-label" hint="Напр.: Канбуд">
          <Input id="jb-label" name="label" maxLength={100} defaultValue={state.values.label} />
        </Field>
        <Field label="Логін кабінету (email)" htmlFor="jb-login">
          <Input id="jb-login" name="login" type="email" defaultValue={state.values.login} autoComplete="off" />
        </Field>
        <Field label="Пароль кабінету" htmlFor="jb-password" hint="Зберігається зашифрованим, ніхто його не побачить">
          <Input id="jb-password" name="password" type="password" autoComplete="new-password" />
        </Field>
      </div>
      <SubmitButton pendingText="Перевіряємо вхід на сайт…">Підключити кабінет</SubmitButton>
      <Msg s={state} />
    </form>
  );
}

export function PasswordForm({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [state, action] = useActionState(updateJobBoardPassword, initialFormState);
  if (!open)
    return (
      <Button variant="ghost" type="button" onClick={() => setOpen(true)}>
        Змінити пароль
      </Button>
    );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <Input name="password" type="password" placeholder="Новий пароль" aria-label="Новий пароль" autoComplete="new-password" className="w-52" />
      <SubmitButton variant="secondary" pendingText="…">Зберегти</SubmitButton>
      <Msg s={state} />
    </form>
  );
}

export function DeleteAccountButton({ id, label }: { id: string; label: string }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState | null>(null);
  return (
    <div>
      <Button
        variant="ghost"
        type="button"
        disabled={busy}
        onClick={() => {
          if (confirm(`Відключити кабінет «${label}»? Уже імпортовані кандидати залишаться в CRM.`)) start(async () => setMsg(await deleteJobBoardAccount(id)));
        }}
      >
        {busy ? '…' : 'Відключити'}
      </Button>
      <Msg s={msg} />
    </div>
  );
}

export function SyncNowButton() {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState | null>(null);
  return (
    <div className="space-y-2">
      <Button type="button" disabled={busy} onClick={() => start(async () => setMsg(await syncJobBoardsNow()))}>
        {busy ? 'Отримуємо відгуки… (до хвилини)' : 'Отримати відгуки зараз'}
      </Button>
      <Msg s={msg} />
    </div>
  );
}

export function VacancyLink({
  accountId,
  externalId,
  current,
  options,
}: {
  accountId: string;
  externalId: number;
  current: string | null;
  options: { id: string; title: string }[];
}) {
  const [value, setValue] = useState(current ?? '');
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<FormState | null>(null);
  return (
    <div className="space-y-1">
      <Select
        aria-label="Вакансія в CRM"
        value={value}
        disabled={busy}
        onChange={(e) => {
          const v = e.target.value;
          setValue(v);
          start(async () => setMsg(await linkJobBoardVacancy(accountId, externalId, v || null)));
        }}
      >
        <option value="">— не пов’язано (кандидати лише в базу) —</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.title}
          </option>
        ))}
      </Select>
      {msg?.error && <Alert>{msg.error}</Alert>}
      {msg?.ok && <p className="text-xs text-ok">{msg.ok}</p>}
    </div>
  );
}

const KIND: Record<string, string> = { send: 'резюме', phonecall: 'відкрив телефон', messenger: 'чат' };

export function DiagnoseButton({ id }: { id: string }) {
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<(FormState & { rows?: DiagnoseRow[]; probe?: ProbeStep[] }) | null>(null);
  return (
    <div className="w-full space-y-2">
      <Button variant="ghost" type="button" disabled={busy} onClick={() => start(async () => setMsg(await diagnoseJobBoard(id)))}>
        {busy ? 'Перевіряємо…' : 'Перевірити, що бачить CRM'}
      </Button>
      <Msg s={msg} />
      {msg?.probe && msg.probe.length > 0 && (
        <div className="overflow-x-auto">
          <p className="mb-1 text-xs font-semibold">Звідки Work.ua віддає відгуки:</p>
          <table className="w-full text-xs">
            <tbody>
              {msg.probe.map((p, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="py-1 pr-3">{p.label}</td>
                  <td className={`py-1 pr-3 ${p.ok ? '' : 'font-semibold text-danger'}`}>{p.info}</td>
                  <td className="py-1 text-ink-soft whitespace-nowrap">{(p.ms / 1000).toFixed(1)} с</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {msg?.rows && msg.rows.length > 0 && (
        <div className="overflow-x-auto">
          <p className="mb-1 text-xs font-semibold">Останні відгуки, які Work.ua віддає цьому входу:</p>
          <table className="w-full text-xs">
            <thead className="text-left text-ink-soft">
              <tr>
                <th className="py-1 pr-3">Дата</th>
                <th className="py-1 pr-3">Кандидат на Work.ua</th>
                <th className="py-1 pr-3">Вид</th>
                <th className="py-1 pr-3">Вакансія Work.ua</th>
                <th className="py-1">У CRM</th>
              </tr>
            </thead>
            <tbody>
              {msg.rows.map((r, i) => (
                <tr key={i} className="border-t border-line">
                  <td className="py-1 pr-3 whitespace-nowrap">{r.date ? new Date(r.date).toLocaleString('uk-UA', { dateStyle: 'short', timeStyle: 'short' }) : '—'}</td>
                  <td className="py-1 pr-3">{r.fio || 'конфіденційне'}</td>
                  <td className="py-1 pr-3">{KIND[r.kind] ?? r.kind}</td>
                  <td className="py-1 pr-3">{r.vacancy ?? (r.jobId ? `№${r.jobId}` : '—')}</td>
                  <td className="py-1">
                    {!r.inCrm ? (
                      <span className="font-semibold text-danger">ще ні</span>
                    ) : r.candidateId ? (
                      <a className="underline" href={`/candidates/${r.candidateId}`}>
                        так{r.candidateName && r.candidateName !== r.fio ? ` — у картці «${r.candidateName}»` : ''}
                      </a>
                    ) : (
                      'так'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
