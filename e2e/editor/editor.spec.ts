import { expect, test } from '@playwright/test';
import { isolateBrowser } from '../isolateBrowser';
import { mockApi, quizId } from './fixture';

test.beforeEach(async ({page, baseURL}) => isolateBrowser(page, baseURL));

test('three idle minutes and reopening a saved document do not create a recovery prompt', async ({page}) => {
  await mockApi(page, 'default');
  const writes: string[] = [];
  page.on('request', r => {
    if (r.method() === 'PUT' && r.url().includes(quizId)) writes.push(r.url());
  });
  await page.clock.install();
  await page.goto('/#/editor/' + quizId);
  const status = page.getByTestId('editor-save-status');
  await expect(status).toContainText('Сохранено на сервере');
  await page.clock.fastForward(181_000);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('potok_backups_v2:')))).toEqual([]);
  await page.reload();
  await expect(status).toContainText('Сохранено на сервере');
  await expect(page.getByText(/Есть локальная копия/)).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('changes made during a slow save remain recoverable against the acknowledged revision', async ({page}) => {
  await mockApi(page, 'default');
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const writes: number[] = [];
  await page.route('**/quizzes/' + quizId, async route => {
    if (route.request().method() === 'PUT') {
      writes.push(route.request().postDataJSON().expected_revision);
      if (writes.length === 1) await pending;
      if (writes.length === 2) return route.fulfill({status:503, json:{error:'offline'}});
    }
    return route.fallback();
  });
  await page.goto('/#/editor/' + quizId);
  const name = page.getByPlaceholder('Без названия', {exact:true});
  const status = page.getByTestId('editor-save-status');
  await expect(name).toHaveValue('Проверка редактора');
  await name.fill('Сохранено');
  await expect.poll(() => writes).toEqual([1]);
  await name.fill('Изменено во время сохранения');
  await expect(status).toContainText('Есть изменения');
  release();
  await expect(status).toContainText('Ошибка сохранения', {timeout:10000});
  expect(writes).toEqual([1,2]);
  // Inspect durable state before any pagehide/beforeunload handler can flush it.
  const draft = await page.evaluate(id => {
    const key = Object.keys(localStorage).find(k => k.startsWith('potok_backups_v2:') && k.endsWith(':' + id));
    return key && JSON.parse(localStorage.getItem(key)!)[0];
  }, quizId);
  expect(draft).toMatchObject({currentQuizName:'Изменено во время сохранения', revision:2});
  await page.reload();
  await expect(name).toHaveValue('Сохранено');
  await page.getByRole('button', {name:'Восстановить', exact:true}).click();
  await expect(name).toHaveValue('Изменено во время сохранения');
  await expect(status).toContainText('Сохранено на сервере', {timeout:10000});
  expect(writes).toEqual([1,2,2]);
  await page.reload();
  await expect(name).toHaveValue('Изменено во время сохранения');
  await expect(page.getByText(/Есть локальная копия/)).toHaveCount(0);
});

