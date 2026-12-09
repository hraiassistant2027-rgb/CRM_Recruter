'use client';
import { useActionState, useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { createTask, updateTask } from '@/app/(app)/tasks/actions';
import { initialFormState } from '@/lib/form-state';
import { REMIND_OPTIONS, TASKS_CHANGED, type Task } from '@/lib/tasks';
import { dateToKyiv } from '@/lib/time';
import { Alert, Button, Input, Select } from '@/components/ui';
import { SubmitButton } from '@/components/submit-button';

// Мінімальні типи Web Speech API (у стандартних типах TypeScript їх немає)
type SpeechResult = { isFinal: boolean; 0: { transcript: string } };
type SpeechEvent = { resultIndex: number; results: ArrayLike<SpeechResult> };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const MIC_ERRORS: Record<string, string> = {
  'not-allowed': 'Браузер не дав доступ до мікрофона. Дозвольте мікрофон для цього сайту (значок замка біля адреси).',
  'service-not-allowed': 'Браузер не дав доступ до мікрофона. Дозвольте мікрофон для цього сайту (значок замка біля адреси).',
  'audio-capture': 'Мікрофон не знайдено. Перевірте, що він підключений.',
  network: 'Немає з’єднання з сервісом розпізнавання мовлення. Перевірте інтернет.',
};

// Поле задачі з голосовим введенням (диктування українською)
function VoiceTextarea({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [supported, setSupported] = useState(true);
  const [listening, setListening] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const base = useRef('');
  const latest = useRef(value);
  latest.current = value;

  useEffect(() => {
    setSupported(!!recognitionCtor());
    return () => rec.current?.stop();
  }, []);

  // Android Chrome у безперервному режимі повторює фрази і часто не завершує запис після «стоп»,
  // тому на телефоні — одна фраза (запис зупиняється сам після паузи) і текст збирається з усіх результатів наново
  const mobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  const finish = () => {
    setListening(false);
    onChange(latest.current.trim());
  };

  const stop = () => {
    const r = rec.current;
    finish();
    if (!r) return;
    try {
      r.stop();
    } catch {
      /* уже зупинено */
    }
    // Якщо браузер не завершив запис сам — обриваємо
    setTimeout(() => {
      if (rec.current === r) {
        try {
          r.abort();
        } catch {
          /* уже зупинено */
        }
        rec.current = null;
      }
    }, 1500);
  };

  const start = () => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    setMicError(null);
    const r = new Ctor();
    r.lang = 'uk-UA';
    r.continuous = !mobile;
    r.interimResults = true;
    const prefix = latest.current.trim();
    base.current = prefix ? `${prefix} ` : '';
    r.onresult = (e) => {
      let finalText = '';
      let interim = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += `${res[0].transcript.trim()} `;
        else interim = res[0].transcript;
      }
      const text = `${base.current}${finalText}${interim}`.replace(/\s+/g, ' ');
      onChange(text.charAt(0).toUpperCase() + text.slice(1));
    };
    r.onerror = (e) => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') setMicError(MIC_ERRORS[e.error] ?? 'Не вдалося розпізнати мовлення. Спробуйте ще раз.');
      if (e.error === 'no-speech' && mobile) setMicError('Не почули жодного слова. Натисніть мікрофон і говоріть одразу.');
    };
    r.onend = () => {
      if (rec.current === r) rec.current = null;
      finish();
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      rec.current = null;
      setMicError('Не вдалося увімкнути мікрофон. Спробуйте ще раз.');
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="relative">
        <textarea
          name="body"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          rows={3}
          maxLength={2000}
          required
          placeholder={supported ? 'Напишіть задачу або натисніть мікрофон і продиктуйте…' : 'Напишіть задачу…'}
          className={`block w-full resize-y rounded-xl border bg-field px-3.5 py-2.5 pr-14 text-sm text-ink placeholder:text-ink-soft/70 focus:border-accent-strong focus:bg-white focus:outline-none focus:ring-4 focus:ring-accent/15 ${listening ? 'border-danger' : 'border-field-line'}`}
        />
        {supported && (
          <button
            type="button"
            onClick={() => (listening ? stop() : start())}
            title={listening ? 'Зупинити запис' : 'Продиктувати голосом'}
            aria-label={listening ? 'Зупинити запис' : 'Продиктувати голосом'}
            className={`absolute right-2 top-2 rounded-full p-2.5 ${listening ? 'animate-pulse bg-danger text-[#fff]' : 'bg-accent-soft text-accent-strong hover:bg-accent hover:text-on-accent'}`}
          >
            {listening ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
        )}
      </div>
      {listening && <p className="text-xs font-medium text-danger">● Слухаю… Говоріть українською. {mobile ? 'Запис зупиниться сам після паузи.' : 'Натисніть ■, коли закінчите.'}</p>}
      {micError && <p className="text-xs text-danger">{micError}</p>}
      {!supported && <p className="text-xs text-ink-soft">Голосове введення працює в Google Chrome та Microsoft Edge.</p>}
    </div>
  );
}

// Форма нової задачі або редагування наявної
export function TaskForm({ task, onDone }: { task?: Task; onDone?: () => void }) {
  const [state, action] = useActionState(task ? updateTask : createTask, initialFormState);
  const initial = task?.due_at ? dateToKyiv(task.due_at) : null;
  const [body, setBody] = useState(task?.body ?? '');
  const [date, setDate] = useState(task?.due_date ?? '');
  const [time, setTime] = useState(initial?.time ?? '');
  const [remind, setRemind] = useState(task ? (task.remind_before_min === null ? '' : String(task.remind_before_min)) : '15');

  useEffect(() => {
    if (!state.ok) return;
    window.dispatchEvent(new Event(TASKS_CHANGED));
    if (task) onDone?.();
    else {
      setBody('');
      setDate('');
      setTime('');
      setRemind('15');
    }
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = dateToKyiv(new Date()).date;
  return (
    <form action={action} className="space-y-3">
      {task && <input type="hidden" name="id" value={task.id} />}
      <VoiceTextarea value={body} onChange={setBody} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs text-ink-soft">
          Дата (необов’язково)
          <Input type="date" name="date" value={date} min={task ? undefined : today} onChange={(e) => setDate(e.target.value)} className="mt-1 w-40" />
        </label>
        <label className="text-xs text-ink-soft">
          Час
          <Input type="time" name="time" value={time} step={300} disabled={!date} onChange={(e) => setTime(e.target.value)} className="mt-1 w-32" />
        </label>
        <label className="text-xs text-ink-soft">
          Нагадування
          <Select name="remind" value={remind} disabled={!date} onChange={(e) => setRemind(e.target.value)} className="mt-1 w-48">
            {REMIND_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </label>
        <div className="flex gap-2">
          <SubmitButton pendingText="Зберігаю…">{task ? 'Зберегти' : 'Додати задачу'}</SubmitButton>
          {task && (
            <Button type="button" variant="ghost" onClick={onDone}>
              Скасувати
            </Button>
          )}
        </div>
      </div>
      {/* Вимкнені поля не надсилаються формою — передаємо порожні значення явно */}
      {!date && (
        <>
          <input type="hidden" name="time" value="" />
          <input type="hidden" name="remind" value="" />
        </>
      )}
      {date && !time && remind !== '' && (
        <p className="text-xs text-ink-soft">Без часу нагадаю о 9:00 {remind === '1440' ? 'напередодні' : 'у день задачі'}.</p>
      )}
      {state.error && <Alert>{state.error}</Alert>}
    </form>
  );
}
