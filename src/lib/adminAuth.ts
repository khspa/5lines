import crypto from 'node:crypto';
import { cookies } from 'next/headers';

export const ADMIN_COOKIE_NAME = 'sway_admin_session';
export const ADMIN_SESSION_MAX_AGE_SEC = 60 * 60 * 24; // 24 hours

function getAdminPassword(): string | null {
  const value = process.env.ADMIN_PASSWORD;
  if (!value || !value.trim()) return null;
  return value.trim();
}

export function isAdminPasswordConfigured(): boolean {
  return getAdminPassword() !== null;
}

function sha256(input: string): Buffer {
  return crypto.createHash('sha256').update(input, 'utf8').digest();
}

function signPayload(payload: string, secret: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(payload, 'utf8')
    .digest('base64url');
}

export function verifyAdminPassword(candidate: string): boolean {
  const expected = getAdminPassword();
  if (!expected || !candidate) return false;
  const a = sha256(candidate.trim());
  const b = sha256(expected);
  return crypto.timingSafeEqual(a, b);
}

export function createAdminSessionToken(): string | null {
  const secret = getAdminPassword();
  if (!secret) return null;
  const issuedAt = String(Date.now());
  const nonce = crypto.randomBytes(16).toString('base64url');
  const payload = `${issuedAt}.${nonce}`;
  const sig = signPayload(payload, secret);
  return `${payload}.${sig}`;
}

export function verifyAdminSessionToken(token: string | undefined): boolean {
  const secret = getAdminPassword();
  if (!secret || !token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [issuedAtRaw, nonce, providedSig] = parts;
  if (!issuedAtRaw || !nonce || !providedSig) return false;

  const issuedAt = Number(issuedAtRaw);
  if (!Number.isFinite(issuedAt)) return false;
  const ageMs = Date.now() - issuedAt;
  if (ageMs < -60_000 || ageMs > ADMIN_SESSION_MAX_AGE_SEC * 1000) {
    return false;
  }

  const expectedSig = signPayload(`${issuedAtRaw}.${nonce}`, secret);
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function isAdminAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(ADMIN_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token);
}

export function getAdminCookieOptions(maxAgeSec = ADMIN_SESSION_MAX_AGE_SEC) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: maxAgeSec,
  };
}