test('canvas, node inspector and design workspace', async ({ page }, info) => {
  await mockApi(page, 'default');
  await page.goto(`/#/editor/${quizId}`);
  await expect(page.getByRole('application', { name: 'Редактор квиза' })).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Представление редактора' })).toHaveCount(0);
  await expect(page.getByTestId('editor-settings-container')).toHaveAttribute('aria-hidden', 'true');
  await page.screenshot({ path: info.outputPath('canvas.png') });
  await page.locator('.react-flow__node[data-id="question"]').click();
  await expect(page.getByText('Настройки узла')).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Настройки блока' })).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('inspector.png') });
  await page.getByRole('button', { name: 'Оформление', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Оформление квиза' })).toBeVisible();
  await expect(page.locator('iframe[title="Live Quiz Preview"]')).toBeVisible();
  await page.getByLabel('Экран предпросмотра').selectOption('question');
  const frame = page.locator('iframe[title="Live Quiz Preview"]').contentFrame();
  await expect(frame.locator('#quiz-view')).toContainText('Какая планета красная?');
  // Theme updates replace the iframe. Locator assertions retry against the new document.
  const root = frame.locator('html');
  for (const [name, color] of [
    ['Светлый', '#f6f3ee'], ['Тёмный', '#18232d'], ['Редакционный', '#f2ede3'],
    ['Игровой', '#edf0ff'], ['Строгий', '#eceff1'],
  ]) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(root).toHaveCSS('--bg-color', new RegExp('^\\s*' + color + '\\s*$'));
  }
  await page.getByRole('button', { name: 'Отменить', exact: true }).click();
  await expect(root).toHaveCSS('--bg-color', /^\s*#edf0ff\s*$/);
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect(root).toHaveCSS('--bg-color', /^\s*#eceff1\s*$/);
  await page.getByLabel('Размер предпросмотра').selectOption('mobile');
  await expect(async () => {
    const box = await frame.locator('#quiz-view').boundingBox();
    expect(box?.width).toBeGreaterThan(200);
  }).toPass({ timeout: 5000 });
  await page.screenshot({ path: info.outputPath('design.png') });
  await page.getByRole('button', { name: 'Вернуться к схеме', exact: true }).click();
  await expect(page.getByText('Настройки узла')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('screen quiz uses selected scene and local override', async ({ page }, info) => {
  const storedData = await mockApi(page, 'screenQuiz');
  await page.goto(`/#/editor/${quizId}`);
  await expect(page.getByRole('application', { name: 'Редактор квиза' })).toBeVisible();
  await page.getByRole('button', { name: 'Экранная викторина', exact: true }).click();
  const workspace = page.getByRole('region', { name: 'Редактор экранной викторины' });
  await expect(workspace).toBeVisible();
  await workspace.getByLabel('Область настроек').selectOption('question');
  await expect(workspace.getByText('Общая настройка', { exact: true }).first()).toBeVisible();
  await workspace.getByRole('button', { name: 'Переопределить: Длительность таймера' }).click();
  const duration = workspace.getByLabel('Длительность таймера', { exact: true });
  await duration.fill('45'); await duration.blur();
  await expect(duration).toHaveValue('45');
  await expect.poll(storedData, { timeout: 10000 }).toContain('\"timerSeconds\":45');
  await expect(workspace.locator('iframe[title="Live Quiz Preview"]').contentFrame().locator('#sq-scene')).toContainText('Какая планета красная?');
  if (info.project.name !== 'desktop') {
    await workspace.getByRole('button', { name: 'Показать предпросмотр' }).click();
    await expect(workspace.locator('iframe[title="Live Quiz Preview"]')).toBeInViewport();
  }
  await page.screenshot({ path: info.outputPath('screen-quiz.png') });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await page.getByRole('button', { name: 'Экранная викторина', exact: true }).click();
  const restored = page.getByRole('region', { name: 'Редактор экранной викторины' });
  await restored.getByLabel('Область настроек').selectOption('question');
  await expect(restored.getByLabel('Длительность таймера', { exact: true })).toHaveValue('45');
  await restored.getByRole('button', { name: 'Вернуть общее: Длительность таймера' }).click();
  await expect(restored.getByLabel('Длительность таймера', { exact: true })).toHaveValue('30');
  await expect.poll(storedData, { timeout: 10000 }).not.toContain('\"timerSeconds\":45');
});


test('legacy theme migration exposes an original backup', async ({ page }) => {
  const storedData = await mockApi(page, 'importantTalks');
  await page.goto(`/#/editor/${quizId}`);
  const warning = page.getByRole('alert').filter({ hasText: 'Проект перенесён на базовый шаблон' });
  await expect(warning).toBeVisible();
  await warning.getByText('Неперенесённые поля: 1').click();
  await expect(warning).toContainText('nodes.question.importantTalks.correctText');
  const download = page.waitForEvent('download');
  await warning.getByRole('button', { name: 'Скачать исходный JSON' }).click();
  expect((await download).suggestedFilename()).toBe('original-quiz-backup.json');
  await warning.getByRole('button', { name: 'Закрыть' }).click();
  await page.locator('.react-flow__node[data-id="question"]').click();
  const question = page.getByLabel('Текст вопроса', { exact: true });
  await question.fill('Изменённый вопрос');
  await expect.poll(storedData, { timeout: 10000 }).toContain('"legacyThemeMigration"');
  expect(storedData()).toContain('Старое объяснение');
  expect(storedData()).toContain('Изменённый вопрос');
});


test('reaching the final screen in the editor never posts a participant result', async ({ page }) => {
  await mockApi(page, 'default');
  const writes: string[] = [];
  page.on('request', req => {
    if (req.method() === 'POST' && /\/(?:results|save-quiz-session)(?:\?|$)/.test(req.url())) writes.push(req.url());
  });
  await page.goto('/#/editor/' + quizId);
  await page.getByRole('button', { name: 'Оформление', exact: true }).click();
  await page.getByLabel('Экран предпросмотра').selectOption('question');
  const frame = page.frameLocator('iframe[title="Live Quiz Preview"]');
  await frame.getByText('Марс', {exact: true}).click();
  await expect(frame.locator('#quiz-view')).toContainText('Готово');
  await expect(frame.getByRole('status').filter({hasText:/Отправляем результат|сохранение результата|Автономный режим/})).toHaveCount(0);
  await page.getByRole('button', {name: 'Вернуться к схеме', exact: true}).click();
  await expect(page.locator('iframe[title="Live Quiz Preview"]')).toHaveCount(0);
  expect(writes).toEqual([]);
});

for (const handles of [['correct','incorrect'], ['correct-2','incorrect','correct-1']]) {
  test('displays connected multiple-choice outputs and saves limits ' + handles.join(', '), async ({page}) => {
    const read = await mockApi(page,'default',handles);
    await page.goto('/#/editor/' + quizId);
    const question = page.locator('.react-flow__node[data-id="question"]');
    await expect(question.locator('.react-flow__handle.source')).toHaveCount(handles.length);
    for (const handle of handles) {
      await expect(question.locator('[data-handleid="' + handle + '"]')).toBeVisible();
      await expect(page.locator('.flow-edge-path[id="edge-' + handle + '"]')).toHaveCount(1);
    }
    await question.click();
    await expect(page.getByText('Всё верно', {exact:true})).toBeVisible();
    await expect(page.getByText('Неверно', {exact:true})).toBeVisible();
    const max = page.getByLabel('Максимум вариантов');
    await max.fill('1');
    await max.blur();
    await expect(page.getByText(/Проверьте ограничения выбора/).first()).toBeVisible();
    await max.fill('2');
    await max.blur();
    await expect(page.getByText(/Проверьте ограничения выбора/)).toHaveCount(0);
    await expect.poll(() => JSON.parse(read()).nodes.find((item:{id:string}) => item.id === 'question').data.maxSelections).toBe(2);
    expect(JSON.parse(read()).edges.slice(1).map((edge:{sourceHandle:string}) => edge.sourceHandle)).toEqual(handles);
  });
}
