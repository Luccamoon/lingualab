import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearLocalData,
  fetchCards,
  fetchMe,
  loginApi,
  logoutApi,
  notifyUnauthorized,
  registerApi,
} from '../src/db/client';

/** Node has no CustomEvent; the client only needs the type name. */
class TestCustomEvent {
  type: string;

  constructor(type: string) {
    this.type = type;
  }
}

function response(status: number, body: unknown = {}): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

/** Minimal IndexedDB stand-in: open() -> onsuccess -> transaction() -> oncomplete/onerror. */
function fakeIndexedDb(failure: 'open' | 'tx' | null) {
  const clear = vi.fn();
  const open = vi.fn(() => {
    const req: Record<string, any> = {};
    queueMicrotask(() => {
      if (failure === 'open') {
        req.onerror?.();
        return;
      }
      const tx: Record<string, any> = { objectStore: () => ({ clear }) };
      const db = {
        close: vi.fn(),
        createObjectStore: () => ({}),
        transaction: () => {
          queueMicrotask(() => {
            if (failure === 'tx') tx.onerror?.();
            else tx.oncomplete?.();
          });
          return tx;
        },
      };
      req.result = db;
      req.onupgradeneeded?.();
      req.onsuccess?.();
    });
    return req;
  });
  return { open, clear };
}

const dispatchEvent = vi.fn();

function installWindow() {
  vi.stubGlobal('CustomEvent', TestCustomEvent);
  vi.stubGlobal('window', { dispatchEvent });
}

/** Everything clearLocalData() touches, plus a fake queue. */
function installPlatform(opts: { cachesFail?: boolean; queueFailure?: 'open' | 'tx' | null } = {}) {
  installWindow();
  const postMessage = vi.fn();
  const cachesStub = {
    keys: vi.fn(async () => {
      if (opts.cachesFail) throw new Error('cache storage is unavailable');
      return ['lingualab-v3'];
    }),
    delete: vi.fn(async () => true),
  };
  vi.stubGlobal('window', { dispatchEvent, caches: cachesStub });
  vi.stubGlobal('caches', cachesStub);
  vi.stubGlobal('navigator', { serviceWorker: { controller: { postMessage } } });
  const queue = fakeIndexedDb(opts.queueFailure ?? null);
  vi.stubGlobal('indexedDB', { open: queue.open });
  return { postMessage, cachesStub, queue };
}

beforeEach(() => {
  dispatchEvent.mockReset();
  installWindow();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('notifyUnauthorized', () => {
  it('dispatches lingualab:unauthorized once on a 401', () => {
    notifyUnauthorized(response(401));
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    expect((dispatchEvent.mock.calls[0][0] as TestCustomEvent).type).toBe('lingualab:unauthorized');
  });

  it('stays silent for 403, 500 and 200', () => {
    notifyUnauthorized(response(403));
    notifyUnauthorized(response(500));
    notifyUnauthorized(response(200));
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('does nothing when there is no window (server render)', () => {
    vi.stubGlobal('window', undefined);
    expect(() => notifyUnauthorized(response(401))).not.toThrow();
    expect(dispatchEvent).not.toHaveBeenCalled();
  });
});

describe('json() data routes', () => {
  it('dispatches and throws the server message on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(401, { error: 'Not signed in.' })));
    await expect(fetchCards()).rejects.toThrow('Not signed in.');
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
  });

  it('does not dispatch on a 500', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(500, { error: 'boom' })));
    await expect(fetchCards()).rejects.toThrow('boom');
    expect(dispatchEvent).not.toHaveBeenCalled();
  });
});

describe('auth endpoints keep the 401 contract', () => {
  it('loginApi rejects with the server message and does not dispatch on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(401, { error: 'Incorrect username or password.' })));
    await expect(loginApi('a', 'b')).rejects.toThrow('Incorrect username or password.');
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('registerApi rejects with the server message and does not dispatch on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(401, { error: 'That username is taken.' })));
    await expect(registerApi('a', 'b')).rejects.toThrow('That username is taken.');
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('fetchMe returns null on 401 without dispatching', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(401, { error: 'Not signed in.' })));
    await expect(fetchMe()).resolves.toBeNull();
    expect(dispatchEvent).not.toHaveBeenCalled();
  });

  it('fetchMe returns the user on 200', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(200, { id: 'u1', username: 'browser_a' })));
    await expect(fetchMe()).resolves.toEqual({ id: 'u1', username: 'browser_a' });
    expect(dispatchEvent).not.toHaveBeenCalled();
  });
});

describe('logoutApi', () => {
  it('throws on a non-2xx response so sign-out can report it', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(500, { error: 'logout failed' })));
    await expect(logoutApi()).rejects.toThrow('logout failed');
  });

  it('resolves on 200', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(200, { ok: true })));
    await expect(logoutApi()).resolves.toBeUndefined();
  });
});

describe('clearLocalData', () => {
  it('clears caches, the queue and tells the service worker', async () => {
    const { postMessage, cachesStub, queue } = installPlatform();
    await expect(clearLocalData()).resolves.toBe(true);
    expect(cachesStub.delete).toHaveBeenCalledWith('lingualab-v3');
    expect(queue.clear).toHaveBeenCalledTimes(1);
    expect(postMessage).toHaveBeenCalledWith('clear-caches');
  });

  it('returns false and warns when the cache step fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    installPlatform({ cachesFail: true });
    await expect(clearLocalData()).resolves.toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it('returns false and warns when the offline queue cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    installPlatform({ queueFailure: 'open' });
    await expect(clearLocalData()).resolves.toBe(false);
    expect(warn).toHaveBeenCalled();
  });

  it('returns false and warns when the queue clear transaction fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    installPlatform({ queueFailure: 'tx' });
    await expect(clearLocalData()).resolves.toBe(false);
    expect(warn).toHaveBeenCalled();
  });
});
