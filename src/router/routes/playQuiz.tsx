import {
  createRoute,
  notFound,
  lazyRouteComponent,
} from '@tanstack/react-router';
import * as z from 'zod/mini';
import { optionalId } from '../search';
import { Route as rootRoute } from './root';
import { api } from '../../../services/apiClient';

export const playSearchSchema = z.object({
  preview: z.pipe(
    z.optional(z.union([z.boolean(), z.string(), z.literal([0, 1])])),
    z.transform(value => value === true || value === 1 || value === 'true' || value === '1'),
  ),
  startNodeId: optionalId,
});

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadQuizForPlayer(quizId: string) {
  if (!UUID_RE.test(quizId)) {
    throw notFound();
  }

  const data = await api.getQuiz(quizId, 'player').catch((error: unknown) => {
    if ((error as {status?:number})?.status === 404) throw notFound();
    throw error;
  });
  if (data.visibility !== 'public' && data.visibility !== 'unlisted') throw notFound();
  return data;
}

export const Route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/play/$quizId',
  validateSearch: playSearchSchema,
  loader: ({ params }) => loadQuizForPlayer(params.quizId),
  component: lazyRouteComponent(() => import('./PlayQuizPage'), 'PlayQuizPage'),
  errorComponent: () => <main role="alert" className="p-12 text-center">
    <p>Сервис временно недоступен. Проверьте подключение.</p>
    <button className="underline" onClick={() => window.location.reload()}>Повторить</button>
  </main>,
  notFoundComponent: lazyRouteComponent(() => import('./PlayQuizPage'), 'PlayQuizNotFound'),
});
