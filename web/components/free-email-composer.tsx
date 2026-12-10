'use client';
import { useState, useTransition } from 'react';
import { sendFreeEmail } from '@/app/(app)/inbox/actions';
import { Alert, Button, Field, Input } from '@/components/ui';
import { textToHtml } from '@/lib/email';

// Новий лист на будь-яку адресу (не лише кандидату) — з розділу «Комунікації»
export function FreeEmailComposer({ fromEmail, signature }: { fromEmail: string; signature: string }) {
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [step, setStep] = useState<'edit' | 'preview'>('edit');
  const [message, setMessage] = useState<{ error?: string; ok?: string } | null>(null);
  const [sending, startSending] = useTransition();

  if (message?.ok) {
    return (
      <div className="space-y-3">
        <Alert kind="success">{message.ok}</Alert>
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            setMessage(null);
            setTo('');
            setSubject('');
            setBody('');
            setStep('edit');
          }}
        >
          Написати ще один лист
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-soft">
        Від: <strong>{fromEmail}</strong>
      </p>
      {step === 'edit' ? (
        <>
          <Field label="Кому" htmlFor="free-to" hint="Можна кілька адрес через кому">
            <Input id="free-to" type="text" inputMode="email" autoComplete="email" placeholder="name@example.com" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          <Field label="Тема" htmlFor="free-subject">
            <Input id="free-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field label="Текст листа" htmlFor="free-body" hint="Порожній рядок — новий абзац">
            <textarea
              id="free-body"
              rows={10}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="block w-full rounded-xl border border-field-line bg-field px-3.5 py-2.5 text-sm focus:border-accent-strong focus:outline-none focus:bg-white focus:ring-4 focus:ring-accent/15"
            />
          </Field>
          {message?.error && <Alert>{message.error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!to.trim() || !subject.trim() || !body.trim()} onClick={() => setStep('preview')}>
              Переглянути перед надсиланням
            </Button>
            {!body && (
              <Button type="button" variant="secondary" onClick={() => setBody(`Добрий день!\n\n\n\nЗ повагою,\n${signature}`)}>
                Вставити привітання і підпис
              </Button>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="rounded-lg border border-line">
            <div className="border-b border-line bg-surface px-4 py-2 text-sm">
              <div className="break-all">
                <span className="text-ink-soft">Кому: </span>
                {to}
              </div>
              <div>
                <span className="text-ink-soft">Тема: </span>
                <strong>{subject}</strong>
              </div>
            </div>
            <div className="prose-sm px-4 py-3 text-sm [&_p]:mb-3" dangerouslySetInnerHTML={{ __html: textToHtml(body) }} />
          </div>
          {message?.error && <Alert>{message.error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={sending}
              onClick={() =>
                startSending(async () => {
                  setMessage(await sendFreeEmail({ to, subject, body }));
                })
              }
            >
              {sending ? 'Надсилаємо…' : 'Надіслати'}
            </Button>
            <Button type="button" variant="secondary" disabled={sending} onClick={() => setStep('edit')}>
              ← Редагувати
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
