import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/server/prisma';
import { hashPassword, normalizeUsername, verifyPassword } from '@/lib/server/password';
import { createSession } from '@/lib/server/auth';
import { setSessionCookie } from '@/lib/server/http';
import { UNKNOWN_IP, allow, clientIp } from '@/lib/server/ratelimit';

// A well-formed hash of a password nobody can sign in with. Verifying against it
// costs the same as verifying a real account, so a username that does not exist
// does not answer faster than a wrong password. It never authenticates anything:
// the `!user` check below still rejects the request.
let decoyHashPromise: Promise<string> | null = null;
function decoyHash(): Promise<string> {
  if (!decoyHashPromise) decoyHashPromise = hashPassword('lingualab-decoy-password');
  return decoyHashPromise;
}

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as { username?: string; password?: string };
  const username = normalizeUsername(body.username ?? '');
  const password = body.password ?? '';

  // Two buckets: one per address, one per username. A spoofed or unavailable
  // address must not hand an attacker unlimited attempts against one account.
  // The address bucket is skipped when no real address is available: a shared
  // 'unknown' key would let one client lock every account out of signing in.
  const ip = clientIp(req);
  const ipAllowed = ip === UNKNOWN_IP || allow(`login:ip:${ip}`, 10, 15 * 60 * 1000);
  const userAllowed = allow(`login:user:${username}`, 10, 15 * 60 * 1000);
  if (!ipAllowed || !userAllowed) {
    return NextResponse.json({ error: 'Too many sign-in attempts. Try again later.' }, { status: 429 });
  }

  const user = username ? await prisma.user.findUnique({ where: { username } }) : null;
  // Always spend the same password-verification work, so the response time cannot
  // be used to enumerate accounts either.
  const ok = await verifyPassword(password, user?.passwordHash ?? (await decoyHash()));
  // One message for both cases so the endpoint cannot be used to enumerate accounts.
  if (!user || !ok) {
    return NextResponse.json({ error: 'Incorrect username or password.' }, { status: 401 });
  }

  const { token, expiresAt } = await createSession(user.id);
  const res = NextResponse.json({ id: user.id, username: user.username });
  setSessionCookie(req, res, token, expiresAt);
  return res;
}
