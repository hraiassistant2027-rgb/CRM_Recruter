'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from '@/components/link';
import { ChevronDown, ChevronUp, Loader2, Mic, Minus, Phone, Send, Volume2, VolumeX, X } from 'lucide-react';
import { interpretCommand, learnCommand, runAssistantStep } from '@/app/(app)/assistant-actions';
import { ASSISTANT_NAME, SERVER_STEPS, afterWakeWord, isRiskyLabel, type Plan, type Step } from '@/lib/assistant/plan';
import { clickElement, collectPage, elementLabel, fillElement, fillEmailDraft, findElement, highlightElement, missingText, scrollPage, submitActiveForm, watchUser } from '@/lib/assistant/dom';
import { TASKS_CHANGED } from '@/lib/tasks';
import { prepareSpeech } from '@/lib/assistant/speech';
import { KiraFace } from '@/components/kira-face';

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
const COMPACT_KEY = 'kt_kira_compact';
const MINI_KEY = 'kt_kira_mini'; // розмова без вікна — лише іконка в куточку
const BRIEF_KEY = 'kt_kira_brief'; // голосом лише «Готово», подробиці — текстом
// «ОК» (або «дякую, все») завершує розмову
const END = /^(ок|окей|о кей|оукей|ok|okay|все|усе|дякую|дякую все|спасибі|бувай|до побачення|на сьогодні все|спи|засинай)$/i;
// «Дякую, Кіра» теж присипляє: ім'я і розділові знаки не враховуємо
function isEnd(text: string): boolean {
  const t = text.toLowerCase().replace(/[.,!?;:]/g, ' ').replace(/(^|\s)(кіра|кира|kira|кіро|кіру)(?=\s|$)/g, ' ').replace(/\s+/g, ' ').trim();
  return END.test(t);
}
// Фраза явно не закінчена («перемісти у вакансію наступних кандидатів…») — чекаємо продовження довше
const UNFINISHED = /(наступн\S*|таких|такі|такого|кандидат(ів|ам|и)|список|перелік|до|в|у|на|і|й|та|для|з|із|про|що|які|кого|кому|а також|ще)$/i;
const BRIEF_ON = /^(відповідай|говори|кажи)\s+(коротко|коротше|стисло)/i;
const BRIEF_OFF = /^(відповідай|говори|кажи|розповідай)\s+(повністю|детально|докладно)/i;
const IS_MOBILE = () => typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const VOICE_KEY = 'kt_kira_voice';
const HINTS_KEY = 'kt_kira_hints'; // '0' — не підказувати голосом незаповнені поля

// Українські голоси браузера, найкращі — першими. Браузер може віддати список у різному порядку
// або спершу «синтетичний» локальний голос — тому не беремо перший-ліпший.
function ukVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const score = (v: SpeechSynthesisVoice) => {
    const n = v.name.toLowerCase();
    let sc = 0;
    if (/natural|neural|online|premium|enhanced|wavenet/.test(n)) sc += 6; // «живі» голоси (Edge, Chrome, Apple)
    if (/google/.test(n)) sc += 4;
    if (!v.localService) sc += 2;
    if (/polina|поліна|lesya|леся|natalia|наталія|female|жін/.test(n)) sc += 1;
    if (/espeak|robot|compact/.test(n)) sc -= 8;
    if (v.lang.toLowerCase() === 'uk-ua') sc += 1;
    return sc;
  };
  return window.speechSynthesis
    .getVoices()
    .filter((v) => v.lang.toLowerCase().startsWith('uk'))
    .sort((a, b) => score(b) - score(a));
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  const list = ukVoices();
  const chosen = typeof localStorage !== 'undefined' ? localStorage.getItem(VOICE_KEY) : null;
  return (chosen && list.find((v) => v.voiceURI === chosen)) || list[0];
}

// Хмарний український голос (якщо на сервері є ключ) — надійніший за браузерний:
// у Chrome на Windows українського голосу часто немає, і текст читає англійський голос
let cloudTts = false;
let cloudAudio: HTMLAudioElement | null = null;
let cloudError = '';
const CLOUD = 'cloud';

// Повідомити панель, яким голосом KIRA щойно говорила (і чому не хмарним, якщо він не спрацював)
function reportVoice(kind: 'cloud' | 'browser', detail = '') {
  window.dispatchEvent(new CustomEvent('kira-voice', { detail: { kind, detail } }));
}

