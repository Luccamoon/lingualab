import { describe, expect, it } from 'vitest';
import {
  hashPassword,
  hashToken,
  newSessionToken,
  normalizeUsername,
  validatePassword,
  validateUsername,
  verifyPassword,
} from '../src/lib/server/password';

describe('password hashing', () => {
  it('round-trips a correct password', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword('correct horse battery', hash)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const hash = await hashPassword('correct horse battery');
    expect(await verifyPassword('wrong password', hash)).toBe(false);
  });

  it('salts, so the same password hashes differently twice', async () => {
    expect(await hashPassword('same password')).not.toBe(await hashPassword('same password'));
  });

  it('never verifies the disabled-account marker', async () => {
    expect(await verifyPassword('anything', '!disabled')).toBe(false);
  });
});

describe('input rules', () => {
  it('normalizes usernames to lowercase and trims', () => {
    expect(normalizeUsername('  Alice_01 ')).toBe('alice_01');
  });

  it('accepts 3-20 chars of a-z, 0-9, underscore', () => {
    expect(validateUsername('alice_01')).toBeNull();
    expect(validateUsername('ab')).not.toBeNull();
    expect(validateUsername('has space')).not.toBeNull();
    expect(validateUsername('a'.repeat(21))).not.toBeNull();
  });

  it('requires at least 8 password characters', () => {
    expect(validatePassword('12345678')).toBeNull();
    expect(validatePassword('1234567')).not.toBeNull();
  });
});

describe('session tokens', () => {
  it('hashes deterministically and never equals the raw token', () => {
    const token = newSessionToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(token);
    expect(token.length).toBeGreaterThanOrEqual(40);
  });
});
