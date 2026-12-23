import type { NextConfig } from 'next';

// microphone=(self) — голосове введення задач на нашому сайті (без нього телефон не дає мікрофон)
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(), payment=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // Резюме до 20 МБ завантажуються через серверні дії
  // preloadEntriesOnStart: false — не завантажувати всі сторінки в пам'ять одразу під час запуску:
  // на малому сервері Render це з'їдає пам'ять і процесор, і сервер може перезапускатися (502)
  experimental: { preloadEntriesOnStart: false, serverActions: { bodySizeLimit: '21mb' }, middlewareClientMaxBodySize: '21mb' },
  // Бібліотеки читання PDF/DOCX працюють лише на сервері, не збираємо їх у пакет
  serverExternalPackages: ['mammoth', 'unpdf', 'pdf-lib', '@pdf-lib/fontkit', 'jszip', 'web-push'],
  async headers() {
    return [
      // Банери, логотипи й іконки: браузер бере їх зі своєї пам'яті, а не питає сервер на кожній сторінці.
      // Замінили картинку банера — змініть ?v=… у посиланні
      { source: '/:dir(banners|kira|help|pwa)/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
      { source: '/:file(logo-icon|homehub-icon|homehub-logo).png', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
      // Service worker push-сповіщень: браузер завжди бере свіжу версію
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }] },
      // Файли резюме показуються у вбудованому вікні поруч із карткою — лише на нашому ж сайті
      { source: '/((?!api/documents/).*)', headers: securityHeaders },
      {
        source: '/api/documents/:path*',
        headers: [
          ...securityHeaders.filter((h) => h.key !== 'X-Frame-Options' && h.key !== 'Content-Security-Policy'),
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
    ];
  },
};

export default nextConfig;
