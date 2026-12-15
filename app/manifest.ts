import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'يلا سنتر — Yalla Center',
    short_name: 'يلا سنتر',
    description: 'المنصة المتكاملة لإدارة المراكز التعليمية والحضور السريع وحسابات المعلمين',
    start_url: '/login',
    scope: '/',
    display: 'standalone',
    dir: 'rtl',
    lang: 'ar',
    background_color: '#070B19',
    theme_color: '#00A3FF',
    icons: [
      {
        src: '/brand/yalla-center-icon.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/brand/yalla-center-icon.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
