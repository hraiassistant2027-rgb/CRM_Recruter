'use client';
import { useMemo, useState, useTransition } from 'react';
import { Paperclip } from 'lucide-react';
import { sendClientReport } from '@/app/(app)/vacancies/client-report-actions';
import { Alert, Button, Field, Input } from '@/components/ui';
import { textToHtml } from '@/lib/email';
import { clientReportBody, clientReportSubject, type ClientReportStats } from '@/lib/client-report';
import type { ReportCandidate } from '@/lib/client-report-load';

// «Звіт замовнику»: 1) відмітити кандидатів, чиї резюме піти вкладенням; 2) лист складається
// з воронки, його можна виправити; 3) перегляд і надсилання з Gmail рекрутера.
export function ClientReportComposer({
  vacancyId,
  vacancyTitle,
  dateLabel,
  fromEmail,
  stats,
  candidates,
  defaultTo,
  savedTo,
  recruiterName,
  recruiterPhone,
}: {
  vacancyId: string;
  vacancyTitle: string;
  dateLabel: string;
  fromEmail: string;
  stats: ClientReportStats;
  candidates: ReportCandidate[];
  defaultTo: string;
  savedTo: string;
  recruiterName: string;
  recruiterPhone: string;
}) {
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(stats.suggested.filter((id) => candidates.some((c) => c.application_id === id && c.document))),
  );
  const [withNotes, setWithNotes] = useState(false);
  const [to, setTo] = useState(defaultTo);
  const [saveAddress, setSaveAddress] = useState(true);
  const [subject, setSubject] = useState(() => clientReportSubject(vacancyTitle, dateLabel));
  const [body, setBody] = useState('');
  const [step, setStep] = useState<'pick' | 'edit' | 'preview'>('pick');
  const [message, setMessage] = useState<{ error?: string; ok?: string } | null>(null);
  const [sending, startSending] = useTransition();
  const pickedFiles = useMemo(() => candidates.filter((c) => picked.has(c.application_id) && c.document), [candidates, picked]);

  const toggle = (id: string) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const compose = () => {
    setBody(clientReportBody({ vacancyTitle, dateLabel, stats, attachedCount: pickedFiles.length, recruiterName, recruiterPhone }));
    setMessage(null);
    setStep('edit');
  };

  if (message?.ok) return <Alert kind="success">{message.ok}</Alert>;

  const rejected = stats.rejectedByCompany.count + stats.withdrew.count;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <Stat label="Прозвонено" value={stats.called} />
        <Stat label="Відмов" value={rejected} />
        <Stat label="На зустріч" value={stats.meetings.length} />
        <Stat label="Ще в роботі" value={stats.inWork} />
      </div>

      {step === 'pick' && (
        <>
          <div>
            <h3 className="mb-1 font-semibold">Резюме у вкладенні</h3>
            <p className="mb-2 text-xs text-ink-soft">
              Відмітьте кандидатів, чиї резюме отримає замовник. Запрошених на зустріч і тих, хто вже на етапі співбесіди з керівником, відмічено одразу.
            </p>
            {candidates.length === 0 ? (
              <p className="text-sm text-ink-soft">У вакансії немає кандидатів у процесі.</p>
            ) : (
              <ul className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line">
                {candidates.map((c) => (
                  <li key={c.application_id}>
                    <label className={`flex items-center gap-3 px-3 py-2 text-sm ${c.document ? 'cursor-pointer hover:bg-surface' : 'opacity-60'}`}>
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-[var(--color-accent-strong)]"
                        checked={picked.has(c.application_id)}
                        disabled={!c.document}
                        onChange={() => toggle(c.application_id)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{c.full_name}</span>
                        <span className="block text-xs text-ink-soft">{c.stage_name}</span>
                      </span>
                      <span className="shrink-0 text-xs text-ink-soft">{c.document ? 'є резюме' : 'немає резюме'}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--color-accent-strong)]" checked={withNotes} onChange={(e) => setWithNotes(e.target.checked)} />
            <span>
              Резюме з нотатками
              <span className="block text-xs text-ink-soft">У кінець файлу додається історія кандидата і ваші нотатки — їх побачить замовник. Без галочки йде оригінал резюме.</span>
            </span>
          </label>
          <Button type="button" onClick={compose}>
            Скласти лист{pickedFiles.length ? ` (резюме: ${pickedFiles.length})` : ''}
          </Button>
        </>
      )}

      {step === 'edit' && (
        <>
          <p className="text-xs text-ink-soft">
            Від: <strong>{fromEmail}</strong>
          </p>
          <Field label="Кому (email замовника)" htmlFor="report-to" hint="Можна кілька адрес через кому">
            <Input id="report-to" type="text" inputMode="email" autoComplete="email" placeholder="zamovnyk@example.com" value={to} onChange={(e) => setTo(e.target.value)} />
          </Field>
          {to.trim() && to.trim() !== savedTo.trim() && (
            <label className="-mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4 accent-[var(--color-accent-strong)]" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
              Запам&apos;ятати цю адресу у вакансії
            </label>
          )}
          <Field label="Тема" htmlFor="report-subject">
            <Input id="report-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field label="Текст листа" htmlFor="report-body" hint="CRM склала його з воронки — виправте, якщо потрібно. Порожній рядок — новий абзац.">
            <textarea
              id="report-body"
              rows={16}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              className="block w-full rounded-xl border border-field-line bg-field px-3.5 py-2.5 text-sm focus:border-accent-strong focus:outline-none focus:bg-white focus:ring-4 focus:ring-accent/15"
            />
          </Field>
          <Attachments files={pickedFiles} withNotes={withNotes} />
          {message?.error && <Alert>{message.error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!to.trim() || !subject.trim() || !body.trim()} onClick={() => setStep('preview')}>
              Переглянути перед надсиланням
            </Button>
            <Button type="button" variant="secondary" onClick={() => setStep('pick')}>
              ← Змінити вибір резюме
            </Button>
          </div>
        </>
      )}

      {step === 'preview' && (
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
            <div className="px-4 py-3 text-sm [&_p]:mb-3" dangerouslySetInnerHTML={{ __html: textToHtml(body) }} />
            {pickedFiles.length > 0 && (
              <div className="border-t border-line px-4 py-3">
                <Attachments files={pickedFiles} withNotes={withNotes} />
              </div>
            )}
          </div>
          {message?.error && <Alert>{message.error}</Alert>}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={sending}
              onClick={() =>
                startSending(async () => {
                  setMessage(
                    await sendClientReport({
                      vacancyId,
                      to,
                      subject,
                      body,
                      applicationIds: pickedFiles.map((c) => c.application_id),
                      withNotes,
                      saveAddress: saveAddress && to.trim() !== savedTo.trim(),
                    }),
                  );
                })
              }
            >
              {sending ? 'Надсилаємо…' : 'Надіслати замовнику'}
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

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-surface px-3 py-2">
      <div className="text-xs text-ink-soft">{label}</div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
    </div>
  );
}

function Attachments({ files, withNotes }: { files: ReportCandidate[]; withNotes: boolean }) {
  if (!files.length) return <p className="text-xs text-ink-soft">Без вкладень.</p>;
  return (
    <div className="text-sm">
      <div className="mb-1 flex items-center gap-1.5 font-medium">
        <Paperclip className="h-4 w-4" aria-hidden /> Вкладення ({files.length}){withNotes ? ' — резюме з нотатками' : ''}
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {files.map((f) => (
          <li key={f.application_id} className="rounded-lg bg-surface px-2 py-1 text-xs">
            {f.full_name}
          </li>
        ))}
      </ul>
    </div>
  );
}
