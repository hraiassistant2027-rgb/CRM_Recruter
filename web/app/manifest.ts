import type { MetadataRoute } from 'next';

// Застосунок на телефоні: «Додати на головний екран» ставить іконку CRM,
// і вона відкривається на весь екран без адресного рядка (PWA, без магазинів застосунків).
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'KAN Talent CRM',
    short_name: 'KAN Talent',
    description: 'Система рекрутингу KAN Talent',
    lang: 'uk',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f2f3f6',
    theme_color: '#344a73',
    icons: [
      { src: '/pwa/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/pwa/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/pwa/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Мої задачі', url: '/tasks', icons: [{ src: '/pwa/icon-192.png', sizes: '192x192' }] },
      { name: 'Календар', url: '/calendar', icons: [{ src: '/pwa/icon-192.png', sizes: '192x192' }] },
      { name: 'База кандидатів', url: '/candidates', icons: [{ src: '/pwa/icon-192.png', sizes: '192x192' }] },
    ],
  };
}