function stopSpeech() {
  try {
    window.speechSynthesis?.cancel();
  } catch {}
  if (cloudAudio) {
    cloudAudio.pause();
    cloudAudio = null;
  }
}

function useCloud(): boolean {
  if (!cloudTts) return false;
  const chosen = typeof localStorage !== 'undefined' ? localStorage.getItem(VOICE_KEY) : null;
  return !chosen || chosen === CLOUD;
}

// Браузерний голос
function speakBrowser(text: string, finish: () => void) {
  if (!('speechSynthesis' in window)) return finish();
  const u = new SpeechSynthesisUtterance(prepareSpeech(text));
  u.lang = 'uk-UA';
  const voice = pickVoice();
  if (voice) u.voice = voice;
  u.rate = 1.05;
  u.onend = finish;
  u.onerror = finish;
  reportVoice('browser', voice ? voice.name : '');
  window.speechSynthesis.speak(u);
}

// Озвучити відповідь. onDone — коли договорила (щоб знову слухати «Кіра» і не почути саму себе)
function speak(text: string, muted: boolean, onDone?: () => void) {
  if (muted || !text || typeof window === 'undefined') {
    onDone?.();
    return;
  }
  let done = false;
  const finish = () => {
    if (!done) {
      done = true;
      onDone?.();
    }
  };
  try {
    stopSpeech();
    // Запасний таймер — якщо браузер не повідомив про кінець. Не раніше, ніж вона справді договорить,
    // інакше мікрофон увімкнеться посеред фрази і телефон перемкне звук у «режим дзвінка»
    setTimeout(finish, Math.min(30000, 4000 + text.length * 110));
    if (!useCloud()) return speakBrowser(text, finish);
    const audio = new Audio();
    cloudAudio = audio;
    let fellBack = false;
    const fallback = (err?: unknown) => {
      if (fellBack || done || cloudAudio !== audio) return;
      cloudError = err instanceof Error ? err.message : 'не вдалося відтворити звук';
      fellBack = true;
      cloudAudio = null;
      speakBrowser(text, finish);
      reportVoice('browser', `${pickVoice()?.name ?? ''}|${cloudError}`);
    };
    fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
      .then(async (r) => {
        if (r.ok) return r.blob();
        const j = (await r.json().catch(() => null)) as { error?: string } | null;
        throw new Error(j?.error || `помилка сервера ${r.status}`);
      })
      .then((blob) => {
        if (cloudAudio !== audio) return; // вже почали іншу фразу
        const url = URL.createObjectURL(blob);
        audio.src = url;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          finish();
        };
        audio.onerror = () => fallback();
        cloudError = '';
        reportVoice('cloud');
        return audio.play();
      })
      .catch((e) => fallback(e));
  } catch {
    finish();
  }
}

