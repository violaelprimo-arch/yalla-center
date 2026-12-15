export const CSP_MODE = 'enforce' as const;

export const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://apis.google.com https://accounts.google.com https://www.gstatic.com https://www.googleapis.com https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/ https://challenges.cloudflare.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.googleusercontent.com https://firebasestorage.googleapis.com https://storage.googleapis.com https://img.youtube.com https://i.ytimg.com https://images.unsplash.com",
  "connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.cloudfunctions.net https://yalla-center.firebaseapp.com https://accounts.google.com https://www.google-analytics.com https://content-firebaseappcheck.googleapis.com https://challenges.cloudflare.com",
  "frame-src 'self' https://yalla-center.firebaseapp.com https://accounts.google.com https://www.youtube-nocookie.com https://www.youtube.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/ https://challenges.cloudflare.com",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
  'report-uri /api/security/csp-report',
].join('; ');

export const SECURITY_HEADERS: Record<string, string> = {
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(self), microphone=(), geolocation=()',
  'Content-Security-Policy': CSP_DIRECTIVES,
};

export function isPortalHtmlPath(pathname: string): boolean {
  if (pathname.startsWith('/api/') || pathname.startsWith('/_next/')) {
    return false;
  }
  return (
    pathname === '/owner' ||
    pathname.startsWith('/owner/') ||
    pathname.startsWith('/center/') ||
    pathname === '/teacher' ||
    pathname.startsWith('/teacher/') ||
    pathname === '/login' ||
    pathname.startsWith('/login/') ||
    pathname === '/auth/refresh' ||
    pathname.startsWith('/auth/refresh/')
  );
}

export function applySecurityHeaders<T extends Response>(response: T, pathname: string): T {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(key, value);
  }
  if (isPortalHtmlPath(pathname)) {
    response.headers.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  }
  return response;
}
