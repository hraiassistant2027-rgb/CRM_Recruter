'use client';
import { useRef, useState, useTransition } from 'react';
import { Camera } from 'lucide-react';
import { removeAvatar, uploadAvatar } from '@/app/(app)/profile/avatar-actions';
import { Avatar } from '@/components/avatar';

// Кружечок з фото: клік — обрати фото (JPG, PNG, WebP до 3 МБ)
export function AvatarUpload({ userId, name, version, size = 72, canEdit }: { userId: string; name: string; version: string | null; size?: number; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [v, setV] = useState(version);
  const [error, setError] = useState<string | null>(null);
  const [busy, start] = useTransition();
  if (!canEdit) return <Avatar id={userId} name={name} version={v} size={size} />;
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
        <Avatar id={userId} name={name} version={v} size={size} />
        <span className={`absolute inset-0 flex items-center justify-center rounded-full bg-ink/45 text-white transition-opacity ${busy ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}>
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
          const fd = new FormData();
          fd.set('file', file);
          start(async () => {
            const r = await uploadAvatar(userId, fd);
            if (r.error) setError(r.error);
            else {
              setError(null);
              setV(r.version ?? String(Date.now()));
            }
          });
        }}
      />
      {v && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            start(async () => {
              const r = await removeAvatar(userId);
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
    </div>
  );
}
