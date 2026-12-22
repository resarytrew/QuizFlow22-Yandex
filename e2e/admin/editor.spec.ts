import { test, expect } from "./fixture";
import { readFileSync } from "node:fs";
test("editor preserves metadata, edits transitions and previews the saved scenario", async ({
  page,
  context,
  isMobile,
}) => {
  test.setTimeout(60000);
  const fixtures = JSON.parse(readFileSync(".cache/admin-e2e.json", "utf8"));
  await context.addCookies([
    {
      name: "qf_session",
      value: fixtures.user.token,
      domain: "127.0.0.1",
      path: "/",
    },
  ]);
  await page.goto("/", { waitUntil: "networkidle" });
  const create = await page.request.post("/api/quizzes", {
    headers: { Origin: "http://127.0.0.1:4178" },
    data: {
      name: "Editor reliability",
      quiz_data: {
        description: "Description survives",
        keywords: ["editor-test"],
        nodes: [
          {
            id: "s",
            type: "startNode",
            position: { x: 0, y: 0 },
            data: { label: "Start" },
          },
          {
            id: "q",
            type: "questionNode",
            position: { x: 300, y: 0 },
            data: {
              label: "Question",
              question: "Test question",
              answers: [{ id: "a", text: "Yes" }],
            },
          },
          {
            id: "r",
            type: "resultNode",
            position: { x: 600, y: 0 },
            data: { label: "Finish", message: "Done" },
          },
        ],
        edges: [
          { id: "sq", source: "s", target: "q" },
          { id: "qr", source: "q", sourceHandle: "a", target: "r" },
        ],
      },
    },
  });
  expect(create.status()).toBe(201);
  const quiz = await create.json();
  await page.goto("/#/editor/" + quiz.id, { waitUntil: "networkidle" });
  const name = page.getByPlaceholder("Без названия", { exact: true });
  await name.fill("Editor renamed");
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/quizzes/" + quiz.id)).json()).name,
    )
    .toBe("Editor renamed");
  const saved = await (
    await page.request.get("/api/quizzes/" + quiz.id)
  ).json();
  expect(saved.quiz_data.description).toBe("Description survives");
  expect(saved.quiz_data.keywords).toEqual(["editor-test"]);
  await page.locator('.react-flow__node[data-id="q"]').click();
  await expect(page.getByText("Настройки узла", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Закрыть панель настроек", exact: true }).click();
  await page.locator('.flow-edge-path[id="qr"]').click({ button: 'right', force: true });
  await expect(page.getByText("Настройки связи", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Следующий блок", { exact: true })).toHaveValue("r");
  await page
    .getByRole("button", { name: "Вставить вопрос между блоками", exact: true })
    .click();
  await expect
    .poll(
      async () =>
        (await (await page.request.get("/api/quizzes/" + quiz.id)).json())
          .quiz_data.nodes.length,
    )
    .toBe(4);
  const closeInspector = page.getByRole("button", { name: "Закрыть панель настроек", exact: true });
  if (await closeInspector.count()) await closeInspector.click({ force: true });
  if (isMobile) {
    await page
      .getByRole("navigation", { name: "Панели редактора" })
      .getByRole("button", { name: "Холст", exact: true })
      .click();
  } else {
    await page.getByRole("button", { name: "Проверить", exact: true }).click({ force: true });
    await expect(page.getByRole("dialog", { name: "Проверка схемы" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Проверка схемы" })).toBeVisible();
    await page.getByRole("button", { name: "Закрыть проверку", exact: true }).click({ force: true });
  }
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "Превью", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Редактировать текущий блок",
      exact: true,
    }),
  ).toBeVisible({ timeout: 15000 });
  await page
    .getByRole("button", { name: "Вернуться к схеме", exact: true })
    .click();
  await page.route('**/api/quizzes/'+quiz.id, async route => {
    if(route.request().method()==='PUT') await route.abort('failed');
    else await route.fallback();
  });
  await name.fill('Offline draft');
  await expect(page.getByTestId('editor-save-status')).toContainText('Ошибка сохранения',{timeout:10000});
  expect((await (await page.request.get('/api/quizzes/'+quiz.id)).json()).name).toBe('Editor renamed');
  await page.unroute('**/api/quizzes/'+quiz.id);
  await page.getByTestId('editor-save-status').getByRole('button').click();
  await page.getByRole('button',{name:'Сохранить на сервере',exact:true}).click();
  await expect.poll(async()=> (await (await page.request.get('/api/quizzes/'+quiz.id)).json()).name).toBe('Offline draft');
  await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.request.delete('/api/quizzes/'+quiz.id,{headers:{Origin:'http://127.0.0.1:4178'}});
  await page.screenshot({
    path: ".cache/editor-" + (isMobile ? "mobile" : "desktop") + ".png",
  });
});

test('two tabs preserve the conflicting draft when local storage is full', async ({page, context, baseURL}) => {
  test.setTimeout(60000);
  const fixture = JSON.parse(readFileSync('.cache/admin-e2e.json','utf8'));
  await context.addCookies([{name:'qf_session',value:fixture.user.token,domain:'127.0.0.1',path:'/'}]);
  const headers = {Origin: baseURL!};
  const create = await page.request.post('/api/quizzes',{ headers, data: {
    name:'Two tabs', visibility:'private', quiz_data:{nodes:[],edges:[],description:'Preserved'},
  }});
  expect(create.status()).toBe(201);
  const {id} = await create.json();
  const path = '/api/quizzes/' + id;
  const editor = '/#/editor/' + id;
  const other = await context.newPage();
  try {
    const title = page.getByPlaceholder('Без названия',{exact:true});
    const otherTitle = other.getByPlaceholder('Без названия',{exact:true});
    let reads = 0, entitlements = 0;
    other.on('request', request => {
      if (request.method() === 'GET' && new URL(request.url()).pathname === path) reads++;
      if (request.url().includes('billing/get-entitlement')) entitlements++;
    });
    await Promise.all([page.goto(editor), other.goto(editor)]);
    await expect(title).toHaveValue('Two tabs');
    await expect(otherTitle).toHaveValue('Two tabs');
    await title.fill('First tab saved');
    await expect.poll(async () => (await (await page.request.get(path)).json()).name, {timeout:10000}).toBe('First tab saved');
    await other.evaluate(() => {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith('potok_backups_v2:')) localStorage.removeItem(key);
      }
      // Use the real browser quota. Leave less than the size of a single backup.
      for (let n = 1024*1024; n >= 64; n /= 2) {
        try {
          for (let i = 0; i < 16; i++) localStorage.setItem('quota:' + n + ':' + i, 'x'.repeat(n));
        } catch (e) {
          if ((e as DOMException).name !== 'QuotaExceededError') throw e;
        }
      }
    });
    await otherTitle.fill('Unsaved local version');
    const panel = other.getByTestId('editor-save-status');
    await expect(panel).toContainText('Конфликт версий',{timeout:10000});
    await panel.getByRole('button').first().click();
    await panel.getByRole('button',{name:/Сохранить резервную копию/}).click();
    await expect(panel.getByRole('alert')).toContainText('Резервная копия не записана');
    await expect(otherTitle).toHaveValue('Unsaved local version');
    expect(reads).toBe(1);
    expect(entitlements).toBe(1);
    const download = other.waitForEvent('download');
    await panel.getByRole('button',{name:'Скачать копию в файл'}).click();
    const copy = JSON.parse(readFileSync(await (await download).path(),'utf8'));
    expect(copy).toMatchObject({currentQuizName:'Unsaved local version',description:'Preserved'});
    await other.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('quota:')) localStorage.removeItem(key);
    });
    await panel.getByRole('button',{name:/Сохранить резервную копию/}).click();
    await expect(otherTitle).toHaveValue('First tab saved');
    expect(reads).toBe(2);
    expect(await other.evaluate(() => Object.keys(localStorage).some(key =>
      key.startsWith('potok_backups_v2:') && localStorage.getItem(key)?.includes('Unsaved local version')))).toBe(true);
    // An explicit restore after reloading must use the server revision we
    // just read. Using the revision of the checkpoint would conflict again.
    const current = await (await page.request.get(path)).json();
    const restore = panel.getByRole('button', {name:/Unsaved local version/}).first();
    if (!(await restore.isVisible())) await panel.getByRole('button').first().click();
    const write = other.waitForRequest(req => req.method() === 'PUT' && new URL(req.url()).pathname === path);
    await restore.click();
    await expect(otherTitle).toHaveValue('Unsaved local version');
    expect((await write).postDataJSON().expected_revision).toBe(current.revision);
    await expect(panel).toContainText('Сохранено на сервере', {timeout:10000});
    const restored = await (await page.request.get(path)).json();
    expect(restored).toMatchObject({
      name:'Unsaved local version', visibility:current.visibility, revision:current.revision + 1,
      quiz_data:{description:'Preserved'},
    });
  } finally {
    await other.close();
    await page.request.delete(path,{headers});
  }
});
