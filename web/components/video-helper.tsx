'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CirclePlay, Maximize2, PlayCircle, Volume2, VolumeX, X } from 'lucide-react';
import { HELP_VIDEOS, helpFile, parseVtt, videosForPath, type Cue, type HelpVideo } from '@/lib/video-help';

const VOICE_KEY = 'kt_help_voice';

// ── Озвучення підписів: хмарний український голос KIRA (якщо підключений), інакше голос браузера ──
let cloud: boolean | null = null;
let current: { stop: () => void } | null = null;

async function cloudEnabled(): Promise<boolean> {
  if (cloud !== null) return cloud;
  cloud = await fetch('/api/tts')
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { enabled?: boolean } | null) => !!j?.enabled)
    .catch(() => false);
  return cloud;
}

function ukVoice(): SpeechSynthesisVoice | null {
  if (typeof speechSynthesis === 'undefined') return null;
  return speechSynthesis.getVoices().find((v) => v.lang.toLowerCase().startsWith('uk')) ?? null;
}

function stopVoice() {
  current?.stop();
  current = null;
}

// Прочитати фразу; повертає false, якщо українського голосу немає. onEnd викликається завжди (навіть при помилці),
// щоб відео не лишилось на паузі
async function speakCue(text: string, onEnd: () => void): Promise<boolean> {
  try {
    return await speakCueInner(text, onEnd);
  } catch {
    onEnd();
    return false;
  }
}

async function speakCueInner(text: string, onEnd: () => void): Promise<boolean> {
  stopVoice();
  let stopped = false;
  const done = () => {
    if (!stopped) {
      stopped = true;
      onEnd();
    }
  };
  if (await cloudEnabled()) {
    const audio = new Audio();
    current = { stop: () => { stopped = true; audio.pause(); } };
    const r = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).catch(() => null);
    if (stopped) return true;
    if (r?.ok) {
      const url = URL.createObjectURL(await r.blob());
      audio.src = url;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        done();
      };
      audio.onerror = done;
      audio.play().catch(done);
      return true;
    }
  }
  const voice = ukVoice();
  if (!voice) {
    done();
    return false;
  }
  const u = new SpeechSynthesisUtterance(text);
  u.voice = voice;
  u.lang = voice.lang;
  u.rate = 1.05;
  u.onend = done;
  u.onerror = done;
  current = { stop: () => { stopped = true; speechSynthesis.cancel(); } };
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  return true;
}

