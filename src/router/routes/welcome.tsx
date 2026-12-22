import { createRoute, redirect } from '@tanstack/react-router';
import { Route as publicShellRoute } from './publicShell';

// Keep old inbound links working. Remove only after checking referral traffic.
export const Route = createRoute({
  getParentRoute: () => publicShellRoute,
  path: '/welcome',
  beforeLoad: () => {
    throw redirect({ to: '/', replace: true });
  },
  component: () => null,
});
