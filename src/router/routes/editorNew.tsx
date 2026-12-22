import { createRoute, redirect, lazyRouteComponent } from '@tanstack/react-router';
import { Route as editorShellRoute } from './editorShell';

export const Route = createRoute({
  getParentRoute: () => editorShellRoute,
  path: '/editor',
  preload: false,
  beforeLoad: ({ context }) => {
    if (!context.auth.isAuthenticated) {
      throw redirect({ to: '/' });
    }
  },
  loader: async ({ preload, abortController }) => {
    if (preload) return;
    const [{ useQuizDataStore }, { useCanvasStore }] = await Promise.all([
      import('../../../store/useQuizDataStore'),
      import('../../../store/useCanvasStore'),
    ]);
    if (abortController?.signal.aborted) return;
    const quizStore = useQuizDataStore.getState();
    const pendingTemplate = quizStore.pendingTemplate;

    quizStore.createNewQuiz();
    if (!pendingTemplate) return;

    useCanvasStore.getState().setNodes(pendingTemplate.nodes);
    useCanvasStore.getState().setEdges(pendingTemplate.edges);
    if (pendingTemplate.globalTimer) {
      quizStore.setGlobalTimer(pendingTemplate.globalTimer);
    }
    if (pendingTemplate.designSettings) {
      quizStore.updateDesignSettings(pendingTemplate.designSettings);
    }
    if (pendingTemplate.templateId) {
      quizStore.setTemplateId(pendingTemplate.templateId);
    }
    quizStore.setCurrentQuizName(
      pendingTemplate.currentQuizName || 'Новый квиз'
    );
    quizStore.setCurrentQuizId(null);
    quizStore.setPendingTemplate(null);
  },
  component: lazyRouteComponent(() => import('../../../components/QuizEditor')),
});
