import type { Metadata, Viewport } from 'next';
import { Cairo } from 'next/font/google';
import './globals.css';
import { MotionRootProvider } from '@/components/providers/motion-root-provider';
import { PwaProvider } from '@/components/providers/pwa-provider';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['300', '400', '500', '600', '700', '800', '900'],
  variable: '--font-cairo',
  display: 'swap',
});

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://yalla-center.fathyelprimo.workers.dev';
const SITE_TITLE = 'يلا سنتر — Yalla Center | منصة إدارة المراكز التعليمية';
const SITE_DESCRIPTION =
  'المنصة المتكاملة لإدارة المراكز التعليمية في مصر والعالم العربي، الحضور السريع، حسابات المدرسين بنظامي السنتر والبرايفت، وبنك الأسئلة التوليدي.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    locale: 'ar_EG',
    url: '/',
    siteName: 'يلا سنتر — Yalla Center',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [
      {
        url: '/brand/og-cover.png',
        width: 1200,
        height: 630,
        alt: 'يلا سنتر — Yalla Center',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: ['/brand/og-cover.png'],
  },
  manifest: '/manifest.json',
  icons: {
    icon: '/brand/yalla-center-icon.png',
    apple: '/brand/yalla-center-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F8FAFC' },
    { media: '(prefers-color-scheme: dark)', color: '#070B19' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

const themeScript = `
  (function() {
    try {
      var storedTheme = localStorage.getItem('yalla-theme');
      var prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      if (storedTheme === 'dark' || (!storedTheme && prefersDark)) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    } catch (e) {}
  })();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl" className={cairo.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen bg-background font-sans text-foreground antialiased selection:bg-brand-cyan-500 selection:text-white">
        <PwaProvider />
        <MotionRootProvider>{children}</MotionRootProvider>
      </body>
    </html>
  );
}
