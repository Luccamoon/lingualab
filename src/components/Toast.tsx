'use client';

import { useCallback, useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

interface ToastItem {
  id: number;
  message: string;
  kind: 'error' | 'info';
}

let nextId = 1;
const listeners = new Set<(t: ToastItem) => void>();

/** Fire a toast from anywhere (no context plumbing needed). */
export function toast(message: string, kind: ToastItem['kind'] = 'error') {
  const item = { id: nextId++, message, kind };
  listeners.forEach((fn) => fn(item));
}

export function ToastHost() {
  const { t: tr } = useI18n();
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    const onToast = (t: ToastItem) => {
      setItems((prev) => [...prev.slice(-3), t]);
      setTimeout(() => setItems((prev) => prev.filter((x) => x.id !== t.id)), 6000);
    };
    listeners.add(onToast);
    return () => {
      listeners.delete(onToast);
    };
  }, []);

  const dismiss = useCallback((id: number) => {
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  return (
    <div aria-live="assertive" className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          role="alert"
          className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg ${
            t.kind === 'error'
              ? 'border-rose-500/40 bg-zinc-900 text-rose-200'
              : 'border-emerald-500/40 bg-zinc-900 text-emerald-200'
          }`}
        >
          <span className="flex-1">{tr(t.message)}</span>
          <button
            onClick={() => dismiss(t.id)}
            aria-label="Dismiss notification"
            className="text-zinc-400 hover:text-zinc-100"
          >
            ✕
          </button>
        </div>
      ))}
    </div>
  );
}