// Next-specific glue: turn the auth guard into a 401 response, and manage the session cookie.
import { NextRequest, NextResponse } from 'next/server';
import { requireUser, SESSION_COOKIE, UnauthorizedError, type AuthUser } from './auth';

/** Returns the signed-in user, or a ready-to-return 401 response. */
export async function authOr401(req: NextRequest): Promise<AuthUser | NextResponse> {
  try {
    return await requireUser(req.cookies.get(SESSION_COOKIE)?.value ?? null);
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
    }
    throw err;
  }
}

/** Secure only over HTTPS, so plain-http localhost sign-in still works. */
export function setSessionCookie(
  req: NextRequest,
  res: NextResponse,
  token: string,
  expiresAt: Date,
): void {
  const https = req.headers.get('x-forwarded-proto') === 'https' || req.nextUrl.protocol === 'https:';
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
    secure: https,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
}
