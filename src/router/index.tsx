import { RouterProvider } from '@tanstack/react-router';
import { router } from './router';
import { storeEvents } from '../../store/storeEvents';
import { useEffect, useRef } from 'react';
import { useAuthStore } from '../../store/useAuthStore';
import { authClient } from '../../services/authClient';
import type { RouterContext } from './routes/root';

// ─── Provider ────────────────────────────────────────────────────────────────

export function AppRouter() {
  const user = useAuthStore((s) => s.user);
  const authInitialized = useAuthStore((s) => s.authInitialized);
  const setUser = useAuthStore((s) => s.setUser);
  const setAuthInitialized = useAuthStore((s) => s.setAuthInitialized);
  const previousAccount = useRef<string | null | undefined>(undefined);
  const initialAuth = useRef<{ revision: number; request: ReturnType<typeof authClient.me> } | null>(null);

  useEffect(() => storeEvents.on('RETURN_HOME', () => {
    void router.navigate({ to: '/', replace: true });
  }), []);

  useEffect(() => {
    let isMounted = true;
    const failSafe = window.setTimeout(() => {
      if (isMounted) setAuthInitialized(true);
    }, 4000);

    // StrictMode replays the effect. Both subscriptions belong to the same
    // lookup, even if a login or logout happened after the fallback rendered.
    initialAuth.current ??= { revision: useAuthStore.getState().authRevision, request: authClient.me() };
    const { revision, request } = initialAuth.current;
    const isCurrent = () => isMounted && useAuthStore.getState().authRevision === revision;
    void request
      .then(({ user: nextUser }) => {
        if (!isCurrent()) return;
        window.clearTimeout(failSafe);
        setUser(nextUser);
        setAuthInitialized(true);
      })
      .catch((error) => {
        if (!isCurrent()) return;
        window.clearTimeout(failSafe);
        setUser(null);
        setAuthInitialized(true);
        if (import.meta.env.DEV && error?.status !== 401) console.warn('Auth initialization failed:', error);
      });

    return () => {
      isMounted = false;
      window.clearTimeout(failSafe);
    };
  }, [setAuthInitialized, setUser]);

  const context: RouterContext = {
    auth: {
      initialized: authInitialized,
      isAuthenticated: Boolean(user),
      userId: user?.id ?? null,
    },
  };

  useEffect(() => {
    if (!authInitialized) return;
    const account = user?.id ?? null;
    // RouterProvider loads the first route on mount. Invalidating that same
    // request cancels its loader before the initial editor document is applied.
    if (previousAccount.current !== undefined && previousAccount.current !== account) {
      void router.invalidate();
    }
    previousAccount.current = account;
  }, [authInitialized, user]);

  if (!authInitialized) return <RouterLoadingScreen />;
  return <RouterProvider router={router} context={context} />;
}

function RouterLoadingScreen() {
  return (
    <div className="w-screen h-screen flex items-center justify-center bg-[#f8f9fa]">
      <div className="flex flex-col items-center gap-4">
        <div className="w-12 h-12 border-4 border-t-indigo-600 border-gray-200 rounded-full animate-spin" />
        <p className="text-gray-500 font-medium text-sm">Загрузка Поток...</p>
      </div>
    </div>
  );
}
