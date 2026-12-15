// Edge-compatible HMAC-SHA256 cookie signer/verifier for 2FA TOTP sessions

function getCookieSecret(): string {
  return (
    process.env.AUTH_2FA_SECRET?.trim() ||
    process.env.FIREBASE_ADMIN_PRIVATE_KEY?.slice(0, 64) ||
    'yalla-center-2fa-fallback-secret'
  );
}

async function hmacSha256Hex(payload: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(getCookieSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function signTotpVerifiedCookie(uid: string, ttlSeconds = 43200): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${uid}.${exp}`;
  const sig = await hmacSha256Hex(payload);
  return `${payload}.${sig}`;
}

export async function verifyTotpVerifiedCookie(
  cookieVal: string | undefined,
  expectedUid: string
): Promise<boolean> {
  if (!cookieVal) return false;
  const parts = cookieVal.split('.');
  if (parts.length !== 3) return false;
  const [uid, expStr, sig] = parts;
  if (uid !== expectedUid) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expectedSig = await hmacSha256Hex(`${uid}.${expStr}`);
  if (sig.length !== expectedSig.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) {
    diff |= sig.charCodeAt(i) ^ expectedSig.charCodeAt(i);
  }
  return diff === 0;
}
