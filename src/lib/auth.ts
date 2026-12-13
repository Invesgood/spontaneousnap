import crypto from 'node:crypto';
import type { AstroCookies } from 'astro';
import { ADMIN_PASSWORD, SESSION_SECRET } from 'astro:env/server';

const COOKIE = 'sn_session';
const MAX_AGE = 60 * 60 * 24 * 30; // 30 hari

const sign = (value: string) => crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');

const sha = (s: string) => crypto.createHash('sha256').update(s).digest();

export function checkPassword(input: string): boolean {
  return crypto.timingSafeEqual(sha(input), sha(ADMIN_PASSWORD));
}

export function startSession(cookies: AstroCookies): void {
  const exp = String(Math.floor(Date.now() / 1000) + MAX_AGE);
  cookies.set(COOKIE, `${exp}.${sign(exp)}`, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: import.meta.env.PROD,
    maxAge: MAX_AGE,
  });
}

export function endSession(cookies: AstroCookies): void {
  cookies.delete(COOKIE, { path: '/' });
}

export function isAuthed(cookies: AstroCookies): boolean {
  const raw = cookies.get(COOKIE)?.value;
  if (!raw) return false;
  const [exp, sig] = raw.split('.');
  if (!exp || !sig) return false;
  const expected = sign(exp);
  if (sig.length !== expected.length) return false;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  return Number(exp) > Date.now() / 1000;
}
