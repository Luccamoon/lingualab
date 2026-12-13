'use client';

import { useEffect, useState } from 'react';
import { toast } from './Toast';

/** Registers the service worker, replays queued offline writes, shows online state. */
export function PwaManager() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => {
      setOnline(true);
      navigator.serviceWorker?.controller?.postMessage('replay-writes');
    };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then(() => navigator.serviceWorker.ready)
        .then((reg) => {
          // Replay anything queued while offline once we have a controller.
          if (navigator.onLine) reg.active?.postMessage('replay-writes');
        })
        .catch(() => {
          // SW is progressive enhancement; the app still works without it.
        });
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data?.type === 'writes-replayed') toast('Offline changes synced.', 'info');
      });
    }
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);

  if (online) return null;
  return (
    <div role="status" className="fixed left-1/2 top-14 z-40 -translate-x-1/2 rounded-full border border-amber-500/40 bg-zinc-900 px-4 py-1.5 text-xs text-amber-300">
      Offline — practice reads cached data; new writes sync when you reconnect.
    </div>
  );
}