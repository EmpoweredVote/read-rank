import { describe, it, expect, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

// PostHog identify() must get /account/me's analytics_id, never the account id
// (ev-cto P10-02, decided 2026-12-04).

const ACCOUNT = '3f2b9c1e-8d4a-4f6b-9a2e-1c7d5e0f9b31';
const ANALYTICS = '0a1b2c3d4e5f60718293a4b5c6d7e8f9';

vi.mock('../../lib/auth', () => ({
  initAuth: async () => 'authenticated',
  session: { get: () => 'token', subscribe: () => () => {}, refresh: async () => ({ status: 'authenticated' }) },
  signOut: async () => {},
  apiFetch: async () => ({
    ok: true,
    json: async () => ({ id: ACCOUNT, display_name: 'Someone', analytics_id: ANALYTICS }),
  }),
}));

import { useAuthState } from '../useAuthState';

describe('useAuthState analyticsId', () => {
  it('carries /account/me analytics_id, separate from the account id', async () => {
    const { result } = renderHook(() => useAuthState());
    await waitFor(() => expect(result.current.isLoggedIn).toBe(true));
    expect(result.current.analyticsId).toBe(ANALYTICS);
    expect(result.current.analyticsId).not.toBe(result.current.userId);
  });
});
