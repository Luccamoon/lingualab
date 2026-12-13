import { beforeEach, describe, expect, it, vi } from 'vitest';

const findUnique = vi.fn();
const remove = vi.fn();

vi.mock('../src/lib/server/prisma', () => ({
  prisma: {
    authSession: {
      findUnique: (...args: unknown[]) => findUnique(...args),
      delete: (...args: unknown[]) => remove(...args),
      create: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}));

import { UnauthorizedError, requireUser, userFromToken } from '../src/lib/server/auth';
import { hashToken, newSessionToken } from '../src/lib/server/password';

const future = new Date(Date.now() + 60_000);
const past = new Date(Date.now() - 60_000);

beforeEach(() => {
  findUnique.mockReset();
  remove.mockReset();
});

describe('userFromToken', () => {
  it('returns the user for a live session', async () => {
    const token = newSessionToken();
    findUnique.mockResolvedValue({
      id: hashToken(token),
      userId: 'u1',
      expiresAt: future,
      user: { id: 'u1', username: 'alice' },
    });
    expect(await userFromToken(token)).toEqual({ id: 'u1', username: 'alice' });
  });

  it('returns null and deletes an expired session', async () => {
    const token = newSessionToken();
    findUnique.mockResolvedValue({
      id: hashToken(token),
      userId: 'u1',
      expiresAt: past,
      user: { id: 'u1', username: 'alice' },
    });
    expect(await userFromToken(token)).toBeNull();
    expect(remove).toHaveBeenCalledOnce();
  });

  it('returns null for an unknown token', async () => {
    findUnique.mockResolvedValue(null);
    expect(await userFromToken(newSessionToken())).toBeNull();
  });
});

describe('requireUser', () => {
  it('throws when there is no cookie', async () => {
    await expect(requireUser(null)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('throws when the session is unknown', async () => {
    findUnique.mockResolvedValue(null);
    await expect(requireUser(newSessionToken())).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
