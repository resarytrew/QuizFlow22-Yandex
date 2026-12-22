import { test, expect } from '@playwright/test';

const id = '11111111-1111-4111-8111-111111111111';
const templates = ['default', 'army', 'history', 'science', 'math', 'newyear', 'ww2', 'economic', 'yandex', 'screenQuiz'];
const paths = { spa: '/#/play/' + id, standalone: '/play.html?play=' + id };

for (const [mode, path] of Object.entries(paths)) {
  for (const templateId of templates) {
    test(mode + ' ' + templateId, async ({ page, baseURL }) => {
      const results: Array<{session_id: string; final_node_title: string}> = [];
      const errors: string[] = [];
      let reads = 0;
      const quiz = { id, name: 'Тест', visibility: 'public', quiz_data: {
        templateId, designSettings: { screenQuiz: { timerSeconds: 5, introEnabled: false } },
        nodes: [
          { id: 's', type: 'startNode', data: { label: 'Старт' } },
          { id: 'q', type: 'questionNode', data: { label: 'Вопрос', question: 'Какая планета красная?',
            answers: [{ id: 'mars', text: 'Марс', isCorrect: true }, { id: 'venus', text: 'Венера' }], correctAnswer: 'mars' } },
          { id: 'check', type: 'conditionNode', data: { variable: 'score', operator: 'gte', conditionValue: 10 } },
          { id: 'r', type: 'resultNode', data: { title: 'Готово' } },
          { id: 'other', type: 'resultNode', data: { title: 'Другой итог' } },
        ],
        edges: [{ id: 'a', source: 's', target: 'q' }, { id: 'b', source: 'q', sourceHandle: 'mars', target: 'check',
          data: { effects: [{ variableName: 'score', op: 'add', value: 10 }, { variableName: 'bonus', op: 'set', value: 'earned' }] } },
          { id: 'wrong', source: 'check', sourceHandle: 'false', target: 'other' },
          { id: 'right', source: 'check', sourceHandle: 'true', target: 'r' }],

      }};
      if (templateId === 'screenQuiz') {
        quiz.quiz_data.edges[1].target = 'r';
        quiz.quiz_data.edges.length = 2;
        quiz.quiz_data.nodes.splice(2, 1);
      }
      page.on('pageerror', e => errors.push(e.message));
      await page.route('**/*', route => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.pathname.endsWith('/auth/me')) return route.fulfill({ json: { user: null } });
        if (url.pathname.endsWith('/quizzes/' + id)) {
          expect(url.searchParams.get('view')).toBe('player');
          reads++;
          return route.fulfill({ json: quiz });
        }
        if (url.pathname.endsWith('/results')) {
          const data = req.postDataJSON();
          results.push(data);
          return route.fulfill({ status: 201, json: { id: 'saved', session_id: data.session_id } });
        }
        return url.origin === baseURL && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
      });
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      const frame = mode === 'spa' ? page.frameLocator('iframe[title="Quiz Player"]') : page;
      await expect(frame.getByText('Марс', {exact:false}).first()).toBeVisible();
      if (mode === 'spa') {
        const policy = await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content');
        const scripts = policy?.match(/script-src ([^;]+)/i)?.[1] ?? '';
        expect(scripts).toContain("'self'");
        expect(scripts).not.toMatch(/unsafe-inline|unsafe-eval/);
        await expect(frame.locator('script[src]')).toHaveCount(1);
        await expect(frame.locator('script#quiz-data[type="application/json"]')).toHaveCount(1);
        await expect(frame.locator('[data-quiz-inline-script]')).toHaveCount(0);
      }
      if (templateId === 'default') {
        const scripts = await page.evaluate(() => performance.getEntriesByType('resource')
          .map(entry => new URL(entry.name).pathname).filter(path => path.endsWith('.js')));
        expect(scripts.filter(path => /\/(?:vendor-flow|useCanvasStore|useQuizDataStore|EditorShellLayout|AIQuizWizard|videoEncoder)-/.test(path))).toEqual([]);
      }
      const root = frame.locator('html');
      await expect.poll(() => root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      if (templateId === 'army' && page.viewportSize()?.width === 320) {
        // Larger fallback fonts must leave space for the progress bar on narrow screens.
        await root.evaluate(el => { el.style.fontSize = '18px'; });
        const bar = frame.locator('.top-progress-bar-bg');
        expect(await bar.evaluate(el => el.clientWidth)).toBeGreaterThan(0);
        expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        await root.evaluate(el => { el.style.removeProperty('font-size'); });
      }
      if (templateId === 'screenQuiz') {
        await expect(frame.getByText(/Готово/i).first()).toBeVisible();
        expect(results).toHaveLength(0);
      } else {
        if (templateId === 'newyear') await frame.locator('#frost-canvas.active').click();
        for (const name of ['Венера', 'Марс']) {
          await frame.getByText(name).first().click();
          if (templateId === 'history') await frame.getByRole('button', {name:/Ответить/}).click();
          if (name === 'Венера') {
            await expect(frame.getByText(/Для ответа не задан переход/)).toBeVisible();
            expect(results).toHaveLength(0);
          }
        }
        await expect.poll(() => results.length).toBe(1);
        expect(results[0]).toMatchObject({quiz_id: id, final_node_title: 'Готово', session_id: expect.any(String),
          score: 10, results_data: { variables: { bonus: 'earned' } },
          path_data: expect.arrayContaining([expect.objectContaining({ nodeId: 'q', edgeId: 'b' })]),
        });
        if (templateId === 'default') await expect(frame.locator('#progress-text')).toHaveText('100');
        await expect(frame.getByText(/Не удалось подтвердить/)).toHaveCount(0);
      }
      expect(errors).toEqual([]);
      expect(reads).toBe(1);
    });
  }
}
