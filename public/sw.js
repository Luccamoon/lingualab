/* LinguaLab service worker — original implementation.
 * Strategy:
 *  - navigations: network-first, fall back to cached shell (offline app boot)
 *  - static assets (/_next/static, icons): cache-first
 *  - GET /api/*: network-first with cache fallback (read offline)
 *  - non-GET /api/* while offline: queue in IndexedDB, replay on 'sync' event
 */
const VERSION = 'lingualab-v4';
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// ---- offline write queue (IndexedDB) ----
function openQueue() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('lingualab-offline', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('writes', { keyPath: 'id', autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function enqueueWrite(request) {
  const body = await request.clone().text();
  const db = await openQueue();
  await new Promise((resolve, reject) => {
    const tx = db.transaction('writes', 'readwrite');
    tx.objectStore('writes').add({
      url: request.url,
      method: request.method,
      headers: { 'Content-Type': request.headers.get('Content-Type') || 'application/json' },
      body,
      at: Date.now(),
    });
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function replayWrites() {
  const db = await openQueue();
  const items = await new Promise((resolve, reject) => {
    const tx = db.transaction('writes', 'readonly');
    const req = tx.objectStore('writes').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  let replayed = 0;
  for (const item of items) {
    try {
      const res = await fetch(item.url, { method: item.method, headers: item.headers, body: item.body });
      if (res.ok || res.status < 500) {
        await new Promise((resolve) => {
          const tx = db.transaction('writes', 'readwrite');
          tx.objectStore('writes').delete(item.id);
          tx.oncomplete = resolve;
        });
        replayed += 1;
      }
    } catch {
      break; // still offline; keep the rest queued
    }
  }
  db.close();
  // Only tell the page when something was actually replayed.
  if (replayed === 0) return;
  const clients = await self.clients.matchAll();
  for (const client of clients) client.postMessage({ type: 'writes-replayed' });
}

self.addEventListener('sync', (event) => {
  if (event.tag === 'lingualab-writes') event.waitUntil(replayWrites());
});

/** Sign-out and sign-in: drop every cached response and every queued offline write. */
async function clearEverything() {
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
  try {
    const db = await openQueue();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('writes', 'readwrite');
      tx.objectStore('writes').clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // No queue yet: nothing to clear.
  }
}

self.addEventListener('message', (event) => {
  if (event.data === 'replay-writes') event.waitUntil(replayWrites());
  if (event.data === 'clear-caches') event.waitUntil(clearEverything());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // App navigations: network-first, cached shell fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/').then((r) => r || Response.error())),
    );
    return;
  }

  // API reads: network-first, cache fallback. API writes: queue when offline.
  if (url.pathname.startsWith('/api/')) {
    // Auth endpoints are never cached and never queued: a stale 200 would leak a session.
    if (url.pathname.startsWith('/api/auth/')) {
      event.respondWith(fetch(request));
      return;
    }
    if (request.method !== 'GET') {
      // File uploads cannot be replayed from a text copy of the body, so they are
      // never queued. They must still reach the network when the browser is online:
      // answering 503 unconditionally made every audio upload fail for anyone who
      // had this worker installed.
      if ((request.headers.get('Content-Type') || '').includes('multipart/form-data')) {
        event.respondWith(
          fetch(request.clone()).catch(
            () =>
              new Response(JSON.stringify({ error: 'offline: file uploads are not queued' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
              }),
          ),
        );
        return;
      }
      event.respondWith(
        fetch(request.clone()).catch(async () => {
          await enqueueWrite(request);
          if (self.registration.sync) {
            await self.registration.sync.register('lingualab-writes').catch(() => {});
          }
          return new Response(JSON.stringify({ queued: true }), {
            status: 202,
            headers: { 'Content-Type': 'application/json' },
          });
        }),
      );
      return;
    }
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request).then((r) => r || new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json' } }))),
    );
    return;
  }

  // Static assets: cache-first.
  event.respondWith(
    caches.match(request).then(
      (cached) =>
        cached ||
        fetch(request).then((res) => {
          if (res.ok && (url.pathname.startsWith('/_next/static') || /\.(png|svg|webmanifest|woff2?)$/.test(url.pathname))) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(request, copy));
          }
          return res;
        }),
    ),
  );
});