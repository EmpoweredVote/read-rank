import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

/**
 * Security audit F6-04: Read & Rank kept the visitor's access token in
 * localStorage (`ev_token`), where any script on the page could copy it. It
 * now keeps it in memory and restores it from the accounts API's httpOnly
 * cookie (`/api/auth/session`).
 *
 * Each test plants a recognisable token in every place the old code could get
 * one (storage, the address, the session reply) and then reads every
 * value in both storage areas. The first assertion of the first test is the
 * positive control: the scan does see a planted value.
 */

const SECRET = 'AT-SECRET-must-never-be-stored';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function storedValues(): string[] {
  const out: string[] = [];
  for (const store of [localStorage, sessionStorage]) {
    for (let i = 0; i < store.length; i++) out.push(store.getItem(store.key(i)!) ?? '');
    out.push(store.getItem('ev_token') ?? '');
  }
  return out;
}
const holdsSecret = () => storedValues().some((v) => v.includes(SECRET));

type Route = (url: string, init?: RequestInit) => Response | undefined;
let routes: Route[];

beforeEach(async () => {
  vi.resetModules();
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
  routes = [
    (url) => (url.endsWith('/auth/session') ? json(200, { access_token: SECRET, refresh_token: 'RT' }) : undefined),
    (url) => (url.endsWith('/account/me') ? json(200, { id: 'user-1', display_name: 'Ada' }) : undefined),
  ];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      for (const r of routes) {
        const res = r(url, init);
        if (res) return res;
      }
      return json(404, {});
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const load = async () => {
  const auth = await import('../auth');
  const { useAuthState } = await import('../../hooks/useAuthState');
  return { auth, useAuthState };
};

describe('Read & Rank keeps the access token out of browser storage (audit F6-04)', () => {
  it('restores the session from the cookie, deletes the old stored token and stores nothing', async () => {
    localStorage.setItem('ev_token', SECRET);
    sessionStorage.setItem('ev_token', SECRET);
    expect(holdsSecret()).toBe(true); // positive control

    const { auth, useAuthState } = await load();
    const { result } = renderHook(() => useAuthState());
    expect(result.current.loading).toBe(true); // no signed-out flash
    await waitFor(() => expect(result.current.isLoggedIn).toBe(true));
    expect(result.current.userName).toBe('Ada');
    expect(auth.getToken()).toBe(SECRET);
    expect(holdsSecret()).toBe(false);
    expect(localStorage.getItem('ev_token')).toBeNull();
    expect(sessionStorage.getItem('ev_token')).toBeNull();
  });

  it('refuses a token in the address (audit F6-05)', async () => {
    window.history.replaceState(null, '', `/#access_token=${SECRET}`);
    routes.unshift((url) => (url.endsWith('/auth/session') ? new Response(null, { status: 401 }) : undefined));
    const { auth, useAuthState } = await load();
    const { result } = renderHook(() => useAuthState());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isLoggedIn).toBe(false);
    expect(auth.getToken()).toBeNull();
    const sentSecret = vi
      .mocked(fetch)
      .mock.calls.some(([, init]) => JSON.stringify(init?.headers ?? {}).includes(SECRET));
    expect(sentSecret).toBe(false);
    expect(window.location.hash).toBe('');
    expect(holdsSecret()).toBe(false);
  });

  it('asks the cookie with credentials', async () => {
    const { auth } = await load();
    await auth.initAuth();
    const call = vi.mocked(fetch).mock.calls.find(([u]) => String(u).endsWith('/auth/session'));
    expect(call?.[1]?.credentials).toBe('include');
  });

  it('is signed out when the cookie gives no session', async () => {
    routes.unshift((url) => (url.endsWith('/auth/session') ? new Response(null, { status: 401 }) : undefined));
    const { useAuthState } = await load();
    const { result } = renderHook(() => useAuthState());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.isLoggedIn).toBe(false);
  });

  it('a 401 gets a new token from the cookie and retries, storing nothing', async () => {
    const { auth } = await load();
    await auth.initAuth();
    auth.setToken('stale');
    routes.unshift((url, init) => {
      if (!url.endsWith('/thing')) return undefined;
      const sent = (init?.headers as Record<string, string>)?.Authorization;
      return sent === `Bearer ${SECRET}` ? json(200, { ok: true }) : json(401, {});
    });
    const res = await auth.apiFetch('/thing');
    expect(res?.status).toBe(200);
    expect(auth.getToken()).toBe(SECRET);
    expect(holdsSecret()).toBe(false);
  });

  it('a server error from the session check does NOT sign the visitor out', async () => {
    const { auth } = await load();
    await auth.initAuth();
    auth.setToken('still-good');
    routes.unshift((url) => (url.endsWith('/auth/session') ? json(503, {}) : undefined));
    routes.unshift((url) => (url.endsWith('/thing') ? json(401, {}) : undefined));
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await auth.apiFetch('/thing');
    } finally {
      vi.useRealTimers();
    }
    expect(auth.getToken()).toBe('still-good');
  });
});
