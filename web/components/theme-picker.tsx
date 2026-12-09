'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';
import { UI_COOKIE, UI_THEMES, type UiTheme } from '@/lib/ui-theme';

// Вибір теми оформлення: застосовується одразу, запам'ятовується в браузері
// menuClassName — інше розташування списку (у меню телефона — знизу на всю ширину)
export function ThemePicker({ initial, menuClassName }: { initial: UiTheme | null; menuClassName?: string }) {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState<string>(initial ?? 'classic');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const pick = (code: string) => {
    setCur(code);
    if (code === 'classic') delete document.documentElement.dataset.ui;
    else document.documentElement.dataset.ui = code;
    document.cookie = `${UI_COOKIE}=${code}; path=/; max-age=31536000; samesite=lax`;
  };
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="menu"
        title="Тема оформлення"
        aria-label="Тема оформлення"
        className="rounded-xl bg-white p-2 text-ink shadow-card hover:bg-panel"
      >
        <Palette className="h-5 w-5" />
      </button>
      {open && (
        <div role="menu" className={`${menuClassName ?? 'absolute right-0 z-50 mt-2 w-72'} rounded-3xl bg-white p-2 shadow-lg ring-1 ring-line`}>
          <p className="px-2 pb-1 pt-1 text-xs font-semibold uppercase tracking-wide text-ink-soft">Тема оформлення</p>
          {UI_THEMES.map((t) => (
            <button
              key={t.code}
              type="button"
              role="menuitemradio"
              aria-checked={cur === t.code}
              onClick={() => pick(t.code)}
              className={`flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left text-sm hover:bg-panel ${cur === t.code ? 'bg-panel' : ''}`}
            >
              <span className="relative h-9 w-12 shrink-0 overflow-hidden rounded-lg ring-1 ring-line" style={{ background: t.swatch[0] }} aria-hidden>
                <span className="absolute bottom-1 left-1 h-4 w-6 rounded" style={{ background: t.swatch[1] }} />
                <span className="absolute right-1 top-1 h-3 w-3 rounded-full" style={{ background: t.swatch[2] }} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{t.name}</span>
                <span className="block truncate text-xs text-ink-soft">{t.note}</span>
              </span>
              {cur === t.code && <Check className="h-4 w-4 text-accent-strong" aria-hidden />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
