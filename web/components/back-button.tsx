'use client';
import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';

// «Назад» — до попереднього розділу. Якщо всередині CRM ще не було переходів
// (сторінку відкрили напряму або оновили) — на рівень вище.
export function BackButton() {
  const pathname = usePathname();
  const router = useRouter();
  const visits = useRef(0);
  useEffect(() => {
    visits.current += 1;
  }, [pathname]);
  if (pathname === '/') return null;
  const up = pathname.split('/').slice(0, -1).join('/');
  // /sections без групи — не сторінка, тож зі сторінки групи «Назад» веде на головну
  const parent = !up || up === '/sections' ? '/' : up;
  return (
    <button
      type="button"
      onClick={() => (visits.current > 1 ? router.back() : router.push(parent))}
      className="inline-flex items-center gap-1.5 rounded-xl bg-white p-2 text-sm font-medium text-ink shadow-card hover:bg-panel md:px-3.5"
      title="Повернутися до попереднього розділу"
      aria-label="Назад"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      <span className="hidden md:inline">Назад</span>
    </button>
  );
}
