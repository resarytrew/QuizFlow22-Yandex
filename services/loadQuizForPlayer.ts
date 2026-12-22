// services/loadQuizForPlayer.ts
//
// Shared loader used by both the in-app QuizPlayer (components/QuizPlayer.tsx)
// and the standalone play.html entrypoint (play.ts). The two surfaces
// differ in how they render the resulting HTML (iframe srcDoc vs.
// document.write) but the fetch + error handling is identical.

import { api } from './apiClient';
import { generateQuizHtml } from './quizGenerator/lazy';
import { QuizData, QuizVisibility } from '../types';

type LoadedQuiz = {
  quizId: string;
  quizName: string;
  html: string;
  visibility: QuizVisibility;
};

type LoadResult =
  | { ok: true; quiz: LoadedQuiz }
  | { ok: false; error: 'invalid_id' | 'not_found' | 'fetch_failed'; message: string };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function loadQuizForPlayer(
  quizId: string,
  options: { preview?: boolean; data?: Awaited<ReturnType<typeof api.getQuiz>> } = {},
): Promise<LoadResult> {
  if (!quizId || !UUID_RE.test(quizId)) {
    return { ok: false, error: 'invalid_id', message: 'ID квиза не найден.' };
  }
  try {
    const data = options.data ?? await api.getQuiz(quizId, 'player');
    if (!data?.quiz_data) {
      return { ok: false, error: 'not_found', message: 'Квиз не найден.' };
    }

    const visibility: QuizVisibility = (data.visibility as QuizVisibility) ?? 'public';
    const quizData = data.quiz_data as QuizData;
    const html = await generateQuizHtml({
      nodes: quizData.nodes,
      edges: quizData.edges,
      globalTimer: quizData.globalTimer,
      designSettings: quizData.designSettings as unknown as Record<string, unknown>,
      quizId,
      templateId: quizData.templateId,
      currentQuizName: data.name,
    }, { preview: options.preview });

    return {
      ok: true,
      quiz: { quizId, quizName: data.name ?? '', html, visibility },
    };
  } catch (err) {
    if ((err as {status?: number})?.status === 404) {
      return { ok: false, error: 'not_found', message: 'Квиз не найден или закрыт для просмотра.' };
    }
    console.error('[loadQuizForPlayer] fetch failed', err);
    return {
      ok: false,
      error: 'fetch_failed',
      message: 'Не удалось связаться с сервисом. Проверьте подключение и повторите попытку.',
    };
  }
}
