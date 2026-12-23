import Link from '@/components/link';
import { School } from 'lucide-react';

// Мінімум даних вузу для значка з логотипом
export type UniBrief = { id: string; name: string; short_name: string | null; logo_path?: string | null; logo_updated_at?: string | null };
export const UNI_BRIEF_COLUMNS = 'id, name, short_name, logo_path, logo_updated_at';

export const uniLogoSrc = (u: UniBrief) => `/api/university-photo/${u.id}?logo=1&v=${encodeURIComponent(u.logo_updated_at ?? '')}`;

// Маленький логотип вузу; якщо логотипа немає — значок «школа»
export function UniLogo({ uni, size = 20, className = '' }: { uni: UniBrief; size?: number; className?: string }) {
  return (
    <span
      className={`inline-grid shrink-0 place-items-center overflow-hidden rounded-md bg-white ring-1 ring-line ${className}`}
      style={{ width: size, height: size }}
      aria-hidden
    >
      {uni.logo_path ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={uniLogoSrc(uni)} alt="" className="h-full w-full object-contain p-[1px]" loading="lazy" />
      ) : (
        <School className="text-accent-strong opacity-60" style={{ width: size * 0.65, height: size * 0.65 }} />
      )}
    </span>
  );
}

// Назва вузу з маленьким логотипом (за замовчуванням — посилання на картку вузу)
export function UniTag({ uni, link = true, full = false, className = '' }: { uni: UniBrief; link?: boolean; full?: boolean; className?: string }) {
  const name = full ? uni.name : uni.short_name || uni.name;
  const body = (
    <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full bg-panel py-0.5 pl-0.5 pr-2.5 text-xs font-semibold text-ink ${className}`}>
      <UniLogo uni={uni} size={18} className="rounded-full" />
      <span className="truncate">{name}</span>
    </span>
  );
  return link ? (
    <Link href={`/universities/${uni.id}`} className="inline-flex max-w-full transition hover:-translate-y-0.5" title={uni.name}>
      {body}
    </Link>
  ) : (
    body
  );
}
