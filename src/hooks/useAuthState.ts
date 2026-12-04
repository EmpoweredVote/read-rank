import { useState, useEffect } from 'react';
import { apiFetch, initAuth, session, signOut } from '../lib/auth';

export interface AuthState {
  isLoggedIn: boolean;
  userName: string | null;
  // userId is captured from /account/me so consumers can stamp ev-context
  // authed-slice writes (260426-mc5).
  userId: string | null;
  // The id for PostHog identify(): an HMAC of the account id made by the accounts API
  // (/account/me analytics_id). Never pass userId to analytics. null = do not identify.
  analyticsId: string | null;
  // True until the first session check finishes. Callers show no signed-out
  // UI ("Sign in") while it is true, so a signed-in visitor never sees it flash.
  loading: boolean;
}

const SIGNED_OUT: AuthState = { isLoggedIn: false, userName: null, userId: null, analyticsId: null, loading: false };

async function loadProfile(): Promise<AuthState> {
  try {
    const res = await apiFetch('/account/me');
    if (res && res.ok) {
      const data = await res.json();
      return { isLoggedIn: true, userName: data.display_name ?? null, userId: data.id ?? null, analyticsId: data.analytics_id ?? null, loading: false };
    }
  } catch {
    // network failure: fall through
  }
  return SIGNED_OUT;
}

export function useAuthState(): AuthState & { logout: () => Promise<void> } {
  const [state, setState] = useState<AuthState>({ isLoggedIn: false, userName: null, userId: null, analyticsId: null, loading: true });

  useEffect(() => {
    let alive = true;
    const resolve = async () => {
      // The token lives in memory (lib/auth.ts); the start-up check restores
      // it from the accounts cookie. One check is shared by every caller.
      const status = await initAuth();
      const next = session.get() ? await loadProfile() : SIGNED_OUT;
      if (alive) setState(next);
      // The accounts API was down: nothing is signed out (the cookie is
      // untouched), we just could not ask. Ask again when the tab comes back
      // or the network returns.
      if (status === 'unavailable' && !session.get()) watchForRetry();
    };
    let stopWatching = () => {};
    const watchForRetry = () => {
      const retry = async () => {
        if (document.visibilityState !== 'visible') return;
        const result = await session.refresh();
        if (result.status === 'unavailable') return;
        stopWatching();
        if (result.status === 'authenticated' && alive) setState(await loadProfile());
      };
      window.addEventListener('online', retry);
      document.addEventListener('visibilitychange', retry);
      stopWatching = () => {
        window.removeEventListener('online', retry);
        document.removeEventListener('visibilitychange', retry);
      };
    };
    void resolve();
    // Signed in or out elsewhere on the page (a 401 that the cookie could not fix).
    const unsubscribe = session.subscribe((token: string | null) => {
      if (!token && alive) setState(SIGNED_OUT);
    });
    return () => {
      alive = false;
      unsubscribe();
      stopWatching();
    };
  }, []);

  const logout = async () => {
    await signOut();
    setState(SIGNED_OUT);
  };

  return { ...state, logout };
}
