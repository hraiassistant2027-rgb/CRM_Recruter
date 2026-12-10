'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2, Mic, Phone, Send, Square, Volume2, VolumeX, X } from 'lucide-react';
import { interpretCommand, learnCommand, runAssistantStep } from '@/app/(app)/assistant-actions';
import { ASSISTANT_NAME, SERVER_STEPS, afterWakeWord, isRiskyLabel, type Plan, type Step } from '@/lib/assistant/plan';
import { clickElement, collectPage, elementLabel, fillElement, findElement, scrollPage } from '@/lib/assistant/dom';
import { TASKS_CHANGED } from '@/lib/tasks';
import { KIRA_STILL, KiraFace } from '@/components/kira-face';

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
  'service-not-allowed': 'Браузер не дав доступ до мікрофона. Дозвольте мікрофон для цього сайту.',
  'audio-capture': 'Мікрофон не знайдено. Перевірте, що він підключений.',
  network: 'Немає з’єднання з сервісом розпізнавання мовлення. Перевірте інтернет.',
};

const EXAMPLES = ['Знайди Мельник Анжелу', 'Створи задачу передзвонити Іванову завтра о 10', 'Перемісти її на співбесіду', 'Відкрий календар', 'Запам’ятай: закупівельник — це вакансія Менеджер з закупівель'];

const YES = /^(так|да|ага|звісно|підтверджую|підтвердити|підтверди|підтверджено|давай|роби|окей|ok|yes)(?=$|[\s,.!])/i;
const NO = /^(ні|нет|не треба|не потрібно|скасуй|скасувати|відміна|стоп|no)(?=$|[\s,.!])/i;

type Status = 'idle' | 'listening' | 'thinking' | 'working';
type Pending = { command: string; plan: Plan; source: string; question: string; rounds: number; done: string[]; executed: Step[] };
type Result = { label: string; sub?: string; href: string };

const MUTE_KEY = 'kt_kira_mute';
const WAKE_KEY = 'kt_kira_wake';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Озвучити відповідь. onDone — коли договорила (щоб знову слухати «Кіра» і не почути саму себе)
function speak(text: string, muted: boolean, onDone?: () => void) {
  if (muted || !text || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    onDone?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'uk-UA';
    const voice = window.speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('uk'));
    if (voice) u.voice = voice;
    u.rate = 1.05;
    let done = false;
    const finish = () => {
      if (!done) {
        done = true;
        onDone?.();
      }
    };
    u.onend = finish;
    u.onerror = finish;
    setTimeout(finish, Math.min(15000, 1500 + text.length * 90));
    window.speechSynthesis.speak(u);
  } catch {
    onDone?.();
  }
}

// Короткий сигнал «слухаю» після слова «Кіра»
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.18);
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.2);
    o.onended = () => void ctx.close();
  } catch {
    /* без звуку */
  }
}


function describeStep(s: Step): string {
  switch (s.type) {
    case 'navigate': return `відкрито ${s.href}`;
    case 'click': return `натиснуто «${s.label ?? s.ref}»`;
    case 'fill': return `введено «${s.text}» у «${s.label ?? s.ref}»`;
    case 'search': return `пошук «${s.query}»`;
    default: return s.type;
  }
}

