import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import * as z from 'zod/mini';
import { Route as rootRoute } from './root';

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/auth/reset-password',
  validateSearch: z.object({ token: z.optional(z.string()) }),
  component: lazyRouteComponent(
    () => import('../../../components/auth/ResetPasswordPage'),
  ),
});
