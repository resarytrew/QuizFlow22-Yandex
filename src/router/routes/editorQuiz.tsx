import {
  createRoute,
  redirect,
  notFound,
  Link,
  lazyRouteComponent,
} from '@tanstack/react-router';
import { Route as editorShellRoute } from './editorShell';
import type { useQuizDataStore } from '../../../store/useQuizDataStore';
import { api } from '../../../services/apiClient';
import type { Quiz } from '../../../types';

async function loadQuizForEditor(quizId: string, store: typeof useQuizDataStore) {
  try {
    return await api.getQuiz(quizId);
  } catch (error) {
    if ([401, 403, 404].includes((error as {status?: number}).status ?? 0)) throw notFound();
    const cached = store.getState().userQuizzes.find(
      quiz => quiz.id === quizId && quiz.quiz_data_loaded !== false,
    );
    if (cached) return cached;
    throw error;
  }
}

export const Route = createRoute({
  getParentRoute: () => editorShellRoute,
  path: '/editor/$quizId',
  preload: false,
  beforeLoad: ({ context }) => {
    if (!context.auth.isAuthenticated) {
      throw redirect({ to: '/' });
    }
  },
  loader: async ({ params, context, preload, abortController }) => {
    if (preload) return {quizId:params.quizId};
    const { useQuizDataStore } = await import('../../../store/useQuizDataStore');
    if (abortController?.signal.aborted) return { quizId: params.quizId };
    if (useQuizDataStore.getState().currentQuizId === params.quizId) return {quizId:params.quizId};
    const editor = useQuizDataStore.getState().editorKey;
    const quiz = await loadQuizForEditor(params.quizId, useQuizDataStore);
    if (quiz.user_id !== context.auth.userId) throw notFound();
    if (abortController?.signal.aborted || editor !== useQuizDataStore.getState().editorKey) return {quizId:params.quizId};
    useQuizDataStore.getState().loadQuiz(quiz as Quiz);
    return { quizId: params.quizId };
  },
  component: lazyRouteComponent(() => import('../../../components/QuizEditor')),
  notFoundComponent: () => (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">
          Квиз не найден
        </h1>
        <p className="text-gray-500 mb-4">
          Возможно, вы не являетесь его автором.
        </p>
        <Link
          to="/dashboard"
          className="text-indigo-600 hover:underline"
        >
          В мои квизы
        </Link>
      </div>
    </div>
  ),
});
