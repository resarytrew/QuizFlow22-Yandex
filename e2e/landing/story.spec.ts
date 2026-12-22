import { expect, test } from "@playwright/test";

import { AxeBuilder } from '@axe-core/playwright';
import { isolateBrowser } from '../isolateBrowser';

test.beforeEach(async ({ page, baseURL }) => {
  await isolateBrowser(page, baseURL);
  // These scenarios exercise the public landing, without production data or login.
  await page.route('**/auth/me', route => route.fulfill({ json: { user: null } }));
  await page.route('**/quizzes?*', route => route.fulfill({ json: {items: [], next_cursor: null} }));
  await page.goto("/");
});

test('section interactions, pricing and empty gallery remain usable', async ({ page }) => {
  await page.getByRole('tab', { name: /Знания в действии/ }).click();
  const sample = page.getByRole('tabpanel');
  await sample.getByRole('button', { name: /Попробовать на практике/ }).click();
  await expect(sample).toContainText('Верно. Практика');
  await page.getByRole('tab', { name: /Знания в действии/ }).press('ArrowDown');
  await expect(page.getByRole('tab', { name: /Своя история/ })).toBeFocused();
  await expect(sample).toContainText('Какое настроение');
  await page.getByRole('button', { name: 'Для клиента' }).click();
  await expect(page.locator('#scenario-lab')).toContainText('Помогите найти свой вариант.');
  await expect(page.locator('#scenario-lab').getByRole('link', { name: /Подобрать шаблон/ })).toHaveAttribute('href', /\/templates$/);
  await expect(page.locator('.studio-plan')).toHaveCount(3);
  await expect(page.locator('#templates')).toContainText('Ваша история может оказаться здесь');
  await expect(page.locator('.studio-footer a[href="/legal/privacy-policy.html"]')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("keeps the headline and CTA visible and plays both branches", async ({
  page,
}) => {
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    /Собирайте\.\s*Связывайте\.\s*Оживляйте/,
  );
  await expect(page.locator(".story-intro .potok-button")).toBeInViewport();
  await page.getByRole("button", { name: "Запустить демо" }).click();
  const player = page.getByTestId("story-player");
  await player.getByRole("button", { name: "В горах", exact: true }).click();
  await player.getByRole("button", { name: "Первый раз", exact: true }).click();
  await expect(player.getByRole("heading")).toHaveText("Маршрут выходного дня");
  await player.getByRole("button", { name: "Начать заново" }).click();
  await player.getByRole("button", { name: "У моря", exact: true }).click();
  await player.getByRole("button", { name: "Спокойный", exact: true }).click();
  await expect(player.getByRole("heading")).toHaveText("Тихая бухта");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("chapter navigation works in both directions and mobile menu opens pricing", async ({
  page,
  isMobile,
}, info) => {
  await page.getByRole("button", { name: "02 Развилки" }).click();
  await expect(
    page.getByRole("heading", { name: /Один вопрос\.\s*Разные истории\./ }),
  ).toBeInViewport();
  if (!isMobile && info.project.name !== "reduced-motion") {
    await expect(page.locator(".story-stage")).toHaveClass(/chapter-1/);
    await page.getByRole("button", { name: "01 Идея" }).click();
    await expect(page.locator(".story-stage")).toHaveClass(/chapter-0/);
  }
  if (isMobile) {
    await page.getByText("Меню", { exact: true }).click();
    await page
      .getByRole("navigation", { name: "Мобильная навигация" })
      .getByText("Тарифы")
      .click();
    await expect(page.locator(".potok-mobile-menu")).not.toHaveAttribute(
      "open",
    );
    await expect(page.locator("#pricing-heading")).toBeInViewport();
  }
});

test('rendered landing keeps accessible headings, navigation and static links', async ({page, baseURL}) => {
  await expect(page.getByRole('heading', {level: 1})).toHaveCount(1);
  await expect(page.locator('html')).toHaveAttribute('lang', /^ru/);
  await expect(page.getByRole('button', {name: /Вся схема/}).first()).toBeAttached();
  await expect(page.locator('#templates')).toContainText('Ваша история может оказаться здесь');
  const links = await page.locator('a[href]').evaluateAll(nodes => nodes.map(node => (node as HTMLAnchorElement).href));
  expect(links.some(link => link.endsWith('/quizzes/'))).toBe(false);
  const documents = new Set(links.map(link => new URL(link))
    .filter(url => url.origin === baseURL && url.pathname.endsWith('.html')).map(url => url.pathname));
  expect(documents.has('/legal/privacy-policy.html')).toBe(true);
  // The dynamic catalog is served by the separate PostgreSQL-backed renderer,
  // covered by test:seo:integration. Vite would return the SPA fallback here.
  expect(documents.delete('/quizzes/index.html')).toBe(true);
  for (const path of documents) {
    const response = await page.request.get(path, {maxRedirects: 0});
    expect(response.status(), path).toBe(200);
    expect(response.headers()['content-type'], path).toContain('text/html');
    expect(await response.text(), path).not.toContain('id="root"');
  }
  const graph = page.getByRole('group', {name: /Пример графа/});
  await expect(graph.locator('.react-flow__node, .react-flow__edge').first()).toBeAttached();
  await expect(graph.locator('.react-flow__node[tabindex="0"], .react-flow__edge[tabindex="0"]')).toHaveCount(0);
  await expect(page.getByRole('group', {name: 'Выберите применение'}).getByRole('button')).toHaveCount(3);
  const fit = graph.getByRole('button', {name: /Вся схема/});
  await fit.focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(fit).toBeFocused();
  expect(await fit.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle !== 'none')).toBe(true);
  const {violations, incomplete} = await new AxeBuilder({page}).analyze();
  expect(incomplete.map(rule => rule.id)).not.toContain('aria-prohibited-attr');
  expect(violations.map(v => [v.id, v.nodes.map(node => node.target)])).toEqual([]);
});

test('landing shows the interactive canvas without loading editor documents or tools', async ({ page }) => {
  await expect(page.locator('.studio-plan')).toHaveCount(3);
  // The hero renders a real React Flow canvas, including its custom nodes.
  await expect(page.locator('.story-canvas .react-flow')).toBeAttached();
  const assets = await page.evaluate(() => performance.getEntriesByType('resource')
    .map(entry => ({ path: new URL(entry.name).pathname, bytes: (entry as PerformanceResourceTiming).decodedBodySize }))
    .filter(asset => asset.path.endsWith('.js')));
  expect(assets.some(asset => asset.path.includes('/assets/main-') && asset.bytes > 0)).toBe(true);
  const editor = /\/(?:useQuizDataStore|EditorShellLayout|QuizEditor|DesignPanel|AIQuizWizard|SettingsPanel|videoEncoder)-/;
  expect(assets.filter(asset => editor.test(asset.path))).toEqual([]);
  expect(assets.reduce((sum, asset) => sum + asset.bytes, 0)).toBeLessThan(850_000);
});
