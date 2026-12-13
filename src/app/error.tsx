'use client';

import { useEffect } from 'react';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error('App error:', error);
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-6 text-zinc-100">
      <div role="alert" className="w-full max-w-md rounded-2xl border border-rose-500/30 bg-zinc-900 p-8 text-center">
        <h1 className="text-xl font-semibold text-rose-300">Something went wrong</h1>
        <p className="mt-2 text-sm text-zinc-400">
          {error.message || 'An unexpected error occurred.'}
        </p>
        <button
          onClick={reset}
          className="mt-6 rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Try again
        </button>
      </div>
    </div>
  );
}