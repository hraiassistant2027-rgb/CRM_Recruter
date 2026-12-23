import type { Metadata } from 'next';
import Link from '@/components/link';
import { notFound } from 'next/navigation';
import { ArrowRight } from 'lucide-react';
import { requireSession } from '@/lib/auth';
import { loadMenu } from '@/lib/menu-server';
import { MENU_GROUPS, groupTiles } from '@/lib/menu-groups';
import { MenuIcon } from '@/components/icons';
import { PageHeader } from '@/components/ui';

type Props = { params: Promise<{ group: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { group } = await params;
  return { title: MENU_GROUPS.find((g) => g.key === group)?.name ?? 'Розділ' };
}

// Сторінка групи меню: великі плитки підрозділів, доступних користувачу
export default async function MenuGroupPage({ params }: Props) {
  const { group: key } = await params;
  const group = MENU_GROUPS.find((g) => g.key === key);
  if (!group) notFound();
  const session = await requireSession();
  const tiles = groupTiles(group, await loadMenu(session.permissions));
  if (!tiles.length) notFound();

  return (
    <>
      <PageHeader title={group.name} description={group.description} />
      <div className={`grid gap-4 md:gap-5 sm:grid-cols-2 ${tiles.length === 3 ? 'xl:grid-cols-3' : ''}`}>
        {tiles.map((t) => (
          <Link
            key={t.id}
            href={t.href}
            className="section-tile glass group relative flex min-h-44 flex-col overflow-hidden rounded-3xl bg-white p-6 shadow-card transition duration-200 hover:-translate-y-1 hover:shadow-lg focus-visible:-translate-y-1 md:min-h-52 md:p-7"
          >
            {/* Великий напівпрозорий значок у куті — прикраса плитки */}
            <MenuIcon name={t.icon} className="pointer-events-none absolute -bottom-6 -right-6 h-40 w-40 text-accent-strong opacity-[0.07] transition-transform duration-300 group-hover:scale-110" />
            <span className="nav-active mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-soft text-accent-strong shadow-[inset_0_0_0_1px_rgb(255_255_255/0.6)]">
              <MenuIcon name={t.icon} className="h-7 w-7" />
            </span>
            <h2 className="text-xl font-bold tracking-tight text-ink md:text-2xl">{t.name}</h2>
            <p className="mt-1.5 max-w-md text-sm text-ink-soft">{t.text}</p>
            <span className="mt-auto inline-flex items-center gap-1.5 pt-4 text-sm font-semibold text-accent-strong">
              Відкрити
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden />
            </span>
          </Link>
        ))}
      </div>
    </>
  );
}
