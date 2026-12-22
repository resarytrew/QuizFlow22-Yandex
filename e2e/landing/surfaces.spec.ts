import { expect, test, type Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { isolateBrowser } from '../isolateBrowser';

test.beforeEach(async ({ page, baseURL, isMobile }) => {
  await isolateBrowser(page, baseURL);
  if (isMobile) await page.setViewportSize({ width:320, height:800 });
  await page.route('**/auth/me', route => route.fulfill({ json: { user:null } }));
});

async function checkPage(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const { violations } = await new AxeBuilder({page}).analyze();
  expect(violations.map(v => [v.id, v.nodes.slice(0, 3).map(n => n.target)])).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('the unknown hash route displays the Russian 404 and a working home link', async ({ page }) => {
  await page.route('**/quizzes?*', route => route.fulfill({json: {items:[], next_cursor:null}}));
  await page.goto('/#/no/such/page');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', {level:1})).toHaveText('404');
  await expect(main.getByRole('heading', {level:1})).toHaveCSS('font-size','72px');
  await expect(main.getByText('Страница не найдена')).toBeVisible();
  await checkPage(page);
  await main.getByRole('link',{name:'На главную'}).click();
  await expect(page).toHaveURL(/\/#\/?$/);
  await expect(page.getByRole('heading',{level:1})).not.toHaveText('404');
});

test('gallery search stays usable and actions stay separate after scrolling', async ({ page }) => {
  const items = Array.from({length:12}, (_,i) => ({
    id:'11111111-1111-4111-8111-' + String(i).padStart(12,'0'),
    name:i === 0 ? 'Название'.repeat(24) : 'Квиз ' + i,
    published_at:'2026-01-01T00:00:00Z', question_count: 2,
    quiz_data:{description:'О проекте '.repeat(15), passport:{authors:'Автор'}, templateId:'math',
      keywords:['Логика','Счёт','Решения','Примеры'], nodes:[]},
  }));
  await page.route('**/quizzes?*', route => route.fulfill({json:{items,total:items.length,
    facets:{templates:['default','math'],keywords:['Логика','Счёт']},next_cursor:null}}));
  await page.goto('/#/public');
  const search = page.getByRole('textbox',{name:'Найти квиз'});
  await expect(search).toBeVisible();
  expect((await search.boundingBox())!.width).toBeGreaterThan(220);
  await expect(page.getByRole('heading',{level:3})).toHaveCount(12);
  expect(await page.locator('main h3').first().evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const up = page.getByRole('button',{name:'Наверх',exact:true});
  await expect(up).toBeVisible();
  const add = page.getByRole('link',{name:'Создать свой квиз',exact:true}).last();
  for (const target of [add, up]) {
    await expect(target).toBeInViewport();
    await expect.poll(() => target.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width/2, r.top + r.height/2));
    })).toBe(true);
  }
  await checkPage(page);
  await up.click();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});

test('templates open the requested auth form and allow keyboard selection after cancelling', async ({page}) => {
  await page.goto('/#/templates');
  const registration = page.getByRole('banner').getByRole('button', {name:'Регистрация'});
  await expect(registration).toBeInViewport({ratio:1});
  await registration.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading',{name:'Создайте аккаунт'})).toBeVisible();
  await expect(dialog).toHaveAccessibleName('Создайте аккаунт');
  await expect(dialog.getByLabel('Повторите пароль')).toHaveAttribute('autocomplete','new-password');
  await expect(dialog.getByRole('button',{name:'Закрыть'})).toBeFocused();
  await checkPage(page);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(registration).toBeFocused();
  const search = page.getByRole('textbox', {name:'Найти шаблон'});
  expect((await search.boundingBox())!.width).toBeGreaterThan(220);
  await search.fill('Быстрый старт');
  await expect(page.getByRole('main').getByRole('heading',{level:2})).toHaveCount(1);
  const choose = page.getByRole('button',{name:'Использовать шаблон «Быстрый старт»'});
  await expect(choose).toBeVisible();
  await checkPage(page);
  await choose.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveAccessibleName('С возвращением!');
  await dialog.getByRole('button',{name:'Закрыть'}).click();
  await expect(choose).toBeFocused();
  await search.fill('Нет такого шаблона');
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
  await checkPage(page);
  await page.getByRole('button',{name:'Сбросить фильтры'}).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('main').getByRole('heading',{level:2}).nth(1)).toBeVisible();
});

