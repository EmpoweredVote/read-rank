import {
  accountsApiBase,
  createAccessTokenHolder,
  purgeStoredTokens,
  takeHashToken,
  signOutSession,
} from '@empoweredvote/ev-ui/session';

export const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/+$/, '')}/api`
  : '/api';

export const AUTH_HUB_URL = 'https://accounts.empowered.vote';

/**
 * ⚠ THE ACCESS TOKEN IS KEPT IN MEMORY ONLY (security audit F6-04).
 *
 * It used to live in localStorage as `ev_token`, where any script on the page
 * could copy it. The accounts API keeps the session in an httpOnly cookie that
 * no script can read, and `/api/auth/session` trades it for a fresh token. So
 * this page asks the cookie on load and on a 401, and stores nothing.
 *
 * Local dev: the `/api` proxy in vite.config.ts stores that cookie for
 * localhost, and "Sign in" opens the local copy of the sign-in page
 * (`/dev-sign-in`, src/main.tsx). No setup.
 */
export const LEGACY_TOKEN_KEYS = ['ev_token'];

const SESSION_API_BASE = accountsApiBase(import.meta.env.DEV);
export const session = createAccessTokenHolder({ apiBase: SESSION_API_BASE });

export type AuthStatus = 'authenticated' | 'signed_out' | 'unavailable';

let ready: Promise<AuthStatus> | null = null;

/**
 * Start-up, once per page: delete what older builds stored, strip any
 * `#access_token=` from the address without using it, then ask the cookie.
 * Every caller shares the one check.
 */
export function initAuth(): Promise<AuthStatus> {
  ready ??= (async () => {
    purgeStoredTokens(LEGACY_TOKEN_KEYS);
    // Audit F6-05: never accept a token from the address. A fragment carries no proof of who
    // put it there, so a link holding someone else's token would sign the visitor into that
    // account. Strip it (so it does not stay in the address bar, history or analytics) and
    // sign in from the cookie only.
    takeHashToken();
    return (await session.refresh()).status;
  })();
  return ready;
}

/** For tests: forget the start-up check. */
export function resetAuthForTests(): void {
  ready = null;
  session.clear();
}

export function getToken(): string | null {
  return session.get();
}

export function clearToken(): void {
  session.clear();
}

export function setToken(token: string): void {
  session.set(token);
}

/** The sign-in page: the real one in production, the local copy in dev. */
export function loginUrl(returnUrl: string = window.location.href): string {
  return import.meta.env.DEV
    ? `/dev-sign-in?redirect=${encodeURIComponent(returnUrl)}`
    : `${AUTH_HUB_URL}/login?redirect=${encodeURIComponent(returnUrl)}`;
}

export function redirectToLogin(returnUrl: string = window.location.href): void {
  window.location.href = loginUrl(returnUrl);
}

export async function signOut(): Promise<void> {
  await signOutSession({ apiBase: SESSION_API_BASE, accessToken: getToken() });
  session.clear();
}

const send = (path: string, options: RequestInit, token: string | null) =>
  fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...((options.headers as Record<string, string>) || {}),
    },
  });

/**
 * Authenticated fetch. Returns null on a 401 that a fresh token from the
 * cookie cannot fix. A 401 first asks the cookie for a new token and retries
 * once; if the session check itself fails (server down), the token is kept and
 * the visitor stays signed in.
 */
export async function apiFetch(path: string, options: RequestInit = {}): Promise<Response | null> {
  await initAuth();
  const token = getToken();
  const res = await send(path, options, token);
  if (res.status !== 401) return res;
  if (!token) return null;

  const refreshed = await session.refresh();
  if (refreshed.status !== 'authenticated') return null;
  const retry = await send(path, options, refreshed.accessToken);
  return retry.status === 401 ? null : retry;
}