// Кнопка «Відеохелпер» у шапці і вікно з відеоінструкціями. Першими — відео саме для відкритої сторінки.
export function VideoHelper() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<HelpVideo | null>(null);
  const forPage = useMemo(() => videosForPath(pathname), [pathname]);

  const show = useCallback(
    (id?: string) => {
      setActive(HELP_VIDEOS.find((v) => v.id === id) ?? forPage[0] ?? HELP_VIDEOS[0]);
      setOpen(true);
    },
    [forPage],
  );

  // Відкрити з будь-якого місця: window.dispatchEvent(new CustomEvent('video-help', { detail: 'pipeline' }))
  useEffect(() => {
    const onOpen = (e: Event) => show((e as CustomEvent<string | undefined>).detail);
    window.addEventListener('video-help', onOpen);
    return () => window.removeEventListener('video-help', onOpen);
  }, [show]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!open) stopVoice();
  }, [open]);

  const others = HELP_VIDEOS.filter((v) => !forPage.includes(v));

  return (
    <>
      <button
        type="button"
        data-feedback-ignore
        onClick={() => show()}
        className="relative rounded-xl bg-white p-2 text-ink shadow-card hover:bg-panel"
        aria-label="Відеохелпер"
        title={forPage.length ? `Відеохелпер: є відео про цю сторінку` : 'Відеохелпер: відеоінструкції по CRM'}
      >
        <CirclePlay className="h-5 w-5" />
        {forPage.length > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-accent" aria-hidden />}
      </button>

      {open && active && (
        <div
          data-feedback-ignore
          className="fixed inset-0 z-[200] flex items-end justify-center bg-[rgba(10,15,40,0.6)] p-0 md:items-center md:p-4"
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="vh-title" className="flex max-h-[96vh] w-full max-w-6xl flex-col overflow-hidden rounded-t-3xl bg-white text-ink shadow-2xl md:rounded-3xl">
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
              <h2 id="vh-title" className="flex items-center gap-2 text-lg font-bold">
                <CirclePlay className="h-5 w-5 text-accent-strong" aria-hidden /> Відеохелпер
              </h2>
              <button type="button" onClick={() => setOpen(false)} className="rounded-lg p-2 text-ink-soft hover:bg-panel" aria-label="Закрити">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
              <div className="min-w-0 flex-1 p-3 md:overflow-y-auto md:p-5">
                <Player key={active.id} video={active} />
              </div>
              <nav aria-label="Список відео" className="shrink-0 border-t border-line p-3 md:w-80 md:overflow-y-auto md:border-l md:border-t-0">
                {forPage.length > 0 && (
                  <>
                    <p className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">Для цієї сторінки</p>
                    <VideoList items={forPage} active={active.id} onPick={setActive} />
                    <p className="px-2 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-soft">Усі відео</p>
                  </>
                )}
                <VideoList items={forPage.length ? others : HELP_VIDEOS} active={active.id} onPick={setActive} />
              </nav>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function VideoList({ items, active, onPick }: { items: HelpVideo[]; active: string; onPick: (v: HelpVideo) => void }) {
  return (
    <ul className="space-y-1">
      {items.map((v) => (
        <li key={v.id}>
          <button
            type="button"
            onClick={() => onPick(v)}
            aria-current={v.id === active ? 'true' : undefined}
            className={`flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left text-sm hover:bg-panel ${v.id === active ? 'bg-accent-soft font-semibold' : ''}`}
          >
            <PlayCircle className="mt-0.5 h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
            <span>
              <span className="block">{v.title}</span>
              <span className="block text-xs font-normal text-ink-soft">{v.summary}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Player({ video }: { video: HelpVideo }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLVideoElement>(null);
  const [cues, setCues] = useState<Cue[]>([]);
  const [cue, setCue] = useState(-1);
  const [voice, setVoice] = useState(true);
  const [noVoice, setNoVoice] = useState(false);
  const [missing, setMissing] = useState(false);
  // Стан озвучення: яку фразу читаємо і чи ми самі поставили відео на паузу, щоб голос договорив
  const spoken = useRef<number | null>(null);
  const busy = useRef(false);
  const heldByVoice = useRef(false);

  useEffect(() => {
    setVoice(localStorage.getItem(VOICE_KEY) !== '0');
    fetch(helpFile(video.id, 'vtt'))
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => setCues(parseVtt(t)))
      .catch(() => setCues([]));
    return () => stopVoice();
  }, [video.id]);

  const toggleVoice = () => {
    const next = !voice;
    setVoice(next);
    localStorage.setItem(VOICE_KEY, next ? '1' : '0');
    if (!next) {
      stopVoice();
      busy.current = false;
      if (heldByVoice.current) {
        heldByVoice.current = false;
        void ref.current?.play();
      }
    }
  };

  const onTime = () => {
    const v = ref.current;
    if (!v) return;
    const t = v.currentTime;
    const i = cues.findIndex((c) => t >= c.start && t < c.end);
    if (i !== cue) setCue(i);
    if (!voice || v.paused) return;
    // Фраза ще звучить, а відео вже дійшло до її кінця — чекаємо голос
    if (busy.current && spoken.current !== null && (i !== spoken.current || t >= cues[spoken.current].end - 0.3)) {
      heldByVoice.current = true;
      v.pause();
      return;
    }
    if (i >= 0 && i !== spoken.current) {
      spoken.current = i;
      busy.current = true;
      void speakCue(cues[i].text, () => {
        if (spoken.current !== i) return;
        busy.current = false; // договорила цю фразу
        if (heldByVoice.current) {
          heldByVoice.current = false;
          void ref.current?.play();
        }
      }).then((ok) => !ok && setNoVoice(true));
    }
  };

  // Перемотування чи пауза користувачем — зупиняємо голос, наступна фраза прочитається з нового місця
  const reset = () => {
    stopVoice();
    spoken.current = null;
    busy.current = false;
    heldByVoice.current = false;
  };

  const fullscreen = () => {
    const el = box.current;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el?.requestFullscreen?.();
  };

  return (
    <div>
      <h3 className="mb-1 text-base font-bold md:text-lg">{video.title}</h3>
      <p className="mb-3 text-sm text-ink-soft">{video.summary}</p>
      <div ref={box} className="flex flex-col overflow-hidden rounded-2xl bg-black [&:fullscreen]:rounded-none">
        {missing ? (
          <div className="flex aspect-video items-center justify-center p-6 text-center text-sm text-white/80">Це відео ще готується. Спробуйте інше зі списку.</div>
        ) : (
          // Підписи показуємо самі під відео (і озвучуємо), тому без <track>
          <video
            ref={ref}
            src={helpFile(video.id, 'mp4')}
            poster={helpFile(video.id, 'jpg')}
            controls
            playsInline
            preload="metadata"
            className="aspect-video w-full bg-black [:fullscreen_&]:aspect-auto [:fullscreen_&]:min-h-0 [:fullscreen_&]:flex-1"
            onTimeUpdate={onTime}
            onSeeking={reset}
            onPause={() => !heldByVoice.current && reset()}
            onEnded={reset}
            onError={() => setMissing(true)}
          />
        )}
        <div className="flex min-h-[4.5rem] items-center gap-3 bg-[#0f1530] px-4 py-3 text-white" aria-live="polite">
          <p className="flex-1 text-[15px] leading-snug md:text-base">{cue >= 0 ? cues[cue]?.text : cues.length ? 'Натисніть ▶, щоб переглянути інструкцію' : ''}</p>
          <button type="button" onClick={toggleVoice} className="shrink-0 rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium hover:bg-white/20" aria-pressed={voice} title="Читати підписи вголос">
            {voice ? <Volume2 className="mr-1 inline h-4 w-4" aria-hidden /> : <VolumeX className="mr-1 inline h-4 w-4" aria-hidden />}
            Озвучення
          </button>
          <button type="button" onClick={fullscreen} className="hidden shrink-0 rounded-lg bg-white/10 p-1.5 hover:bg-white/20 md:block" aria-label="На весь екран">
            <Maximize2 className="h-4 w-4" />
          </button>
        </div>
      </div>
      {voice && noVoice && <p className="mt-2 text-xs text-ink-soft">У цьому браузері немає українського голосу, тож дивіться підписи під відео.</p>}
    </div>
  );
}
