import type { Metadata, Viewport } from 'next';
import { Fira_Sans } from 'next/font/google';
import { cookies } from 'next/headers';
import './globals.css';
import { UI_COOKIE, UI_THEMES, uiThemeOf } from '@/lib/ui-theme';

// Шрифт інтерфейсу (як у зразку дизайну), з кирилицею
const fira = Fira_Sans({ subsets: ['latin', 'cyrillic'], weight: ['400', '500', '600', '700'], variable: '--font-fira', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'KAN Talent', template: '%s · KAN Talent' },
  description: 'Система рекрутингу',
  robots: { index: false, follow: false },
  // Встановлення на телефон: іконка на головному екрані, відкриття на весь екран
  applicationName: 'KAN Talent',
  appleWebApp: { capable: true, title: 'KAN Talent', statusBarStyle: 'default' },
  icons: { icon: '/pwa/icon-192.png', apple: '/pwa/apple-touch-icon.png' },
  formatDetection: { telephone: false },
};

// Колір смуги стану телефона — під фон обраної теми; viewport-fit=cover — для iPhone з «чубчиком»
export async function generateViewport(): Promise<Viewport> {
  const ui = uiThemeOf((await cookies()).get(UI_COOKIE)?.value);
  return {
    width: 'device-width',
    initialScale: 1,
    // iPhone не збільшує сторінку при натисканні на поле вводу (шрифти полів лишаються такими, як у дизайні).
    // Збільшити двома пальцями на iPhone все одно можна.
    maximumScale: 1,
    viewportFit: 'cover',
    themeColor: UI_THEMES.find((t) => t.code === (ui ?? 'classic'))?.swatch[0] ?? '#f2f3f6',
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const ui = uiThemeOf((await cookies()).get(UI_COOKIE)?.value);
  return (
    <html lang="uk" className={fira.variable} data-ui={ui ?? undefined}>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
