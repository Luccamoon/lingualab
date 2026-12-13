'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { clearLocalData, fetchMe, type AuthUser } from '../db/client';
import { useI18n } from '../lib/i18n';
import { toast } from './Toast';
import { AuthForm } from './AuthForm';

interface Props {
  children: (user: AuthUser) => ReactNode;
}

export function AuthGate({ children }: Props) {
  const { t } = useI18n();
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
    // A device that cannot clear its cache must still let this user in.
    const cleared = await clearLocalData();
    if (!cleared) toast('Cached data from the previous account could not be cleared on this device.');
    setUser(next);
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-500">
        {t('Checking sign-in…')}
      </div>
    );
  }
  if (!user) return <AuthForm onAuthed={handleAuthed} />;
  return <>{children(user)}</>;
}
