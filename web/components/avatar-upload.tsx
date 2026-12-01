'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Camera } from 'lucide-react';
import { removeAvatar, removeCandidatePhoto, uploadAvatar, uploadCandidatePhoto } from '@/app/(app)/profile/avatar-actions';
import { Avatar } from '@/components/avatar';

// Кружечок з фото: клік — обрати фото (JPG, PNG, WebP до 3 МБ)
export function AvatarUpload({
  userId,
  name,
  version,
  size = 72,
  canEdit,
  kind = 'user',
}: {
  userId: string;
  name: string;
  version: string | null;
  size?: number;
  canEdit: boolean;
  kind?: 'user' | 'candidate';
}) {
  const upload = kind === 'candidate' ? uploadCandidatePhoto : uploadAvatar;
  const remove = kind === 'candidate' ? removeCandidatePhoto : removeAvatar;
  const input = useRef<HTMLInputElement>(null);
  const [v, setV] = useState(version);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  if (!canEdit) return <Avatar id={userId} name={name} version={v} size={size} kind={kind} />;
  return (
    <div className="flex flex-col items-center gap-1">
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={busy}
        className="group relative rounded-full"
        title={v ? 'Змінити фото' : 'Додати фото'}
        aria-label={v ? `Змінити фото: ${name}` : `Додати фото: ${name}`}
      >
        <Avatar id={userId} name={name} version={v} size={size} kind={kind} />
        <span className={`absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-[#fff] transition-opacity ${busy ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
          {busy ? '…' : <Camera className="h-1/3 w-1/3" />}
        </span>
        {!v && !busy && (
          <span className="absolute -bottom-0.5 -right-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-accent text-on-accent ring-2 ring-white">
            <Camera className="h-3.5 w-3.5" />
          </span>
        )}
      </button>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return setError('Підходять фото JPG, PNG або WebP');
          if (file.size > 15 * 1024 * 1024) return setError('Фото завелике — до 15 МБ');
          setError(null);
          setEditing(URL.createObjectURL(file));
        }}
      />
      {v && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const r = await remove(userId);
              if (r.error) setError(r.error);
              else setV(null);
            })
          }
          className="text-[11px] text-ink-soft underline hover:text-danger"
        >
          прибрати фото
        </button>
      )}
      {error && <p className="max-w-40 text-center text-[11px] text-danger">{error}</p>}
      {editing && (
        <AvatarCropper
          src={editing}
          onCancel={() => {
            URL.revokeObjectURL(editing);
            setEditing(null);
          }}
          onSave={(blob) => {
            URL.revokeObjectURL(editing);
            setEditing(null);
            const fd = new FormData();
            fd.set('file', new File([blob], 'avatar.jpg', { type: 'image/jpeg' }));
            start(async () => {
              const r = await upload(userId, fd);
              if (r.error) setError(r.error);
              else {
                setError(null);
                setV(r.version ?? String(Date.now()));
              }
            });
          }}
        />
      )}
    </div>
  );
}

const VIEW = 280; // розмір круглого віконця, px
const OUT = 512; // розмір збереженого фото, px

// Віконце-кружечок: фото можна перетягувати мишкою (або пальцем) і збільшувати — щоб вибрати ракурс
function AvatarCropper({ src, onCancel, onSave }: { src: string; onCancel: () => void; onSave: (blob: Blob) => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  useEffect(() => {
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = src;
  }, [src]);

  const base = img ? Math.max(VIEW / img.naturalWidth, VIEW / img.naturalHeight) : 1;
  const dw = img ? img.naturalWidth * base * zoom : VIEW;
  const dh = img ? img.naturalHeight * base * zoom : VIEW;
  // Фото завжди повністю закриває кружечок
  const clamp = (p: { x: number; y: number }, w = dw, h = dh) => ({
    x: Math.max(-(w - VIEW) / 2, Math.min((w - VIEW) / 2, p.x)),
    y: Math.max(-(h - VIEW) / 2, Math.min((h - VIEW) / 2, p.y)),
  });
  const setZoomSafe = (z: number) => {
    const nz = Math.max(1, Math.min(4, z));
    setZoom(nz);
    if (img) setPos((p) => clamp({ x: (p.x * nz) / zoom, y: (p.y * nz) / zoom }, img.naturalWidth * base * nz, img.naturalHeight * base * nz));
  };

  const save = () => {
    if (!img) return;
    const k = OUT / VIEW;
    const c = document.createElement('canvas');
    c.width = OUT;
    c.height = OUT;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, ((VIEW - dw) / 2 + pos.x) * k, ((VIEW - dh) / 2 + pos.y) * k, dw * k, dh * k);
    c.toBlob((b) => b && onSave(b), 'image/jpeg', 0.9);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onClick={onCancel}>
      <div role="dialog" aria-label="Обрати ракурс фото" className="w-full max-w-sm space-y-4 rounded-3xl bg-white p-6 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <h2 className="text-lg font-bold">Оберіть ракурс</h2>
        <p className="text-xs text-ink-soft">Перетягніть фото мишкою, колесо мишки або повзунок — збільшити</p>
        <div
          className="relative mx-auto cursor-grab touch-none select-none overflow-hidden rounded-full bg-panel ring-4 ring-accent-soft active:cursor-grabbing"
          style={{ width: VIEW, height: VIEW }}
          onPointerDown={(e) => {
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) setPos(clamp({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }));
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          onWheel={(e) => setZoomSafe(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))}
        >
          {img ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt=""
              draggable={false}
              className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              style={{ width: dw, height: dh, transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))` }}
            />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-sm text-ink-soft">Завантаження…</span>
          )}
        </div>
        <label className="flex items-center gap-3 text-sm">
          <span className="text-ink-soft">−</span>
          <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoomSafe(Number(e.target.value))} className="flex-1 accent-[var(--color-accent-strong)]" aria-label="Масштаб" />
          <span className="text-ink-soft">+</span>
        </label>
        <div className="flex justify-center gap-2">
          <button type="button" disabled={!img} onClick={save} className="rounded-xl bg-accent px-5 py-2.5 text-sm font-semibold text-on-accent disabled:opacity-50">
            Зберегти фото
          </button>
          <button type="button" onClick={onCancel} className="rounded-xl px-5 py-2.5 text-sm text-ink-soft hover:bg-panel">
            Скасувати
          </button>
        </div>
      </div>
    </div>
  );
}
