// Password hashing, session tokens and input rules. Server-only; node:crypto only.
// The hashing primitives live in password-hash.mjs so the app and scripts/reset-password.mjs
// cannot drift apart.
import { createHash, randomBytes } from 'node:crypto';
import { MIN_PASSWORD_LEN, hashPassword, verifyPassword } from './password-hash.mjs';

export { MIN_PASSWORD_LEN, hashPassword, verifyPassword };

export const USERNAME_RE = /^[a-z0-9_]{3,20}$/;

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

/** 32 random bytes, URL-safe. Only its SHA-256 is ever stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
