import { StrictMode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authClient, type AuthUser } from '../../../services/authClient';
import { useAuthStore } from '../../../store/useAuthStore';
import { AppRouter } from '../index';

vi.mock('@tanstack/react-router', () => ({ RouterProvider: () => null }));
vi.mock('../router', () => ({ router: { navigate: vi.fn(), invalidate: vi.fn() } }));

const account = (id: string): AuthUser => ({
  id, email: id + '@example.test', role: 'user', emailVerified: true, authLevel: 'normal',
});

function start() {
  let resolve!: (value: { user: AuthUser }) => void;
  let reject!: (error: Error) => void;
  const response = new Promise<{ user: AuthUser }>((yes, no) => { resolve = yes; reject = no; });
  const request = vi.spyOn(authClient, 'me').mockReturnValue(response);
  render(<StrictMode><AppRouter /></StrictMode>);
  expect(request).toHaveBeenCalledTimes(1);
  expect(useAuthStore.getState().authInitialized).toBe(false);
  act(() => vi.advanceTimersByTime(4000));
  expect(useAuthStore.getState().authInitialized).toBe(true);
  return { resolve, reject };
}

describe('initial session lookup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    useAuthStore.getState().reset();
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    useAuthStore.getState().reset();
  });

  it('accepts a slow response if the visitor has taken no action', async () => {
    const { resolve } = start();
    await act(async () => resolve({ user: account('initial') }));
    expect(useAuthStore.getState().user?.id).toBe('initial');
  });

  it.each(['success', 'unauthorized'])('keeps a new login after a delayed %s', async (result) => {
    const { resolve, reject } = start();
    act(() => useAuthStore.getState().setUser(account('new')));
    await act(async () => {
      if (result === 'success') resolve({ user: account('old') });
      else reject(Object.assign(new Error('Unauthorized'), { status: 401 }));
    });
    expect(useAuthStore.getState().user?.id).toBe('new');
  });

  it('does not sign a visitor back in after an explicit logout', async () => {
    const { resolve } = start();
    vi.spyOn(authClient, 'logout').mockResolvedValue({ ok: true });
    act(() => useAuthStore.getState().setUser(account('new')));
    await act(async () => useAuthStore.getState().signOut());
    await act(async () => resolve({ user: account('old') }));
    expect(useAuthStore.getState().session).toBeNull();
  });

  it('keeps a new login when a previous logout completes late', async () => {
    const { resolve } = start();
    let finish!: () => void;
    vi.spyOn(authClient, 'logout').mockReturnValue(new Promise(yes => { finish = () => yes({ ok: true }); }));
    const logout = useAuthStore.getState().signOut();
    await act(async () => resolve({ user: account('old') }));
    expect(useAuthStore.getState().session).toBeNull();
    act(() => useAuthStore.getState().setUser(account('new')));
    await act(async () => { finish(); await logout; });
    expect(useAuthStore.getState().user?.id).toBe('new');
  });

  it('ignores a response after unmount', async () => {
    const { resolve } = start();
    cleanup();
    await act(async () => resolve({ user: account('old') }));
    expect(useAuthStore.getState().session).toBeNull();
  });
});