// Короткий сигнал «слухаю» після слова «Кіра»; down — «засинаю»
function chime(down = false) {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(down ? 660 : 880, ctx.currentTime);
    if (down) o.frequency.exponentialRampToValueAtTime(440, ctx.currentTime + 0.18);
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
    case 'submit_form': return 'збережено форму';
    case 'point': return `показано «${s.label ?? ''}»`;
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
  const [session, setSession] = useState(false);
  const [compact, setCompact] = useState(false);
  const [mini, setMini] = useState(false);
  const [brief, setBrief] = useState(false);
  const [voices, setVoices] = useState<{ uri: string; name: string }[]>([]);
  const [cloudOn, setCloudOn] = useState(false);
  const [voicesLoaded, setVoicesLoaded] = useState(false);
  const [voiceInfo, setVoiceInfo] = useState<{ kind: 'cloud' | 'browser'; name: string; error: string } | null>(null);
  const [voiceUri, setVoiceUri] = useState('');
  const miniRef = useRef(false);
  miniRef.current = mini;
  const briefRef = useRef(false);
  briefRef.current = brief;
  // Незакінчена команда, на яку KIRA перепитала: наступні слова — її продовження
  const followUp = useRef('');
  const [history, setHistory] = useState<{ q: string; a: string }[]>([]);
  const [earTick, setEarTick] = useState(0);
  const ear = useRef<Recognition | null>(null);
  const mode = useRef<'wake' | 'session'>('wake');
  const sessionRef = useRef(false);
  const carry = useRef(''); // початок фрази з попереднього запису (телефон перезапускає запис після пауз)
  const current = useRef('');
  const submitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpeech = useRef(0);
  const earFails = useRef(0);
  const pendingRef = useRef<Pending | null>(null);
  const busyRef = useRef(false);
  const speakingRef = useRef(false);
  const lastQA = useRef({ q: '', a: '' });
  const pathRef = useRef(pathname);
  pathRef.current = pathname;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    setMicOk(!!recognitionCtor());
    setMuted(localStorage.getItem(MUTE_KEY) === '1');
    setWakeOn(!!recognitionCtor() && localStorage.getItem(WAKE_KEY) === '1');
    setCompact(localStorage.getItem(COMPACT_KEY) === '1');
    setMini(localStorage.getItem(MINI_KEY) === '1');
    setBrief(localStorage.getItem(BRIEF_KEY) === '1');
    const onVis = () => setVisible(document.visibilityState === 'visible');
    document.addEventListener('visibilitychange', onVis);
    // Голоси для озвучення завантажуються асинхронно — оновлюємо список, коли браузер їх віддасть
    const loadVoices = () => setVoices(ukVoices().map((v) => ({ uri: v.voiceURI, name: v.name })));
    // Чи є на сервері хмарний український голос
    fetch('/api/tts')
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { enabled?: boolean } | null) => {
        cloudTts = !!j?.enabled;
        setCloudOn(cloudTts);
      })
      .catch(() => {});
    const onVoice = (e: Event) => {
      const d = (e as CustomEvent<{ kind: 'cloud' | 'browser'; detail: string }>).detail;
      const [name, error = ''] = d.detail.split('|');
      setVoiceInfo({ kind: d.kind, name, error });
    };
    window.addEventListener('kira-voice', onVoice);
    // Браузер віддає голоси із запізненням — підказку «немає українського голосу» показуємо не одразу
    const loadedTimer = setTimeout(() => setVoicesLoaded(true), 2500);
    setVoiceUri(localStorage.getItem(VOICE_KEY) ?? '');
    if ('speechSynthesis' in window) {
      loadVoices();
      window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      clearTimeout(loadedTimer);
      window.removeEventListener('kira-voice', onVoice);
      if ('speechSynthesis' in window) window.speechSynthesis.removeEventListener?.('voiceschanged', loadVoices);
    };
  }, []);

  // Працюєте мишкою і натиснули «Зберегти» з порожніми обов'язковими полями — KIRA називає їх голосом
  const [hints, setHints] = useState(true);
  const hintsRef = useRef(true);
  hintsRef.current = hints;
  useEffect(() => {
    setHints(localStorage.getItem(HINTS_KEY) !== '0');
    return watchUser(
      (names) => {
        if (!hintsRef.current) return;
        setReply(missingText(names));
        setSpeaking(true);
        speak(missingText(names), mutedRef.current, () => setSpeaking(false));
      },
      (text) => {
        if (!hintsRef.current) return;
        setSpeaking(true);
        speak(text, mutedRef.current, () => setSpeaking(false));
      },
    );
  }, []);

  // success — задачу виконано: у режимі «коротко» голосом лише «Готово», подробиці — текстом
  const say = useCallback((text: string, success = false) => {
    setReply(text);
    lastQA.current.a = text;
    if (text) {
      setSpeaking(true);
      speak(success && briefRef.current ? 'Готово' : text, mutedRef.current, () => setSpeaking(false));
    }
  }, []);

  // Вікно відкривається, лише якщо його не згорнуто в іконку
  const showPanel = useCallback(() => {
    if (!miniRef.current) setOpen(true);
  }, []);

  const fail = useCallback((text: string) => {
    setError(text);
    lastQA.current.a = text;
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
      let guide = false; // відповідь гіда — озвучуємо повністю навіть у режимі «Коротко»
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
          if (r.draft) {
            // Форма листа з'являється після переходу на картку — даємо їй відмалюватися
            let err: string | null = 'Не знайшла форму листа на картці кандидата.';
            for (let k = 0; k < 10 && err; k++) {
              err = fillEmailDraft(r.draft.subject, r.draft.body);
              if (err) await sleep(300);
            }
            if (err) return fail(err);
          }
          if (step.type === 'create_task') window.dispatchEvent(new Event(TASKS_CHANGED));
          if (step.type !== 'search' && step.type !== 'remember' && step.type !== 'draft_email') refresh = true;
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
        } else if (step.type === 'submit_form') {
          const r = submitActiveForm(step.form);
          if (r.error) return fail(r.error);
          // Не зберегла: кажемо, яких полів бракує (і продовжуємо розмову — можна одразу їх назвати)
          if (r.missing) {
            setStatus('idle');
            say(`${missingText(r.missing)} Заповніть, будь ласка, і скажіть «збережи».`);
            return;
          }
          spoken = spoken || 'Зберегла.';
          await sleep(800);
        } else if (step.type === 'point') {
          if (step.href && step.href.split('?')[0] !== location.pathname) {
            router.push(step.href);
            await waitForPath(step.href);
          }
          guide = true;
          if (step.label) {
            let el: HTMLElement | null = null;
            for (let k = 0; k < 10 && !el; k++) {
              el = findElement(null, step.label);
              if (!el) await sleep(300);
            }
            if (el) highlightElement(el);
          }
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
      say(spoken || (executed.length ? 'Готово' : ''), executed.length > 0 && !guide);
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
        return;
      }
      if (!plan.steps.length) {
        setStatus('idle');
        const q = plan.ask || plan.say || 'Не зрозуміла, що зробити. Скажіть інакше.';
        // KIRA перепитала — наступна фраза доповнює цю ж команду, а не нова задача
        if (plan.ask || /\?\s*$/.test(q)) followUp.current = command;
        say(q);
        return;
      }
      return execute(command, plan, source, rounds, done, executed);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [execute, say],
  );

  const run = useCallback(
    async (raw: string) => {
      let command = raw.trim();
      if (!command) return;
      showPanel();
      setWinks((n) => n + 1);
      if (BRIEF_ON.test(command) || BRIEF_OFF.test(command)) {
        const on = BRIEF_ON.test(command);
        setBrief(on);
        localStorage.setItem(BRIEF_KEY, on ? '1' : '0');
        briefRef.current = on;
        setHeard(command);
        say(on ? 'Добре, відповідатиму коротко.' : 'Добре, розповідатиму повністю.');
        return;
      }
      if (followUp.current && !pending) {
        command = `${followUp.current} ${command}`.slice(0, 500);
        followUp.current = '';
      }
      // Попередній запит і відповідь — в історію розмови
      if (lastQA.current.q && lastQA.current.a) {
        const prev = { ...lastQA.current };
        setHistory((h) => [...h, prev].slice(-6));
      }
      lastQA.current = { q: command, a: '' };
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
    [pending, menu, execute, proceed, say, fail, showPanel],
  );

  const runRef = useRef(run);
  runRef.current = run;

  // ---------- Голос: одне «вухо» і для імені «Кіра», і для розмови ----------
  // Розмова: «Кіра» → команди одна за одною (довгі теж) → «ОК» завершує. Далі знову чекає «Кіра».
  const heardText = () => `${carry.current} ${current.current}`.replace(/\s+/g, ' ').trim();

  function clearSubmit() {
    if (submitTimer.current) {
      clearTimeout(submitTimer.current);
      submitTimer.current = null;
    }
  }

  function stopEar() {
    const r = ear.current;
    ear.current = null;
    setWakeActive(false);
    if (r) {
      r.onend = null;
      r.onresult = null;
      r.onerror = null;
      try {
        r.abort();
      } catch {
        /* уже зупинено */
      }
    }
  }

  function beginSession(withCommand = false) {
    clearSubmit();
    sessionRef.current = true;
    setSession(true);
    showPanel();
    setError(null);
    setResults([]);
    setWinks((n) => n + 1);
    lastSpeech.current = Date.now();
    stopSpeech();
    if (!withCommand) {
      chime();
      setHeard('');
      setReply('');
    }
  }

  function endSession(quiet = false) {
    clearSubmit();
    sessionRef.current = false;
    setSession(false);
    stopEar();
    carry.current = '';
    current.current = '';
    setStatus((s) => (s === 'listening' ? 'idle' : s));
    // Остання пара «запит — відповідь» іде в історію, прощання — ні
    if (lastQA.current.q && lastQA.current.a) {
      const prev = { ...lastQA.current };
      setHistory((h) => [...h, prev].slice(-6));
    }
    lastQA.current = { q: '', a: '' };
    followUp.current = '';
    if (!quiet) {
      // «Дякую» / «ОК» — засинає одразу, без довгих прощань
      chime(true);
      setHeard('');
      setError(null);
      setReply('Сплю. Скажіть «Кіра», щоб розбудити.');
      setOpen(false); // «Дякую» — вікно ховається, лишається лише спляча KIRA в куточку
    }
  }

  // Пауза після фрази — команда сказана повністю
  function submitHeard() {
    clearSubmit();
    const text = heardText();
    carry.current = '';
    current.current = '';
    stopEar(); // поки думає й відповідає — не слухаємо, щоб не почути саму себе
    if (!pendingRef.current && isEnd(text)) return endSession();
    const cmd = (afterWakeWord(text) ?? text).trim();
    if (!cmd) {
      setEarTick((t) => t + 1); // лише «Кіра» — слухаємо далі
      return;
    }
    if (!pendingRef.current && isEnd(text)) return endSession();
    lastSpeech.current = Date.now();
    void runRef.current(cmd);
  }

  function startEar(kind: 'wake' | 'session') {
    const Ctor = recognitionCtor();
    if (!Ctor || ear.current) return;
    const r = new Ctor();
    r.lang = 'uk-UA';
    // На телефонах безперервний режим дублює слова — там запис перезапускається після кожної паузи
    r.continuous = !IS_MOBILE();
    r.interimResults = true;
    mode.current = kind;
    current.current = '';
    let afterName = false; // розмову почато ім'ям у цьому ж записі — беремо лише те, що після «Кіра»
    let got = false;
    r.onresult = (e) => {
      got = true;
      earFails.current = 0;
      let text = '';
      for (let i = 0; i < e.results.length; i++) text += `${e.results[i][0].transcript} `;
      text = text.trim();
      if (mode.current === 'wake') {
        const rest = afterWakeWord(text);
        if (rest === null) return;
        // Почули «Кіра» — прокидаємось одразу, не чекаючи кінця фрази
        mode.current = 'session';
        afterName = true;
        setWakeActive(false);
        beginSession(rest.length >= 2);
      }
      current.current = afterName ? (afterWakeWord(text) ?? '') : text;
      lastSpeech.current = Date.now();
      const all = heardText();
      if (all) {
        setHeard(all);
        setReply('');
        setError(null);
      }
      setStatus('listening');
      clearSubmit();
      const last = e.results[e.results.length - 1];
      const wait = UNFINISHED.test(all.replace(/[.,!?…:;-]+$/, '').trim()) ? 4000 : last?.isFinal ? 1300 : 2600;
      if (all) submitTimer.current = setTimeout(submitHeard, wait);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        setWakeOn(false);
        localStorage.setItem(WAKE_KEY, '0');
        endSession(true);
        setOpen(true);
        setError(MIC_ERRORS[e.error]);
      } else if (e.error === 'audio-capture' || e.error === 'network') {
        earFails.current += 1; // лише справжні збої сповільнюють перезапуск
        if (sessionRef.current) setError(MIC_ERRORS[e.error]);
      }
    };
    r.onend = () => {
      if (ear.current !== r) return;
      ear.current = null;
      setWakeActive(false);
      // Тиша — не збій: браузер сам зупиняє запис, перезапускаємо одразу, щоб «Кіра» чулося миттєво
      if (got) earFails.current = 0;
      // Фраза ще не відправлена — зберігаємо, наступний запис її продовжить
      if (mode.current === 'session') {
        carry.current = heardText();
        current.current = '';
      }
      setEarTick((t) => t + 1);
    };
    ear.current = r;
    try {
      r.start();
      if (kind === 'wake') setWakeActive(true);
      else setStatus((s) => (s === 'idle' ? 'listening' : s));
    } catch {
      ear.current = null;
      earFails.current += 1;
    }
  }

  // Кнопка KIRA і Alt+K: почати розмову або завершити її
  function toggleSession() {
    if (!recognitionCtor()) {
      setOpen((o) => !o);
      setError('Цей браузер не розпізнає мовлення. Напишіть команду в поле нижче (найкраще працює Chrome або Edge).');
      return;
    }
    if (sessionRef.current) {
      // Під час розмови кнопка показує або ховає вікно; завершити — «дякую» або хрестик
      if (open) {
        setOpen(false);
      } else {
        setMini(false);
        localStorage.setItem(MINI_KEY, '0');
        setOpen(true);
      }
      return;
    }
    stopEar();
    beginSession();
  }
  const toggleRef = useRef(toggleSession);
  toggleRef.current = toggleSession;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyK') {
        e.preventDefault();
        toggleRef.current();
      } else if (e.key === 'Escape' && open) {
        if (sessionRef.current) endSession(true);
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const busyNow = status === 'thinking' || status === 'working';
  // Що зараз має слухати «вухо»: розмову (поки KIRA не думає й не говорить) або лише ім'я
  const earWanted: 'wake' | 'session' | null = !visible
    ? null
    : session
      ? !busyNow && !speaking
        ? 'session'
        : null
      : wakeOn && status === 'idle' && !speaking && !pending
        ? 'wake'
        : null;
  useEffect(() => {
    if (!earWanted) {
      if (ear.current) {
        // фраза в розмові не втрачається: її відправить таймер
        if (mode.current === 'session' && heardText()) return;
        stopEar();
      }
      return;
    }
    if (ear.current) {
      if (mode.current === earWanted) return;
      stopEar();
    }
    // Якщо браузер раз у раз обриває запис (немає інтернету) — пробуємо рідше, до 30 секунд
    const delay = Math.min(30_000, earFails.current > 2 ? 250 * 2 ** (earFails.current - 2) : 80);
    const t = setTimeout(() => startEar(earWanted), delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [earWanted, earTick]);

  // Розмова сама завершується після 45 секунд тиші, щоб мікрофон не лишався увімкненим
  useEffect(() => {
    if (!session) return;
    const t = setInterval(() => {
      if (!sessionRef.current || busyRef.current || speakingRef.current || pendingRef.current) {
        lastSpeech.current = Math.max(lastSpeech.current, Date.now() - 1000);
        return;
      }
      if (Date.now() - lastSpeech.current > 45_000 && !heardText()) {
        endSession(true);
        setStatus('idle');
        setReply('Розмову завершено. Скажіть «Кіра», щоб почати знову.');
      }
    }, 3000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  useEffect(
    () => () => {
      clearSubmit();
      stopEar();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const toggleWake = () => {
    const next = !wakeOn;
    setWakeOn(next);
    localStorage.setItem(WAKE_KEY, next ? '1' : '0');
    if (!next && mode.current === 'wake') stopEar();
  };

  const minimize = () => {
    setMini(true);
    localStorage.setItem(MINI_KEY, '1');
    setOpen(false);
  };

  const toggleBrief = () => {
    const next = !brief;
    setBrief(next);
    localStorage.setItem(BRIEF_KEY, next ? '1' : '0');
  };

  const toggleCompact = () => {
    const next = !compact;
    setCompact(next);
    localStorage.setItem(COMPACT_KEY, next ? '1' : '0');
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    if (next) stopSpeech();
  };

  const busy = status === 'thinking' || status === 'working';
  const listening = status === 'listening';
  pendingRef.current = pending;
  busyRef.current = busy;
  speakingRef.current = speaking;
  const mood = listening ? 'listening' : busy ? 'thinking' : speaking ? 'speaking' : 'idle';
  const asleep = !session && !busy && !speaking && !listening;

  return (
    <div data-kira className="print:hidden">
      {open && (
        <div
          role="dialog"
          aria-label={ASSISTANT_NAME}
          className="fixed inset-x-3 bottom-[calc(9.5rem+env(safe-area-inset-bottom))] z-[55] max-h-[60vh] overflow-y-auto rounded-2xl border border-line bg-white p-4 text-sm text-ink shadow-2xl md:inset-x-auto md:bottom-24 md:right-6 md:w-[380px]"
        >
          <div className="mb-1 flex items-center gap-2">
            {compact && <KiraFace mood={mood} play={winks} size={40} />}
            <span className="font-bold tracking-wide">{ASSISTANT_NAME}</span>
            {compact && (
              <span className="min-w-0 truncate text-xs text-ink-soft">
                {listening ? 'Слухаю…' : status === 'thinking' ? 'Думаю…' : status === 'working' ? 'Виконую…' : session ? 'Говоріть' : ''}
              </span>
            )}
            <button
              type="button"
              onClick={toggleCompact}
              className="ml-auto rounded-lg p-1.5 text-ink-soft hover:bg-panel"
              aria-label={compact ? 'Розгорнути панель' : 'Згорнути панель'}
              title={compact ? 'Розгорнути: історія запитів і рядок для введення' : 'Згорнути історію запитів і рядок для введення'}
              aria-expanded={!compact}
            >
              {compact ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={minimize}
              className="rounded-lg p-1.5 text-ink-soft hover:bg-panel"
              aria-label="Згорнути в іконку"
              title="Згорнути в іконку — розмова продовжиться без вікна. Показати знову: натисніть на KIRA"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button type="button" onClick={toggleMute} className="rounded-lg p-1.5 text-ink-soft hover:bg-panel" aria-label={muted ? 'Увімкнути голос' : 'Вимкнути голос'} title={muted ? 'Увімкнути голос' : 'Вимкнути голос'}>
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => {
                if (sessionRef.current) endSession(true);
                setOpen(false);
              }}
              className="rounded-lg p-1.5 text-ink-soft hover:bg-panel"
              aria-label="Закрити"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {!compact && (
            <div className="mb-3 flex flex-col items-center gap-1">
              <KiraFace mood={mood} play={winks} />
              <span className="h-4 text-xs text-ink-soft">
                {listening ? 'Слухаю…' : status === 'thinking' ? 'Думаю…' : status === 'working' ? 'Виконую…' : ''}
              </span>
            </div>
          )}
          {session && (
            <p className="mb-2 rounded-xl bg-accent-soft/60 px-3 py-1.5 text-center text-xs text-ink">
              Говоріть команди одна за одною. <b>«Дякую»</b> або <b>«ОК»</b> — KIRA засне.
            </p>
          )}
          <div className="mb-2 flex justify-center">
            <div className="inline-flex rounded-full bg-panel p-0.5 text-xs" role="group" aria-label="Як відповідати голосом">
              <button type="button" onClick={() => brief && toggleBrief()} aria-pressed={!brief} className={`rounded-full px-3 py-1 ${!brief ? 'bg-white font-semibold shadow-sm' : 'text-ink-soft'}`} title="Голосом розповідає, що зробила">
                Відповідати повністю
              </button>
              <button type="button" onClick={() => !brief && toggleBrief()} aria-pressed={brief} className={`rounded-full px-3 py-1 ${brief ? 'bg-white font-semibold shadow-sm' : 'text-ink-soft'}`} title="Голосом лише «Готово», що зроблено — текстом">
                Коротко
              </button>
            </div>
          </div>

          {!compact && history.length > 0 && (
            <ul className="mb-2 max-h-36 space-y-1.5 overflow-y-auto rounded-xl bg-panel px-3 py-2 text-xs" aria-label="Історія запитів">
              {history.map((h, i) => (
                <li key={i}>
                  <span className="text-ink-soft">«{h.q}»</span>
                  <span className="block">{h.a}</span>
                </li>
              ))}
            </ul>
          )}

          {heard ? (
            <p className="mb-2 text-center text-ink-soft">«{heard}»</p>
          ) : !reply && !error && !compact && !session ? (
            <div className="mb-2 text-ink-soft">
              <p className="mb-1.5">Скажіть або напишіть, що зробити. Наприклад:</p>
              <ul className="space-y-1">
                {EXAMPLES.map((ex) => (
                  <li key={ex}>
                    <button type="button" className="text-left text-accent-strong hover:underline" onClick={() => { void run(ex); }}>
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
              <button type="button" className="flex-1 rounded-xl bg-accent px-3 py-2 font-semibold text-on-accent hover:bg-accent-strong" onClick={() => { void run('так'); }}>
                Підтвердити
              </button>
              <button type="button" className="flex-1 rounded-xl border border-line px-3 py-2 font-semibold" onClick={() => { void run('ні'); }}>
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

          {!compact && (
            <>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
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
          {voices.length > 1 || cloudOn ? (
            <label className="mt-3 flex items-center gap-2 rounded-xl bg-panel px-3 py-2 text-xs">
              <span className="shrink-0 font-medium">Голос KIRA</span>
              <select
                value={voiceUri}
                onChange={(e) => {
                  setVoiceUri(e.target.value);
                  if (e.target.value) localStorage.setItem(VOICE_KEY, e.target.value);
                  else localStorage.removeItem(VOICE_KEY);
                  speak('Привіт! Я Кіра. Так звучить мій голос.', false);
                }}
                className="min-w-0 flex-1 rounded-lg border border-field-line bg-white px-2 py-1"
                aria-label="Голос KIRA"
              >
                <option value="">Найкращий автоматично ({cloudOn ? 'хмарний український' : voices[0].name})</option>
                {cloudOn && <option value="cloud">Хмарний український голос (Google)</option>}
                {voices.map((v) => (
                  <option key={v.uri} value={v.uri}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {voiceInfo && !muted && (
            <p className={`mt-2 rounded-xl px-3 py-2 text-[11px] ${voiceInfo.error ? 'bg-red-50 text-red-900' : 'bg-panel text-ink-soft'}`} role="status">
              {voiceInfo.kind === 'cloud'
                ? 'Зараз говорить: хмарний український голос Google.'
                : `Зараз говорить: голос браузера${voiceInfo.name ? ` «${voiceInfo.name}»` : ' (українського немає — звучить з акцентом)'}.`}
              {voiceInfo.error ? ` Хмарний голос не спрацював: ${voiceInfo.error}` : ''}
            </p>
          )}
          {!cloudOn && voicesLoaded && voices.length === 0 && !muted && (
            <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-[11px] text-amber-900" role="note">
              У цьому браузері немає українського голосу, тому KIRA звучить «з акцентом». Відкрийте CRM у Microsoft Edge (там є голос «Polina») або
              попросіть адміністратора підключити хмарний український голос.
            </p>
          )}
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl bg-panel px-3 py-2">
            <input
              type="checkbox"
              checked={hints}
              onChange={() => {
                const v = !hints;
                setHints(v);
                localStorage.setItem(HINTS_KEY, v ? '1' : '0');
              }}
              className="mt-0.5 h-4 w-4 accent-[var(--color-accent-strong)]"
            />
            <span>
              <span className="font-medium">Підказувати незаповнені поля</span>
              <span className="block text-[11px] text-ink-soft">Коли ви зберігаєте форму мишкою, а обов&apos;язкове поле порожнє, KIRA скаже, яке саме.</span>
            </span>
          </label>
          {micOk && (
            <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl bg-panel px-3 py-2">
              <input type="checkbox" checked={wakeOn} onChange={toggleWake} className="mt-0.5 h-4 w-4 accent-[var(--color-accent-strong)]" />
              <span>
                <span className="font-medium">Запускати словом «Кіра»</span>
                <span className="block text-[11px] text-ink-soft">
                  Скажіть «Кіра» — і говоріть команди одна за одною, «Дякую» або «ОК» — KIRA засне. Працює, поки вкладка CRM відкрита на екрані (Chrome або Edge).
                  {wakeOn && wakeActive ? ' Зараз слухаю.' : ''}
                </span>
              </span>
            </label>
          )}
          <p className="mt-2 text-[11px] text-ink-soft">
            {micOk ? 'Alt+K або кнопка — почати розмову; під час розмови кнопка показує чи ховає вікно. ' : ''}
            {ASSISTANT_NAME} запам’ятовує ваші команди, щоб наступного разу розуміти швидше. <Link href="/profile#kira" className="underline">Що я запам’ятала</Link>
          </p>
            </>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={toggleSession}
        aria-label={session ? (open ? `Сховати вікно ${ASSISTANT_NAME}` : `Показати вікно ${ASSISTANT_NAME}`) : `Сказати команду ${ASSISTANT_NAME}`}
        aria-pressed={session}
        title={session ? 'Показати / сховати вікно. Завершити розмову — скажіть «Дякую»' : wakeActive ? `${ASSISTANT_NAME} спить і чекає своє ім'я — скажіть «Кіра»` : `${ASSISTANT_NAME} — голосовий асистент (Alt+K)`}
        className={`kira-fab fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-3 z-[55] flex h-14 w-14 items-center justify-center rounded-full bg-[#0b1030] shadow-xl transition hover:scale-105 md:bottom-6 md:right-6`}
      >
        <KiraFace mood={asleep ? 'sleeping' : mood} play={asleep ? 0 : winks} size={52} />
        <span
          className={`absolute -bottom-0.5 -left-0.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-white ${
            listening ? 'animate-pulse bg-danger text-white' : 'bg-accent text-on-accent'
          }`}
          aria-hidden
        >
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Mic className="h-3 w-3" />}
        </span>
        {wakeActive && asleep && (
          <span className="absolute right-0.5 top-0.5 h-3.5 w-3.5 rounded-full border-2 border-white bg-emerald-500" aria-hidden title="Чекаю «Кіра»" />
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
