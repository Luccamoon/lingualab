// Password hashing, session tokens and input rules. Server-only; node:crypto only.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);
const KEY_LEN = 64;

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
export const MIN_PASSWORD_LEN = 8;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

/** Returns an error message, or null when the username is acceptable. */
export function validateUsername(raw: string): string | null {
  return USERNAME_RE.test(normalizeUsername(raw))
    ? null
    : 'Username must be 3-20 characters: a-z, 0-9, underscore.';
}

/** Returns an error message, or null when the password is acceptable. */
export function validatePassword(raw: string): string | null {
  return typeof raw === 'string' && raw.length >= MIN_PASSWORD_LEN
    ? null
    : `Password must be at least ${MIN_PASSWORD_LEN} characters.`;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = (await scrypt(password, salt, KEY_LEN)) as Buffer;
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const key = (await scrypt(password, Buffer.from(saltHex, 'hex'), KEY_LEN)) as Buffer;
  const expected = Buffer.from(keyHex, 'hex');
  return key.length === expected.length && timingSafeEqual(key, expected);
}

/** 32 random bytes, URL-safe. Only its SHA-256 is ever stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
