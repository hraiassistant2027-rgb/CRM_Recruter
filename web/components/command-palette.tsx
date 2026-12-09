'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Briefcase, Search, Sparkles, User } from 'lucide-react';
import { quickSearch, type QuickResult } from '@/app/(app)/search-actions';
import { VACANCY_STATUS_LABELS } from '@/lib/vacancies';

type Item = { key: string; href: string; icon: 'user' | 'vacancy' | 'skill'; title: string; sub: string };

const ICON = { user: User, vacancy: Briefcase, skill: Sparkles };

// Швидкий пошук по всій CRM: Ctrl+K (або ⌘K) — кандидати, вакансії, навички
export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [res, setRes] = useState<QuickResult | null>(null);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const close = useCallback(() => {
    setOpen(false);
    setQ('');
    setRes(null);
    setActive(0);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K' || e.code === 'KeyK')) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    const onOpen = () => setOpen(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('open-quick-search', onOpen);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('open-quick-search', onOpen);
    };
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) {
      setRes(null);
      return;
    }
    const id = ++seq.current;
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await quickSearch(q).catch(() => null);
      if (id === seq.current) {
        setRes(r);
        setActive(0);
        setLoading(false);
      }
    }, 220);
    return () => clearTimeout(t);
  }, [q]);

  if (!open) return null;

  const items: Item[] = [
    ...(res?.candidates ?? []).map((c) => ({
      key: `c${c.id}`,
      href: `/candidates/${c.id}`,
      icon: 'user' as const,
      title: c.name,
      sub: [c.position, c.city, c.phone].filter(Boolean).join(' · '),
    })),
    ...(res?.vacancies ?? []).map((v) => ({
      key: `v${v.id}`,
      href: `/vacancies/${v.id}`,
      icon: 'vacancy' as const,
      title: v.title,
      sub: `Вакансія · ${VACANCY_STATUS_LABELS[v.status] ?? v.status}`,
    })),
    ...(res?.skills ?? []).map((s) => ({
      key: `s${s.skill}`,
      href: `/candidates?q=${encodeURIComponent(s.skill)}`,
      icon: 'skill' as const,
      title: s.skill,
      sub: `Навичка · кандидатів: ${s.count}`,
    })),
  ];
  const go = (it: Item | undefined) => {
    if (!it) return;
    close();
    router.push(it.href);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center bg-black/30 px-4 pt-[12vh]" onClick={close}>
      <div role="dialog" aria-label="Швидкий пошук" className="w-full max-w-xl overflow-hidden rounded-3xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <Search className="h-5 w-5 text-ink-soft" aria-hidden />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((a) => Math.min(items.length - 1, a + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((a) => Math.max(0, a - 1));
              } else if (e.key === 'Enter') go(items[active]);
            }}
            placeholder="Кандидат, телефон, вакансія або навичка…"
            aria-label="Що шукаємо"
            className="flex-1 bg-transparent text-base outline-none placeholder:text-ink-soft"
          />
          <kbd className="rounded-md border border-line px-1.5 py-0.5 text-[10px] text-ink-soft">Esc</kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-2">
          {q.trim().length < 2 && <p className="px-3 py-6 text-center text-sm text-ink-soft">Введіть щонайменше 2 символи</p>}
          {q.trim().length >= 2 && !loading && items.length === 0 && <p className="px-3 py-6 text-center text-sm text-ink-soft">Нічого не знайдено</p>}
          {loading && items.length === 0 && <p className="px-3 py-6 text-center text-sm text-ink-soft">Шукаємо…</p>}
          <ul>
            {items.map((it, i) => {
              const Icon = ICON[it.icon];
              return (
                <li key={it.key}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(it)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left ${i === active ? 'bg-accent-soft' : ''}`}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-accent-strong" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{it.title}</span>
                      {it.sub && <span className="block truncate text-xs text-ink-soft">{it.sub}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <p className="border-t border-line px-5 py-2 text-[11px] text-ink-soft">↑ ↓ — вибір · Enter — відкрити · Ctrl+K — відкрити/закрити пошук</p>
      </div>
    </div>
  );
}

// Кнопка в шапці — для тих, хто не користується клавіатурою
export function QuickSearchButton() {
  return (
    <>
    {/* Телефон: лише значок */}
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event('open-quick-search'))}
      className="rounded-xl bg-white p-2 text-ink shadow-card hover:bg-panel md:hidden"
      aria-label="Пошук"
    >
      <Search className="h-5 w-5" aria-hidden />
    </button>
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event('open-quick-search'))}
      className="hidden items-center gap-2 rounded-xl bg-white px-3.5 py-2 text-sm text-ink-soft shadow-card hover:bg-panel hover:text-ink md:inline-flex"
      title="Швидкий пошук (Ctrl+K)"
    >
      <Search className="h-4 w-4" aria-hidden />
      Пошук
      <kbd className="rounded border border-line px-1 text-[10px]">Ctrl K</kbd>
    </button>
    </>
  );
}
