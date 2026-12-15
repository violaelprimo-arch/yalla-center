export interface SanitizedErrorPayload {
  message: string;
  name: string;
  stack?: string;
  source: 'client' | 'server';
  route?: string;
  release?: string;
  timestamp: string;
  tags?: Record<string, string>;
}

const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const EGYPT_PHONE_RE = /(?:\+?2)?01[0125]\d{8}/g;
const BEARER_RE = /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const JWT_RE = /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g;

const SENSITIVE_KEYS = new Set([
  'email',
  'phone',
  'guardianphone',
  'password',
  'token',
  'idtoken',
  'authorization',
  'cookie',
  'secret',
  'fullname',
  'studentcode',
  'uid',
  'userid',
]);

export function scrubPiiText(input: string): string {
  return String(input || '')
    .replace(BEARER_RE, 'Bearer [REDACTED]')
    .replace(JWT_RE, '[REDACTED_JWT]')
    .replace(EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(EGYPT_PHONE_RE, '[REDACTED_PHONE]');
}

export function scrubPiiObject<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return scrubPiiText(value) as unknown as T;
  if (Array.isArray(value)) return value.map((item) => scrubPiiObject(item)) as unknown as T;
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.trim().toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = scrubPiiObject(v);
      }
    }
    return out as T;
  }
  return value;
}

export function parseSentryDsn(dsn: string): {
  envelopeUrl: string;
  publicKey: string;
} | null {
  try {
    const url = new URL(dsn.trim());
    const publicKey = url.username;
    const projectId = url.pathname.replace(/^\/+/, '').split('/')[0];
    if (!publicKey || !projectId) return null;
    return {
      envelopeUrl: `${url.protocol}//${url.host}/api/${projectId}/envelope/`,
      publicKey,
    };
  } catch {
    return null;
  }
}

export function buildSanitizedErrorPayload(
  err: unknown,
  context: { source: 'client' | 'server'; route?: string; tags?: Record<string, string> }
): SanitizedErrorPayload {
  const errorObj = err instanceof Error ? err : new Error(String(err || 'Unknown error'));
  return {
    name: scrubPiiText(errorObj.name || 'Error'),
    message: scrubPiiText(errorObj.message || 'Unexpected error').slice(0, 500),
    stack: errorObj.stack ? scrubPiiText(errorObj.stack).slice(0, 2000) : undefined,
    source: context.source,
    route: context.route ? scrubPiiText(context.route) : undefined,
    timestamp: new Date().toISOString(),
    tags: context.tags ? scrubPiiObject(context.tags) : undefined,
  };
}

export async function reportErrorToSentry(
  err: unknown,
  context: { source: 'client' | 'server'; route?: string; tags?: Record<string, string> },
  options?: { dsn?: string; fetchImpl?: typeof fetch }
): Promise<{ sent: boolean; payload: SanitizedErrorPayload }> {
  const payload = buildSanitizedErrorPayload(err, context);
  const rawDsn =
    options?.dsn?.trim() ||
    process.env.SENTRY_DSN?.trim() ||
    process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() ||
    '';

  const parsed = rawDsn ? parseSentryDsn(rawDsn) : null;
  if (!parsed) {
    // Log only sanitized metadata without PII when DSN is not configured
    console.error('[yalla-observability]', JSON.stringify(payload));
    return { sent: false, payload };
  }

  const eventId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}0000000000000000`.slice(0, 32);

  const envelopeHeader = JSON.stringify({ event_id: eventId, dsn: rawDsn });
  const itemHeader = JSON.stringify({ type: 'event' });
  const eventBody = JSON.stringify({
    event_id: eventId,
    timestamp: payload.timestamp,
    level: 'error',
    platform: context.source === 'client' ? 'javascript' : 'node',
    tags: { source: payload.source, ...(payload.tags || {}) },
    request: payload.route ? { url: payload.route } : undefined,
    exception: {
      values: [{ type: payload.name, value: payload.message }],
    },
  });

  const envelope = `${envelopeHeader}\n${itemHeader}\n${eventBody}`;
  const doFetch = options?.fetchImpl ?? fetch;

  try {
    const res = await doFetch(parsed.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_key=${parsed.publicKey}, sentry_client=yalla-center/1.0`,
      },
      body: envelope,
    });
    return { sent: res.ok, payload };
  } catch {
    return { sent: false, payload };
  }
}
