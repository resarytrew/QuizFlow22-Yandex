import type { Page } from '@playwright/test';

export const quizId = '11111111-1111-4111-8111-111111111111';
const user = { id: '22222222-2222-4222-8222-222222222222', email: 'owner@example.invalid', emailVerified: true, role: 'user', authLevel: 'normal' };
export async function mockApi(page: Page, templateId: 'default' | 'screenQuiz' | 'importantTalks', choiceHandles?: string[], designSettings = {}) {
  const quiz = { id: quizId, user_id: user.id, name: 'Проверка редактора', visibility: 'private', is_favorite: false, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', revision: 1,
    quiz_data: { templateId, currentQuizName: 'Проверка редактора', globalTimer: { enabled: false, duration: 0 }, designSettings,
      nodes: [
        { id: 'start', type: 'startNode', position: { x: 0, y: 0 }, data: { label: 'Старт' } },
        { id: 'question', type: 'questionNode', position: { x: 350, y: 0 }, data: { label: 'Вопрос', question: 'Какая планета красная?', answers: [{ id: 'mars', text: 'Марс', isCorrect: true }], correctAnswer: 'mars', ...(templateId === 'importantTalks' ? { importantTalks: { correctText: 'Старое объяснение' } } : {}) } },
        { id: 'result', type: 'resultNode', position: { x: 700, y: 0 }, data: { label: 'Результат', title: 'Готово' } },
      ], edges: [ { id: 's-q', source: 'start', target: 'question' }, { id: 'q-r', source: 'question', sourceHandle: 'mars', target: 'result' } ] } };
  if (choiceHandles) {
    Object.assign(quiz.quiz_data.nodes[1], {
      type:'multipleChoiceNode', data:{
        question:'Выберите две планеты', minSelections:1, maxSelections:3, correctOptions:['a','b'],
        answers:[{id:'a',text:'Марс'}, {id:'b',text:'Венера'}, {id:'c',text:'Луна'}],
      },
    });
    quiz.quiz_data.edges.splice(1, 1, ...choiceHandles.map(sourceHandle => ({
      id:'edge-' + sourceHandle, source:'question', sourceHandle, target:'result',
    })));
  }
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { user } });
    if (path.endsWith('/billing/get-entitlement')) return route.fulfill({ json: { tier: 'pro', quizzes_limit: null, ai_questions_limit: 200 } });
    if (path.endsWith(`/quizzes/${quizId}`)) {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON();
        if (body.quiz_data) quiz.quiz_data = body.quiz_data;
        if (typeof body.name === 'string') quiz.name = body.name;
        quiz.revision += 1;
      }
      return route.fulfill({ json: quiz });
    }
    if (path.endsWith('/quizzes')) return route.fulfill({ json: [quiz] });
    return route.fulfill({ json: {} });
  });
  return () => JSON.stringify(quiz.quiz_data);
}
