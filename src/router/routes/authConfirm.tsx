import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import * as z from 'zod/mini';
import { Route as rootRoute } from './root';

export const authConfirmSearchSchema = z.object({
  status: z.optional(z.literal('success')),
  link: z.optional(z.literal('required')),
  email: z.optional(z.string()),
  error: z.optional(z.string()),
});

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/auth/confirm',
  validateSearch: authConfirmSearchSchema,
  component: lazyRouteComponent(
    () => import('../../../components/auth/EmailConfirmPage')
  ),
});
