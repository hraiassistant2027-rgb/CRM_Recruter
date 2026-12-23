'use client';
import NextLink, { useLinkStatus } from 'next/link';
import type { ComponentProps } from 'react';
import { createPortal } from 'react-dom';

// Смужка вгорі екрана, поки сервер готує сторінку: одразу видно, що клік спрацював
function PendingBar() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return createPortal(<div className="nav-progress" role="progressbar" aria-label="Сторінка завантажується" />, document.body);
}

// Посилання CRM. Next.js сам завантажує наперед кожне посилання, яке видно на екрані: одна відкрита сторінка
// робила 12–24 зайві запити до сервера. Тут це вимкнено — сторінка вантажиться лише після кліку.
// Використовуйте цей компонент замість next/link.
export default function Link({ children, prefetch = false, ...props }: ComponentProps<typeof NextLink>) {
  return (
    <NextLink prefetch={prefetch} {...props}>
      {children}
      <PendingBar />
    </NextLink>
  );
}
