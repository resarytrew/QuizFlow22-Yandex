import { createRootRouteWithContext, lazyRouteComponent } from '@tanstack/react-router';
import { RootLayout, RootRouteErrorBoundary } from './RootLayout';

// ─── Router Context ───────────────────────────────────────────────────────────
// Передаётся в RouterProvider и доступен в beforeLoad/loader каждого маршрута.

export interface RouterContext {
  auth: {
    initialized: boolean;
    isAuthenticated: boolean;
    userId: string | null;
  };
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: lazyRouteComponent(() => import('./NotFoundPage')),
  errorComponent: RootRouteErrorBoundary,
});
