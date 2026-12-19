import type { Metadata, Viewport } from 'next';
import { Alexandria, Cairo } from 'next/font/google';
import './globals.css';
import { MotionRootProvider } from '@/components/providers/motion-root-provider';

const cairo = Cairo({
  subsets: ['arabic', 'latin'],
  weight: ['300', '400', '500', '600', '700', '800', '900'],
  variable: '--font-cairo',
  display: 'swap',
});

const alexandria = Alexandria({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700', '800', '900'],
  variable: '--font-alexandria',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'يلا سنتر — Yalla Center | منصة إدارة المراكز التعليمية',
  description: 'المنصة المتكاملة لإدارة المراكز التعليمية في مصر والعالم العربي، الحضور السريع، حسابات المدرسين بنظامي السنتر والبرايفت، وبنك الأسئلة التوليدي.',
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
  maximumScale: 1,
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
    <html lang="ar" dir="rtl" className={`${cairo.variable} ${alexandria.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-screen bg-[#F4F7FE] dark:bg-background font-sans text-[#0C1B3A] dark:text-foreground antialiased selection:bg-[#1657F6] selection:text-white">
        <MotionRootProvider>{children}</MotionRootProvider>
      </body>
    </html>
  );
}