test('signing in after choosing a template opens only that template in the editor', async ({page}) => {
  const user = {id:'22222222-2222-4222-8222-222222222222',email:'author@example.invalid',
    emailVerified:true,role:'user',authLevel:'normal'};
  await page.route('**/auth/login',route => route.fulfill({json:{user}}));
  await page.route('**/billing/get-entitlement',route => route.fulfill({json:{tier:'pro'}}));
  await page.route('**/quizzes?*', route => route.fulfill({json:{items:[],next_cursor:null}}));
  await page.goto('/#/templates');
  const title = page.getByRole('heading',{name:'Быстрый старт'});
  await title.scrollIntoViewIfNeeded();
  const box = (await title.boundingBox())!;
  await page.mouse.click(box.x + box.width/2, box.y + box.height/2);
  const form = page.getByRole('dialog');
  await form.getByLabel('Email адрес').fill(user.email);
  await form.getByLabel('Пароль',{exact:true}).fill('Example9!');
  await form.getByRole('button',{name:'Войти в аккаунт'}).click();
  await expect(page).toHaveURL(/#\/editor$/);
  await expect(page.getByPlaceholder('Без названия',{exact:true})).toHaveValue('Опрос пользователей');
  await expect(page.locator('.react-flow__node')).toHaveCount(4);
});

test('copying after login loads the full quiz once and opens its private copy', async ({page}) => {
  const user = {id:'22222222-2222-4222-8222-222222222222', email:'author@example.invalid',
    emailVerified:true,role:'user',authLevel:'normal'};
  const source = '11111111-1111-4111-8111-111111111111';
  const copy = '33333333-3333-4333-8333-333333333333';
  const summary = { id:source, name:'Источник', published_at:'2026-01-01T00:00:00Z',
    is_summary:true, quiz_data:{nodes:[],edges:[],description:'Кратко',cover_image_url:'/missing-cover.webp'} };
  const content = {nodes:[{id:'first',type:'startNode',position:{x:0,y:0},data:{label:'Старт'}}],edges:[]};
  const writes: unknown[] = [];
  let reads = 0;
  await page.route('**/auth/login',route => route.fulfill({json:{user}}));
  await page.route('**/billing/get-entitlement',route => route.fulfill({json:{tier:'pro'}}));
  await page.route('**/quizzes?*',route => route.fulfill({json:{items:[summary],total:1,next_cursor:null}}));
  await page.route('**/quizzes/'+source+'?view=player', route => {
    reads++;
    return route.fulfill({json:{id:source,name:summary.name,quiz_data:content}});
  });
  await page.route('**/quizzes',route => {
    const payload = route.request().postDataJSON();
    writes.push(payload);
    return route.fulfill({json:{...payload,id:copy,user_id:user.id,revision:1}});
  });
  await page.goto('/#/public');
  const button = page.getByRole('button',{name:'Копировать',exact:true});
  await expect(page.locator('main img')).toHaveAttribute('src',/^\/assets\/landing\/.+\.webp$/);
  await expect(page.getByRole('button',{name:'Развернуть'})).toHaveCount(0);
  await button.click();
  const form = page.getByRole('dialog');
  await expect(form).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(form).toHaveCount(0);
  expect(reads).toBe(0);
  await button.click();
  await form.getByLabel('Email адрес').fill(user.email);
  await form.getByLabel('Пароль',{exact:true}).fill('Example9!');
  await form.getByRole('button',{name:'Войти в аккаунт'}).click();
  await expect(page).toHaveURL(new RegExp('#/editor/'+copy+'$'));
  await expect(page.getByPlaceholder('Без названия',{exact:true})).toHaveValue('Источник (Копия)');
  await expect(page.locator('.react-flow__node')).toHaveCount(1);
  expect(reads).toBe(1);
  expect(writes).toEqual([{name:'Источник (Копия)',visibility:'private',quiz_data:content}]);
});
