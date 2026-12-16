'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Bug, Camera, Lightbulb, Loader2, MessageSquareWarning, X } from 'lucide-react';
import { submitFeedback } from '@/app/(app)/feedback/actions';
import { FEEDBACK_KINDS, normalizeRect, type FeedbackKind, type Rect } from '@/lib/feedback';

type Step = 'idle' | 'capturing' | 'select' | 'form' | 'sent';
type Pt = { x: number; y: number };

// Знімок видимої частини сторінки (як «принтскрін», але без запиту дозволів браузера)
async function captureViewport(): Promise<HTMLCanvasElement> {
  const { domToCanvas } = await import('modern-screenshot');
  const sx = window.scrollX;
  const sy = window.scrollY;
  return domToCanvas(document.documentElement, {
    width: window.innerWidth,
    height: window.innerHeight,
    scale: Math.min(window.devicePixelRatio || 1, 2),
    backgroundColor: getComputedStyle(document.body).backgroundColor || '#ffffff',
    style: { marginTop: `${-sy}px`, marginLeft: `${-sx}px` },
    filter: (n) => !(n instanceof HTMLElement && n.dataset.feedbackIgnore !== undefined),
    features: { restoreScrollPosition: true },
    timeout: 15000,
  });
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85));
}

// Кнопка «Доробка» у шапці: виділити область екрана, написати коментар і надіслати суперадміну
export function FeedbackButton() {
  const pathname = usePathname();
  const [step, setStep] = useState<Step>('idle');
  const [shot, setShot] = useState<HTMLCanvasElement | null>(null);
  const [crop, setCrop] = useState<{ blob: Blob; url: string } | null>(null);
  const [start, setStart] = useState<Pt | null>(null);
  const [end, setEnd] = useState<Pt | null>(null);
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const page = useRef<{ path: string; title: string }>({ path: '/', title: '' });

  const close = useCallback(() => {
    setStep('idle');
    setShot(null);
    setStart(null);
    setEnd(null);
    setCrop((c) => {
      if (c) URL.revokeObjectURL(c.url);
      return null;
    });
    setComment('');
    setError(null);
    setKind('bug');
  }, []);

  useEffect(() => {
    if (step === 'idle') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && close();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [step, busy, close]);

  const begin = async () => {
    page.current = { path: `${pathname}${window.location.search}`, title: document.title };
    setError(null);
    setStep('capturing');
    // даємо React сховати кнопку, перш ніж робити знімок
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    try {
      setShot(await captureViewport());
      setStep('select');
    } catch (e) {
      console.error('feedback capture', e);
      setError('Не вдалося зробити знімок екрана. Опишіть проблему словами — цього достатньо.');
      setStep('form');
    }
  };

  // Вирізати виділену область зі знімка (координати екрана → пікселі знімка)
  const finishSelection = async (a: Pt, b: Pt) => {
    if (!shot) return;
    const k = shot.width / window.innerWidth;
    const r: Rect = normalizeRect({ x: a.x * k, y: a.y * k }, { x: b.x * k, y: b.y * k }, shot.width, shot.height);
    const out = document.createElement('canvas');
    out.width = r.w;
    out.height = r.h;
    out.getContext('2d')!.drawImage(shot, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    const blob = await toBlob(out);
    if (blob) setCrop({ blob, url: URL.createObjectURL(blob) });
    setStep('form');
  };

  const send = async () => {
    if (!comment.trim()) {
      setError('Напишіть, що треба виправити або додати');
      return;
    }
    setBusy(true);
    setError(null);
    const fd = new FormData();
    fd.set('kind', kind);
    fd.set('comment', comment);
    fd.set('page_path', page.current.path);
    fd.set('page_title', page.current.title);
    if (crop) fd.set('screenshot', new File([crop.blob], 'screen.jpg', { type: 'image/jpeg' }));
    const r = await submitFeedback(fd).catch(() => ({ error: 'Не вдалося надіслати. Перевірте інтернет і спробуйте ще раз.' }));
    setBusy(false);
    if (r.error) setError(r.error);
    else {
      setStep('sent');
      setTimeout(close, 2200);
    }
  };

  const reselect = () => {
    setCrop((c) => {
      if (c) URL.revokeObjectURL(c.url);
      return null;
    });
    setStart(null);
    setEnd(null);
    setStep(shot ? 'select' : 'form');
  };

  const sel = start && end ? { left: Math.min(start.x, end.x), top: Math.min(start.y, end.y), width: Math.abs(end.x - start.x), height: Math.abs(end.y - start.y) } : null;

  return (
    <>
      <button
        type="button"
        data-feedback-ignore
        onClick={begin}
        disabled={step !== 'idle'}
        className="relative rounded-xl bg-white p-2 text-ink shadow-card hover:bg-panel disabled:opacity-60"
        aria-label="Повідомити про помилку або запропонувати доробку"
        title="Помилка чи ідея? Виділіть місце на екрані і напишіть коментар"
      >
        {step === 'capturing' ? <Loader2 className="h-5 w-5 animate-spin" /> : <MessageSquareWarning className="h-5 w-5" />}
      </button>

      {step === 'select' && shot && (
        <div
          data-feedback-ignore
          className="fixed inset-0 z-[200] cursor-crosshair touch-none select-none"
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            setStart({ x: e.clientX, y: e.clientY });
            setEnd({ x: e.clientX, y: e.clientY });
          }}
          onPointerMove={(e) => start && setEnd({ x: e.clientX, y: e.clientY })}
          onPointerUp={(e) => start && finishSelection(start, { x: e.clientX, y: e.clientY })}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shot.toDataURL('image/jpeg', 0.9)} alt="" className="pointer-events-none absolute inset-0 h-full w-full" />
          {sel ? (
            <div
              className="pointer-events-none absolute rounded-sm border-2 border-[#ff3b5c] shadow-[0_0_0_9999px_rgba(10,15,40,0.55)]"
              style={sel}
            />
          ) : (
            <div className="pointer-events-none absolute inset-0 bg-[rgba(10,15,40,0.45)]" />
          )}
          <div
            className="absolute left-1/2 top-4 flex max-w-[94vw] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl bg-white px-4 py-3 text-sm text-ink shadow-2xl"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <Camera className="h-4 w-4 text-accent-strong" aria-hidden />
            <span className="font-semibold">Виділіть мишкою або пальцем місце, де помилка чи що треба змінити</span>
            <button type="button" onClick={() => finishSelection({ x: 0, y: 0 }, { x: 0, y: 0 })} className="rounded-lg bg-panel px-3 py-1.5 font-medium hover:bg-surface">
              Весь екран
            </button>
            <button type="button" onClick={close} className="rounded-lg px-2 py-1.5 text-ink-soft hover:bg-panel" aria-label="Скасувати">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {(step === 'form' || step === 'sent') && (
        <div data-feedback-ignore className="fixed inset-0 z-[200] flex items-end justify-center bg-[rgba(10,15,40,0.55)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:items-center" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
          <div role="dialog" aria-modal="true" aria-labelledby="fb-title" className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white text-ink shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 id="fb-title" className="text-lg font-bold">Доробка</h2>
              <button type="button" onClick={close} disabled={busy} className="rounded-lg p-1.5 text-ink-soft hover:bg-panel" aria-label="Закрити">
                <X className="h-5 w-5" />
              </button>
            </div>
            {step === 'sent' ? (
              <p className="px-5 py-10 text-center text-base font-semibold text-ok">Дякуємо! Доробку надіслано адміністратору.</p>
            ) : (
              <div className="space-y-4 overflow-y-auto px-5 py-4">
                {crop ? (
                  <div className="space-y-1">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={crop.url} alt="Виділена область екрана" className="max-h-40 w-full rounded-xl md:max-h-64 border border-line bg-panel object-contain" />
                    <button type="button" onClick={reselect} className="text-xs text-accent-strong underline">
                      Виділити заново
                    </button>
                  </div>
                ) : null}
                <div className="flex gap-2" role="radiogroup" aria-label="Що це">
                  {(Object.keys(FEEDBACK_KINDS) as FeedbackKind[]).map((k) => {
                    const Icon = k === 'bug' ? Bug : Lightbulb;
                    return (
                      <button
                        key={k}
                        type="button"
                        role="radio"
                        aria-checked={kind === k}
                        onClick={() => setKind(k)}
                        className={`flex flex-1 items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${kind === k ? 'border-accent-strong bg-accent-soft text-ink' : 'border-line text-ink-soft hover:bg-panel'}`}
                      >
                        <Icon className="h-4 w-4" aria-hidden />
                        {FEEDBACK_KINDS[k]}
                      </button>
                    );
                  })}
                </div>
                <label className="block">
                  <span className="mb-1 block text-sm font-medium">{kind === 'bug' ? 'Що не так?' : 'Що варто додати або змінити?'}</span>
                  <textarea
                    autoFocus
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    maxLength={4000}
                    rows={4}
                    placeholder={kind === 'bug' ? 'Наприклад: натискаю «Зберегти», а нічого не відбувається' : 'Наприклад: додати сюди фільтр за містом'}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-accent-strong"
                  />
                </label>
                {error && <p className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
                <div className="flex gap-2">
                  <button type="button" onClick={send} disabled={busy} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-60">
                    {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                    Надіслати
                  </button>
                  <button type="button" onClick={close} disabled={busy} className="rounded-xl border border-line px-4 py-2.5 text-sm font-medium hover:bg-panel">
                    Скасувати
                  </button>
                </div>
                <p className="text-xs text-ink-soft">Разом зі скріном надсилається адреса сторінки: {page.current.path}</p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
