import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import * as z from 'zod/mini';
import { billingSearchFields } from '../search';
import { Route as rootRoute } from './root';

export const billingReturnSearchSchema = z.object(billingSearchFields);

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/billing/return',
  validateSearch: billingReturnSearchSchema,
  component: lazyRouteComponent(
    () => import('../../../components/BillingReturnPage')
  ),
});
