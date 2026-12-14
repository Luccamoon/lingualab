import { NextRequest, NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';

// The guard imports Prisma; the cookie helper itself never touches the database.
vi.mock('../src/lib/server/prisma', () => ({ prisma: {} }));

import { setSessionCookie } from '../src/lib/server/http';

function cookieHeader(url: string, headers: Record<string, string> = {}): string {
  const req = new NextRequest(new URL(url), { method: 'POST', headers });
  const res = NextResponse.json({ ok: true });
  setSessionCookie(req, res, 'token-value', new Date('2030-01-01T00:00:00.000Z'));
  return res.headers.get('set-cookie') ?? '';
}

describe('session cookie', () => {
  it('is not Secure over plain http, and stays HttpOnly and same-site', () => {
    const raw = cookieHeader('http://localhost:3000/api/auth/login');
    expect(raw).toContain('lingualab_session=');
    expect(raw).toContain('HttpOnly');
    expect(raw.toLowerCase()).toContain('samesite=lax');
    expect(raw.toLowerCase()).not.toContain('secure');
  });

  it('is Secure over https', () => {
    expect(cookieHeader('https://example.com/api/auth/login').toLowerCase()).toContain('secure');
  });

  it('is Secure behind a proxy that reports https', () => {
    const raw = cookieHeader('http://localhost:3000/api/auth/login', { 'x-forwarded-proto': 'https' });
    expect(raw.toLowerCase()).toContain('secure');
  });

  it('reads the first value of a proxy chain that appends', () => {
    const raw = cookieHeader('http://localhost:3000/api/auth/login', {
      'x-forwarded-proto': 'https, http',
    });
    expect(raw.toLowerCase()).toContain('secure');
  });

  it('never lets a forwarded http strip Secure from an https request', () => {
    const raw = cookieHeader('https://example.com/api/auth/login', { 'x-forwarded-proto': 'http' });
    expect(raw.toLowerCase()).toContain('secure');
  });
});
