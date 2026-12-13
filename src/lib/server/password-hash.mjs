// Password hashing primitives shared by the app (src/lib/server/password.ts) and the
// operator scripts (scripts/reset-password.mjs). Plain ESM and node:crypto only, so the
// two sides cannot drift: change a parameter here and both follow.
import { randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCb);

export const PASSWORD_SCHEME = 'scrypt';
export const SALT_BYTES = 16;
export const KEY_LEN = 64;
export const MIN_PASSWORD_LEN = 8;

/** Stored format: `scrypt$<salt hex>$<key hex>`. */
export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const key = await scrypt(password, salt, KEY_LEN);
  return `${PASSWORD_SCHEME}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltHex, keyHex] = stored.split('$');
  if (scheme !== PASSWORD_SCHEME || !saltHex || !keyHex) return false;
  const key = await scrypt(password, Buffer.from(saltHex, 'hex'), KEY_LEN);
  const expected = Buffer.from(keyHex, 'hex');
  return key.length === expected.length && timingSafeEqual(key, expected);
}
