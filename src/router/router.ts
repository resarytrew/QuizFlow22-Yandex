import { createBrowserHistory, parseHref } from '@tanstack/history';
import { createRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree';
import type { RouterContext } from './routes/root';

// Keep document parameters (e.g. campaign tags) in the address bar. Appending
// them to a hash query would turn orderId=uuid into orderId=uuid?utm_source=…
// Old links without a hash still pass their search to the landing redirects.
const history = createBrowserHistory({
  parseLocation() {
    const { hash, search } = window.location;
    return parseHref(hash.slice(1) || `/${search}`, window.history.state);
  },
  createHref(href) {
    const { pathname, search } = window.location;
    return `${pathname}${search}#${href}`;
  },
});

export const router = createRouter({
  routeTree,
  history,
  defaultPreload: 'intent',
  defaultPreloadStaleTime: 0,
  context: {
    auth: { initialized: false, isAuthenticated: false, userId: null },
  } satisfies RouterContext,
});

// ─── TypeScript Module Augmentation ──────────────────────────────────────────

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
