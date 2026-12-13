'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { clearLocalData, fetchMe, type AuthUser } from '../db/client';
import { AuthForm } from './AuthForm';

interface Props {
  children: (user: AuthUser) => ReactNode;
}

export function AuthGate({ children }: Props) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let alive = true;
    fetchMe()
      .then((u) => {
        if (alive) setUser(u);
      })
      .catch(() => {
        if (alive) setUser(null);
      })
      .finally(() => {
        if (alive) setChecking(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  // Any data request that comes back 401 means the session died: fall back to the form.
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener('lingualab:unauthorized', onUnauthorized);
    return () => window.removeEventListener('lingualab:unauthorized', onUnauthorized);
  }, []);

  async function handleAuthed(next: AuthUser) {
    // Drop anything the previous account left in the caches or the offline queue.
    await clearLocalData();
    setUser(next);
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-500">
        Checking sign-in…
      </div>
    );
  }
  if (!user) return <AuthForm onAuthed={handleAuthed} />;
  return <>{children(user)}</>;
}
