import { createRoute, lazyRouteComponent } from '@tanstack/react-router';
import { Route as appShellRoute } from './appShell';

export const Route = createRoute({
  getParentRoute: () => appShellRoute,
  id: '__editorShell',
  component: lazyRouteComponent(() => import('./EditorShellLayout')),
});
