import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { prisma } from '@/lib/server/prisma';
import { newId } from '@/lib/id';
import { hashPassword, normalizeUsername, validatePassword, validateUsername } from '@/lib/server/password';
import { createSession, pruneExpiredSessions } from '@/lib/server/auth';
import { setSessionCookie } from '@/lib/server/http';
import { Prisma } from '@prisma/client';
import { LEGACY_OWNER_ID, claimLegacyDataInTx } from '@/lib/server/claim';
import { UNKNOWN_IP, allow, clientIp } from '@/lib/server/ratelimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Constant-time comparison, so a wrong invite code cannot be guessed from timing. */
function sameSecret(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Who may create an account.
 *
 *   REGISTRATION_OPEN=1         anyone may sign up (still metered)
 *   REGISTRATION_CODE=<secret>  an invite code is required
 *   neither                     closed, until the install has its first account
 *
 * Open sign-up is what turns the daily AI and transcription allowance into a farm:
 * twenty accounts an hour is twenty times the quota, on the operator's key. An
 * install with no account yet still bootstraps itself, so a fresh deployment is
 * never locked out of its own data.
 */
async function refuseClosedRegistration(code: unknown): Promise<NextResponse | null> {
  if (process.env.REGISTRATION_OPEN?.trim() === '1') return null;
  const invite = process.env.REGISTRATION_CODE?.trim() ?? '';
  const realUsers = await prisma.user.count({ where: { id: { not: LEGACY_OWNER_ID } } });
  if (realUsers === 0) return null;
  if (!invite) return NextResponse.json({ error: 'Registration is closed.' }, { status: 403 });
  if (typeof code !== 'string' || !sameSecret(code, invite)) {
    return NextResponse.json({ error: 'A valid invite code is required.' }, { status: 403 });
  }
  return null;
}

export async function POST(req: NextRequest) {
  // Without a real client address the per-address bucket has nothing to key on. That is
  // the default deployment: Next 14.2 never fills req.ip and TRUST_PROXY ships empty, so
  // skipping registration metering there left an unmetered endpoint handing out accounts
  // with 20 AI and 5 transcription calls of paid usage a day each. A shared global bucket
  // takes the address bucket's place at a looser threshold. One attacker can still spend
  // it for everybody; that is the accepted cost of not leaving registration wide open.
  const ip = clientIp(req);
  const allowed =
    ip === UNKNOWN_IP ? allow('register:global', 20, 60 * 60 * 1000) : allow(`register:${ip}`, 5, 60 * 60 * 1000);
  if (!allowed) {
    return NextResponse.json({ error: 'Too many registrations from this address.' }, { status: 429 });
  }

  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    password?: string;
    code?: string;
  };
  const closed = await refuseClosedRegistration(body.code);
  if (closed) return closed;
  const usernameError = validateUsername(body.username ?? '');
  if (usernameError) return NextResponse.json({ error: usernameError }, { status: 400 });
  const passwordError = validatePassword(body.password ?? '');
  if (passwordError) return NextResponse.json({ error: passwordError }, { status: 400 });

  const username = normalizeUsername(body.username!);
  const taken = await prisma.user.findUnique({ where: { username }, select: { id: true } });
  if (taken) return NextResponse.json({ error: 'That username is taken.' }, { status: 409 });

  const passwordHash = await hashPassword(body.password!);

  // Create the account and claim the legacy data in ONE transaction: if the claim
  // fails, the registration rolls back too, so the next attempt still sees a single
  // real user and retries the claim instead of orphaning the pre-migration rows.
  let user: { id: string; username: string };
  try {
    user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { id: newId('user-'), username, passwordHash },
      });
      // The first real account inherits everything that existed before multi-user.
      const realUsers = await tx.user.count({ where: { id: { not: LEGACY_OWNER_ID } } });
      if (realUsers === 1) await claimLegacyDataInTx(tx, created.id);
      return created;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ error: 'That username is taken.' }, { status: 409 });
    }
    return NextResponse.json({ error: 'Could not create the account. Try again.' }, { status: 500 });
  }

  await pruneExpiredSessions();
  const { token, expiresAt } = await createSession(user.id);
  const res = NextResponse.json({ id: user.id, username: user.username });
  setSessionCookie(req, res, token, expiresAt);
  return res;
}
