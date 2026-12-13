// Session lifecycle and the guard every data route uses. Server-only.
// Deliberately free of next/server imports so it can be unit-tested with a mocked Prisma.
import { prisma } from './prisma';
import { hashToken, newSessionToken } from './password';

export const SESSION_COOKIE = 'lingualab_session';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface AuthUser {
  id: string;
  username: string;
}

export class UnauthorizedError extends Error {}

export async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await prisma.authSession.create({ data: { id: hashToken(token), userId, expiresAt } });
  return { token, expiresAt };
}

export async function destroySession(token: string): Promise<void> {
  await prisma.authSession.deleteMany({ where: { id: hashToken(token) } });
}

export async function userFromToken(token: string): Promise<AuthUser | null> {
  const row = await prisma.authSession.findUnique({
    where: { id: hashToken(token) },
    include: { user: true },
  });
  if (!row) return null;
  if (row.expiresAt.getTime() <= Date.now()) {
    // Best-effort cleanup: a failed delete must not turn a signed-out
    // request into a 500.
    try {
      await prisma.authSession.delete({ where: { id: row.id } });
    } catch {
      // ignore
    }
    return null;
  }
  return { id: row.user.id, username: row.user.username };
}

/** Throws UnauthorizedError when the token is missing, unknown or expired. */
export async function requireUser(token: string | null): Promise<AuthUser> {
  if (!token) throw new UnauthorizedError('Not signed in.');
  const user = await userFromToken(token);
  if (!user) throw new UnauthorizedError('Session expired.');
  return user;
}

export async function pruneExpiredSessions(): Promise<void> {
  await prisma.authSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