export function VoiceAssistant({ menu }: { menu: { label: string; href: string }[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [dial, setDial] = useState<{ phone: string; name: string } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState('');
  const [muted, setMuted] = useState(false);
  const [micOk, setMicOk] = useState(true);
  const [wakeOn, setWakeOn] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  // Скільки команд KIRA прийняла — щоразу один раз підморгує
  const [winks, setWinks] = useState(0);
  const [visible, setVisible] = useState(true);
  const rec = useRef<Recognition | null>(null);
  const wakeRec = useRef<Recognition | null>(null);
  const viaVoice = useRef(false);
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    setMicOk(!!recognitionCtor());
    setMuted(localStorage.getItem(MUTE_KEY) === '1');
    setWakeOn(!!recognitionCtor() && localStorage.getItem(WAKE_KEY) === '1');
    const onVis = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    // Голоси для озвучення завантажуються асинхронно
    if ('speechSynthesis' in window) window.speechSynthesis.getVoices();
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const say = useCallback((text: string) => {
    setReply(text);
    if (text) {
      setSpeaking(true);
      speak(text, mutedRef.current, () => setSpeaking(false));
    }
  }, []);

  const fail = useCallback((text: string) => {
    setError(text);
    setStatus('idle');
    {
      setSpeaking(true);
      speak(text, mutedRef.current, () => setSpeaking(false));
    }
  }, []);

  // Після переходу чекаємо, поки нова сторінка з'явиться
  const waitForPath = async (href: string) => {
    const target = href.split('?')[0].replace(/\/$/, '') || '/';
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      const now = location.pathname.replace(/\/$/, '') || '/';
      if (now === target) break;
    }
    await sleep(500);
  };

  // Виконати план крок за кроком. Повертає false, якщо сталася помилка.
  const execute = useCallback(
    async (command: string, plan: Plan, source: string, rounds: number, done: string[], executed: Step[]): Promise<void> => {
      setStatus('working');
      let spoken = plan.say;
      const facts: string[] = [];
      let refresh = false;
      for (let i = 0; i < plan.steps.length; i++) {
        const step = plan.steps[i];
        if (SERVER_STEPS.has(step.type)) {
          const r = await runAssistantStep(step, `${location.pathname}${location.search}`);
          if (r.error) return fail(r.error);
          // Етап з листом кандидату: питаємо «Підтвердити» і продовжуємо з цього ж кроку
          if (r.needConfirm && step.type === 'move_stage') {
            const rest: Plan = { ...plan, confirm: null, steps: [{ ...step, confirmed: true }, ...plan.steps.slice(i + 1)] };
            if (refresh) router.refresh();
            setPending({ command, plan: rest, source, question: r.needConfirm, rounds, done, executed });
            setStatus('idle');
            say(r.needConfirm);
            if (viaVoice.current) setTimeout(() => startListening(true), 2600);
            return;
          }
          if (r.dial) {
            setDial(r.dial);
            // На телефоні відкривається набір номера; якщо браузер не дозволить — лишається кнопка «Подзвонити»
            try {
              window.location.href = `tel:${r.dial.phone}`;
            } catch {
              /* кнопка нижче */
            }
          }
          if (r.say) facts.push(r.say);
          if (r.results?.length) setResults(r.results);
          if (r.navigate) {
            router.push(r.navigate);
            await waitForPath(r.navigate);
          }
          if (step.type === 'create_task') window.dispatchEvent(new Event(TASKS_CHANGED));
          if (step.type !== 'search' && step.type !== 'remember') refresh = true;
        } else if (step.type === 'navigate') {
          router.push(step.href);
          await waitForPath(step.href);
        } else if (step.type === 'back') {
          router.back();
          await sleep(700);
        } else if (step.type === 'scroll') {
          scrollPage(step.dir);
        } else if (step.type === 'say') {
          spoken = step.text;
        } else if (step.type === 'click') {
          const el = findElement(step.ref, step.label);
          if (!el) return fail(`Не знайшла на екрані «${step.label ?? step.ref}».`);
          clickElement(el);
          await sleep(450);
        } else if (step.type === 'fill') {
          const el = findElement(step.ref, step.label);
          if (!el) return fail(`Не знайшла поле «${step.label ?? step.ref}».`);
          const err = fillElement(el, step.text, !!step.submit);
          if (err) return fail(err);
          await sleep(step.submit ? 600 : 150);
        }
        executed.push(step.type === 'click' || step.type === 'fill' ? { ...step, label: step.label ?? elementLabelSafe(step.ref) } : step);
        done.push(describeStep(step));
      }
      if (refresh) router.refresh();

      // Потрібна кнопка на іншій сторінці: дивимось на нову сторінку і продовжуємо (до 3 разів)
      if (plan.continue && rounds < 3) {
        setStatus('thinking');
        const next = await interpretCommand(command, collectPage(menu), done);
        if (next.error || !next.plan) return fail(next.error ?? 'Не вдалося продовжити.');
        return proceed(command, next.plan, next.source ?? 'ai', rounds + 1, done, executed);
      }

      setStatus('idle');
      // Факти від сервера («Додала…», «Співбесіда на 10.12…») точніші за загальне «Готово»
      if (facts.length) spoken = facts.join(' ');
      say(spoken || (executed.length ? 'Готово' : ''));
      if (executed.length) void learnCommand(command, executed, spoken);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [menu, router, say, fail],
  );

  // Перед виконанням — підтвердження для небезпечних дій
  const proceed = useCallback(
    async (command: string, plan: Plan, source: string, rounds: number, done: string[], executed: Step[]): Promise<void> => {
      const risky = plan.steps.find((s) => (s.type === 'click' || s.type === 'fill') && isRiskyLabel(s.label ?? elementLabelSafe(s.ref)));
      const question = plan.confirm || (risky ? `Натиснути «${(risky as { label?: string | null }).label ?? elementLabelSafe((risky as { ref?: string | null }).ref)}»?` : '');
      if (question && plan.steps.length) {
        setPending({ command, plan, source, question, rounds, done, executed });
        setStatus('idle');
        say(question);
        if (viaVoice.current) setTimeout(() => startListening(true), 1800);
        return;
      }
      if (!plan.steps.length) {
        setStatus('idle');
        say(plan.say || 'Не зрозуміла, що зробити. Скажіть інакше.');
        return;
      }
      return execute(command, plan, source, rounds, done, executed);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [execute, say],
  );

  const run = useCallback(
    async (raw: string) => {
      const command = raw.trim();
      if (!command) return;
      setOpen(true);
      setWinks((n) => n + 1);
      setHeard(command);
      setReply('');
      setError(null);
      setResults([]);
      setDial(null);

      if (pending) {
        const p = pending;
        if (YES.test(command)) {
          setPending(null);
          return execute(p.command, p.plan, p.source, p.rounds, p.done, p.executed);
        }
        setPending(null);
        if (NO.test(command)) {
          say('Скасовано');
          return;
        }
      }

      setStatus('thinking');
      try {
        const r = await interpretCommand(command, collectPage(menu));
        if (r.error || !r.plan) return fail(r.error ?? 'Не зрозуміла команду.');
        await proceed(command, r.plan, r.source ?? 'ai', 0, [], []);
      } catch {
        fail('Щось пішло не так. Спробуйте ще раз.');
      }
    },
    [pending, menu, execute, proceed, say, fail],
  );

  const runRef = useRef(run);
  runRef.current = run;

  const stopListening = () => {
    const r = rec.current;
    if (!r) return;
    try {
      r.stop();
    } catch {
      /* уже зупинено */
    }
    setTimeout(() => {
      if (rec.current === r) {
        try {
          r.abort();
        } catch {
          /* уже зупинено */
        }
        rec.current = null;
        setStatus((s) => (s === 'listening' ? 'idle' : s));
      }
    }, 1500);
  };

  function startListening(forConfirm = false) {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setOpen(true);
      setError('Цей браузер не розпізнає мовлення. Напишіть команду в поле нижче (найкраще працює Chrome або Edge).');
      return;
    }
    if (rec.current) return stopListening();
    // Слухання «Кіра» і запис команди не можуть працювати одночасно — спершу зупиняємо чергування
    if (wakeRec.current) {
      stopWake();
      setStatus('listening');
      setTimeout(() => startRef.current(forConfirm), 300);
      return;
    }
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    setOpen(true);
    setError(null);
    if (!forConfirm) {
      setHeard('');
      setReply('');
      setResults([]);
    }
    viaVoice.current = true;
    const r = new Ctor();
    r.lang = 'uk-UA';
    r.continuous = false; // одна команда — запис зупиняється сам після паузи
    r.interimResults = true;
    let finalText = '';
    r.onresult = (e) => {
      let interim = '';
      finalText = '';
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += `${res[0].transcript} `;
        else interim += res[0].transcript;
      }
      setHeard(`${finalText}${interim}`.trim());
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech') setError(forConfirm ? null : 'Не почула жодного слова. Натисніть мікрофон і говоріть одразу.');
      else if (e.error !== 'aborted') setError(MIC_ERRORS[e.error] ?? 'Не вдалося розпізнати мовлення. Спробуйте ще раз.');
    };
    r.onend = () => {
      if (rec.current === r) rec.current = null;
      setStatus((s) => (s === 'listening' ? 'idle' : s));
      const text = finalText.trim();
      if (text) void runRef.current(text);
    };
    rec.current = r;
    try {
      r.start();
      setStatus('listening');
    } catch {
      rec.current = null;
      setError('Не вдалося увімкнути мікрофон. Спробуйте ще раз.');
    }
  }
  const startRef = useRef(startListening);
  startRef.current = startListening;

  // Alt+K — говорити з KIRA з будь-якої сторінки; Esc — закрити
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyK') {
        e.preventDefault();
        startRef.current();
      } else if (e.key === 'Escape' && open && !rec.current) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => () => rec.current?.abort(), []);

  // ---------- Чергування: KIRA слухає своє ім'я, поки вкладка CRM відкрита ----------
  function stopWake() {
    const w = wakeRec.current;
    wakeRec.current = null;
    setWakeActive(false);
    if (w) {
      w.onend = null;
      try {
        w.abort();
      } catch {
        /* уже зупинено */
      }
    }
  }

  function startWake() {
    const Ctor = recognitionCtor();
    if (!Ctor || wakeRec.current || rec.current) return;
    const w = new Ctor();
    w.lang = 'uk-UA';
    w.continuous = true;
    w.interimResults = true;
    let handled = -1;
    w.onresult = (e) => {
      wakeFails.current = 0;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        if (i <= handled) continue;
        const text = res[0].transcript.trim();
        const rest = afterWakeWord(text);
        if (rest === null) continue;
        // Почули «Кіра»: команда в тій самій фразі — виконуємо, лише ім'я — сигнал і слухаємо команду
        if (res.isFinal) {
          handled = i;
          stopWake();
          viaVoice.current = true;
          if (rest.length >= 2) void runRef.current(rest);
          else {
            chime();
            setTimeout(() => startRef.current(), 250);
          }
          return;
        }
      }
    };
    w.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setWakeOn(false);
        localStorage.setItem(WAKE_KEY, '0');
        setOpen(true);
        setError(MIC_ERRORS[e.error]);
      }
    };
    w.onend = () => {
      // Браузер сам зупиняє запис після тиші — перезапускаємо, поки чергування увімкнене
      if (wakeRec.current === w) {
        wakeRec.current = null;
        setWakeActive(false);
        wakeFails.current += 1;
        setWakeTick((t) => t + 1);
      }
    };
    wakeRec.current = w;
    try {
      w.start();
      setWakeActive(true);
    } catch {
      wakeRec.current = null;
      setWakeActive(false);
    }
  }
  const [wakeTick, setWakeTick] = useState(0);
  const wakeFails = useRef(0);

  // Слухаємо «Кіра», коли KIRA нічого не робить, не говорить і вкладка на екрані
  const wakeWanted = wakeOn && visible && status === 'idle' && !speaking && !pending;
  useEffect(() => {
    if (!wakeWanted) {
      stopWake();
      return;
    }
    // Якщо браузер раз у раз обриває запис (немає інтернету) — пробуємо рідше, до 30 секунд
    const t = setTimeout(() => startWake(), wakeTick ? Math.min(30_000, 400 * 2 ** Math.max(0, wakeFails.current - 3)) : 150);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wakeWanted, wakeTick]);

  useEffect(() => () => stopWake(), []);

  const toggleWake = () => {
    const next = !wakeOn;
    setWakeOn(next);
    localStorage.setItem(WAKE_KEY, next ? '1' : '0');
    if (!next) stopWake();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    if (next && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  };

  const busy = status === 'thinking' || status === 'working';
  const listening = status === 'listening';

  return (
    <div data-kira className="print:hidden">
      {open && (
        <div
          role="dialog"
          aria-label={ASSISTANT_NAME}
          className="fixed inset-x-3 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-[55] max-h-[60vh] overflow-y-auto rounded-2xl border border-line bg-white p-4 text-sm text-ink shadow-2xl md:inset-x-auto md:bottom-24 md:right-6 md:w-[380px]"
        >
          <div className="mb-1 flex items-center gap-2">
            <span className="font-bold tracking-wide">{ASSISTANT_NAME}</span>
            <button type="button" onClick={toggleMute} className="ml-auto rounded-lg p-1.5 text-ink-soft hover:bg-panel" aria-label={muted ? 'Увімкнути голос' : 'Вимкнути голос'} title={muted ? 'Увімкнути голос' : 'Вимкнути голос'}>
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-1.5 text-ink-soft hover:bg-panel" aria-label="Закрити">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mb-3 flex flex-col items-center gap-1">
            <KiraFace mood={listening ? 'listening' : busy ? 'thinking' : speaking ? 'speaking' : 'idle'} play={winks} />
            <span className="h-4 text-xs text-ink-soft">
              {listening ? 'Слухаю…' : status === 'thinking' ? 'Думаю…' : status === 'working' ? 'Виконую…' : speaking ? '' : ''}
            </span>
          </div>

          {heard ? (
            <p className="mb-2 text-center text-ink-soft">«{heard}»</p>
          ) : !reply && !error ? (
            <div className="mb-2 text-ink-soft">
              <p className="mb-1.5">Скажіть або напишіть, що зробити. Наприклад:</p>
              <ul className="space-y-1">
                {EXAMPLES.map((ex) => (
                  <li key={ex}>
                    <button type="button" className="text-left text-accent-strong hover:underline" onClick={() => { viaVoice.current = false; void run(ex); }}>
                      {ex}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {reply && !busy && <p className="mb-2 text-center text-base font-medium">{reply}</p>}
          {error && <p className="mb-2 text-center text-base font-medium text-ink">{error}</p>}

          {pending && (
            <div className="mb-2 flex gap-2">
              <button type="button" className="flex-1 rounded-xl bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-strong" onClick={() => { viaVoice.current = false; void run('так'); }}>
                Підтвердити
              </button>
              <button type="button" className="flex-1 rounded-xl border border-line px-3 py-2 font-semibold" onClick={() => { viaVoice.current = false; void run('ні'); }}>
                Скасувати
              </button>
            </div>
          )}

          {dial && (
            <a
              href={`tel:${dial.phone}`}
              className="mb-2 flex items-center justify-center gap-2 rounded-xl bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-strong"
            >
              <Phone className="h-4 w-4" />
              Подзвонити: {dial.name} · {dial.phone}
            </a>
          )}

          {results.length > 0 && (
            <ul className="mb-2 divide-y divide-line rounded-xl border border-line">
              {results.map((r) => (
                <li key={r.href}>
                  <Link href={r.href} className="block px-3 py-2 hover:bg-panel" onClick={() => setResults([])}>
                    <span className="font-medium">{r.label}</span>
                    {r.sub && <span className="block text-xs text-ink-soft">{r.sub}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}

          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              viaVoice.current = false;
              const t = typed;
              setTyped('');
              void run(t);
            }}
          >
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Або напишіть команду…"
              maxLength={500}
              className="min-w-0 flex-1 rounded-xl border border-field-line bg-field px-3 py-2 text-sm focus:border-accent-strong focus:bg-white focus:outline-none"
            />
            <button type="submit" disabled={busy || !typed.trim()} className="rounded-xl bg-panel px-3 text-ink disabled:opacity-50" aria-label="Виконати">
              <Send className="h-4 w-4" />
            </button>
          </form>
          {micOk && (
            <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl bg-panel px-3 py-2">
              <input type="checkbox" checked={wakeOn} onChange={toggleWake} className="mt-0.5 h-4 w-4 accent-[var(--color-accent-strong)]" />
              <span>
                <span className="font-medium">Запускати словом «Кіра»</span>
                <span className="block text-[11px] text-ink-soft">
                  Скажіть «Кіра, …» без натискання кнопки. Працює, поки вкладка CRM відкрита на екрані (Chrome або Edge). На телефоні може працювати нестабільно.
                  {wakeOn && wakeActive ? ' Зараз слухаю.' : ''}
                </span>
              </span>
            </label>
          )}
          <p className="mt-2 text-[11px] text-ink-soft">
            {micOk ? 'Alt+K — говорити з будь-якої сторінки. ' : ''}
            {ASSISTANT_NAME} запам’ятовує ваші команди, щоб наступного разу розуміти швидше. <Link href="/profile#kira" className="underline">Що я запам’ятала</Link>
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={() => (listening ? stopListening() : micOk ? startListening() : setOpen((o) => !o))}
        disabled={busy}
        aria-label={listening ? 'Зупинити запис' : `Сказати команду ${ASSISTANT_NAME}`}
        title={wakeActive ? `${ASSISTANT_NAME} слухає своє ім'я — скажіть «Кіра, …»` : `${ASSISTANT_NAME} — голосовий асистент (Alt+K)`}
        className={`kira-fab fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-3 z-[55] flex h-14 w-14 items-center justify-center rounded-full shadow-xl transition md:bottom-6 md:right-6 ${
          listening ? 'animate-pulse bg-danger text-white' : busy ? 'bg-accent text-on-accent' : 'bg-[#0b1030] p-0.5 ring-2 ring-[#6d8cff] hover:scale-105'
        } disabled:opacity-80`}
      >
        {busy ? (
          <Loader2 className="h-6 w-6 animate-spin" />
        ) : listening ? (
          <Square className="h-5 w-5" />
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={KIRA_STILL} alt="" className="h-full w-full rounded-full object-cover" width={56} height={56} />
            <span className="absolute -bottom-0.5 -left-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white bg-accent text-on-accent" aria-hidden>
              <Mic className="h-3 w-3" />
            </span>
          </>
        )}
        {wakeActive && !listening && !busy && (
          <span className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500" aria-hidden title="Слухаю «Кіра»" />
        )}
      </button>
    </div>
  );
}

function elementLabelSafe(ref: string | null | undefined): string | null {
  if (!ref || typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>(`[data-kira-ref="${CSS.escape(ref)}"]`);
  return el ? elementLabel(el) : null;
}
