import { createRoute, redirect, lazyRouteComponent } from '@tanstack/react-router';
import * as z from 'zod/mini';
import { billingSearchFields } from '../search';
import { Route as publicShellRoute } from './publicShell';

export const landingSearchSchema = z.object({
  play: z.optional(z.string()),
  ...billingSearchFields,
  page: z.optional(z.string()),
  authModal: z.optional(z.literal('open')),
});

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createRoute({
  getParentRoute: () => publicShellRoute,
  path: '/',
  validateSearch: landingSearchSchema,
  beforeLoad: ({ search }) => {
    if (search.play && UUID_RE.test(search.play)) {
      throw redirect({
        to: '/play/$quizId',
        params: { quizId: search.play },
        replace: true,
      });
    }
    if (search.status) {
      throw redirect({
        to: '/billing/return',
        search: { status: search.status, orderId: search.orderId, planId: search.planId },
        replace: true,
      });
    }
    if (search.page === 'guide') {
      throw redirect({ to: '/guide', replace: true });
    }

  },
  component: lazyRouteComponent(() => import('./LandingRoutePage')),
});
