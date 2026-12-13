'use client';

import { useState, type FormEvent } from 'react';
import { loginApi, registerApi, type AuthUser } from '../db/client';
import { useI18n } from '../lib/i18n';

interface Props {
  onAuthed: (user: AuthUser) => void | Promise<void>;
}

export function AuthForm({ onAuthed }: Props) {
  const { t } = useI18n();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const user =
        mode === 'login' ? await loginApi(username, password) : await registerApi(username, password);
      await onAuthed(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 px-4 text-zinc-100">
      <form
        onSubmit={submit}
        className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-900/60 p-6"
      >
        <div className="mb-5 flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500 font-bold text-zinc-950">
            L
          </span>
          <span className="text-lg font-semibold tracking-tight">LinguaLab</span>
        </div>

        <h1 className="text-sm font-semibold text-zinc-200">
          {mode === 'login' ? t('Sign in') : t('Create an account')}
        </h1>
        <p className="mt-1 text-xs text-zinc-500">{t('Your progress is stored per account.')}</p>

        <label className="mt-4 block text-xs text-zinc-400" htmlFor="auth-username">
          {t('Username')}
        </label>
        <input
          id="auth-username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
        />

        <label className="mt-3 block text-xs text-zinc-400" htmlFor="auth-password">
          {t('Password')}
        </label>
        <input
          id="auth-password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-emerald-500"
        />

        {error ? (
          <p role="alert" className="mt-3 text-xs text-rose-400">
            {t(error)}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={busy}
          className="mt-5 w-full rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-50"
        >
          {busy ? t('Working…') : mode === 'login' ? t('Sign in') : t('Create an account')}
        </button>

        <button
          type="button"
          onClick={() => {
            setMode(mode === 'login' ? 'register' : 'login');
            setError('');
          }}
          className="mt-3 w-full text-center text-xs text-zinc-400 hover:text-emerald-300"
        >
          {mode === 'login' ? t('Need an account? Register') : t('Already registered? Sign in')}
        </button>
      </form>
    </div>
  );
}
