import { expect, test } from '@playwright/test';
import { isolateBrowser } from '../isolateBrowser';

function card(i: number) {
  return {
    id: '11111111-1111-4111-8111-' + String(i).padStart(12, '0'),
    name: 'Викторина №' + i, published_at: '2026-01-01T00:00:00Z',
    question_count: 3, is_summary: true,
    quiz_data: { templateId: i > 12 ? 'math' : 'default', keywords: i === 14 ? ['Логика'] : [], nodes: [] },
  };
}

test('gallery retries the next page, then resets the cursor on each filter', async ({page, baseURL}) => {
  await isolateBrowser(page, baseURL);
  await page.route('**/auth/me', route => route.fulfill({json:{user:null}}));
  const requests: URLSearchParams[] = [];
  let failed = false;
  await page.route('**/quizzes?*', route => {
    const params = new URL(route.request().url()).searchParams;
    requests.push(params);
    if (params.has('cursor')) {
      if (!failed) {
        failed = true;
        return route.fulfill({ status: 503, json: {error: 'temporary'} });
      }
      return route.fulfill({json: {items:[card(13),card(14)],next_cursor:null}});
    }
    const all = Array.from({length:14}, (_, i) => card(i+1));
    const items = all.filter(c => (!params.has('template') || params.get('template') === c.quiz_data.templateId)
      && (!params.has('keyword') || c.quiz_data.keywords.includes(params.get('keyword')!))
      && c.name.toLowerCase().includes(params.get('q')?.toLowerCase() ?? ''));
    return route.fulfill({json: {items:items.slice(0,12),total:items.length,
      next_cursor: items.length > 12 ? 'next-batch' : null,
      facets:{templates:['default','math'],keywords:['Логика']}}});
  });
  await page.goto('/#/public');
  const cards = page.locator('main h3 a');
  const more = page.getByRole('button',{name:'Загрузить ещё'});
  await expect(cards).toHaveCount(12);
  expect(requests[0].get('limit')).toBe('12');
  expect(requests[0].get('facets')).toBe('true');
  await more.click();
  await expect(page.getByRole('alert')).toContainText('следующую страницу');
  await expect(cards).toHaveCount(12);
  await more.click();
  await expect(cards).toHaveCount(14);
  await expect(more).toHaveCount(0);
  await expect(cards.last()).toHaveAttribute('href', '/quizzes/'+card(14).id+'.html');
  expect(requests.slice(-2).map(p => p.get('cursor'))).toEqual(['next-batch','next-batch']);
  await page.getByRole('button',{name:'Математика',exact:true}).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole('button',{name:'Логика',exact:true}).click();
  await expect(cards).toHaveText(['Викторина №14']);
  const search = page.getByRole('textbox',{name:'Найти квиз'});
  await search.fill('  Викторина №13  ');
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
  expect(Object.fromEntries(requests.at(-1)!)).toMatchObject({q:'Викторина №13',template:'math',keyword:'Логика'});
  await page.getByRole('button',{name:'Сбросить фильтры'}).click();
  await expect(cards).toHaveCount(12);
  await expect(search).toHaveValue('');
  expect(requests.filter(p => p.has('cursor'))).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('gallery rejects a cursor cycle before appending, then retries and reuses cursors after search', async ({page, baseURL}) => {
  await isolateBrowser(page, baseURL);
  await page.route('**/auth/me', route => route.fulfill({json:{user:null}}));
  const requests: Array<string | null> = [];
  let cycle = true;
  await page.route('**/quizzes?*', route => {
    const params = new URL(route.request().url()).searchParams;
    const cursor = params.get('cursor');
    requests.push(cursor);
    const filtered = params.has('q');
    if (!cursor) return route.fulfill({json:{items:[card(filtered ? 11 : 1)], total:3, next_cursor:'one'}});
    if (cursor === 'one') return route.fulfill({json:{items:[card(filtered ? 12 : 2)], next_cursor:'two'}});
    if (cycle) {
      cycle = false;
      return route.fulfill({json:{items:[card(99)], next_cursor:'one'}});
    }
    return route.fulfill({json:{items:[card(filtered ? 13 : 3)], next_cursor:null}});
  });
  await page.goto('/#/public');
  const cards = page.locator('main h3 a');
  const more = page.getByRole('button', {name:'Загрузить ещё'});
  const warning = page.getByRole('alert');
  await more.click();
  await expect(cards).toHaveCount(2);
  await more.click();
  await expect(warning).toContainText('следующую страницу');
  await expect(cards).toHaveText([card(1).name, card(2).name]);
  await more.click();
  await expect(cards).toHaveText([card(1).name, card(2).name, card(3).name]);
  await expect(warning).toHaveCount(0);
  await expect(more).toHaveCount(0);
  await page.getByRole('textbox', {name:'Найти квиз'}).fill('№1');
  await expect(cards).toHaveText([card(11).name]);
  await more.click();
  await expect(cards).toHaveCount(2);
  await more.click();
  await expect(cards).toHaveText([card(11).name, card(12).name, card(13).name]);
  await expect(more).toHaveCount(0);
  expect(requests).toEqual([null,'one','two','two',null,'one','two']);
});

test('a cancelled page cannot affect cards or cursors of a new search', async ({page, baseURL}) => {
  await isolateBrowser(page, baseURL);
  await page.route('**/auth/me', route => route.fulfill({json:{user:null}}));
  let release!: () => void;
  const slow = new Promise<void>(resolve => { release = resolve; });
  const params = (url: string) => new URL(url).searchParams;
  await page.route('**/quizzes?*', async route => {
    const query = params(route.request().url());
    if (!query.has('cursor')) return route.fulfill({json:{
      items:[card(query.has('q') ? 11 : 1)], total:3, next_cursor:'one',
    }});
    if (!query.has('q')) {
      await slow;
      return route.fulfill({json:{items:[card(99)], next_cursor:'two'}});
    }
    if (query.get('cursor') === 'one') return route.fulfill({json:{items:[card(12)], next_cursor:'two'}});
    return route.fulfill({json:{items:[card(13)], next_cursor:null}});
  });
  await page.goto('/#/public');
  const cards = page.locator('main h3 a');
  const more = page.getByRole('button', {name:'Загрузить ещё'});
  const started = page.waitForRequest(r => params(r.url()).get('cursor') === 'one');
  await more.click();
  const pending = await started;
  const cancelled = page.waitForEvent('requestfailed', r => r === pending);
  await page.getByRole('textbox', {name:'Найти квиз'}).fill('№1');
  await expect(cards).toHaveText([card(11).name]);
  release();
  await cancelled;
  await more.click();
  await expect(cards).toHaveCount(2);
  await more.click();
  await expect(cards).toHaveText([card(11).name, card(12).name, card(13).name]);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(more).toHaveCount(0);
});

test('gallery shares the confirmed card and keeps a playable link during an outage', async ({page, baseURL}) => {
  await isolateBrowser(page, baseURL);
  const quiz = card(1);
  const path = '/quizzes/' + quiz.id + '.html';
  const play = '/play.html?play=' + quiz.id;
  await page.route('**/auth/me', route => route.fulfill({json:{user:null}}));
  await page.route('**/quizzes?*', route => route.fulfill({json:{items:[quiz], total:1, next_cursor:null}}));
  // Keep the test clipboard in the page. No OS permissions or writes.
  await page.addInitScript(() => {
    const record = (value:string) => {
      const data = document.documentElement.dataset;
      if (data.denyCopy) throw new Error('Permission denied');
      data.copied = value;
    };
    Object.defineProperty(navigator, 'clipboard', {value: {
      write: async (items: ClipboardItem[]) => record(await (await items[0].getType('text/plain')).text()),
      writeText: async (text: string) => record(text),
    }});
  });
  let mode: 'live' | 'spa' | 'down' = 'live';
  const methods: string[] = [];
  await page.route('**' + path, async route => {
    methods.push(route.request().method());
    const headers: Record<string,string> = { 'Cache-Control':'no-store', 'Content-Type':'text/html' };
    if (mode === 'live') headers['X-Potok-Page'] = 'quiz';
    await route.fulfill({status:mode === 'down' ? 503 : 200, headers, body:''});
  });
  await page.route('**/quizzes/' + quiz.id + '?*', route => route.fulfill({json:{
    id:quiz.id, name:quiz.name, visibility:'public',
    quiz_data:{ templateId:'default', nodes:[
      {id:'s',type:'startNode',data:{label:'Старт'}},
      {id:'q',type:'questionNode',data:{question:'Сколько будет два плюс два?', answers:[{id:'a',text:'Четыре'}]}},
      {id:'r',type:'resultNode',data:{title:'Готово'}},
    ], edges:[{id:'1',source:'s',target:'q'},{id:'2',source:'q',sourceHandle:'a',target:'r'}]},
  }}));
  await page.goto('/#/public');
  const link = page.getByRole('link',{name:quiz.name, exact:true});
  const copy = page.getByRole('button',{name:'Скопировать ссылку', exact:true});
  await expect(link).toHaveAttribute('href', path);
  await copy.click();
  await expect(page.locator('html')).toHaveAttribute('data-copied', baseURL + path);
  mode = 'spa';
  await copy.click();
  await expect(page.locator('html')).toHaveAttribute('data-copied', baseURL + play);
  mode = 'down';
  await page.evaluate(() => { document.documentElement.dataset.denyCopy = 'yes'; });
  await copy.click();
  await expect(page.getByRole('textbox',{name:'Ссылка на квиз'})).toHaveValue(baseURL + play);
  await link.click();
  await expect(page).toHaveURL(baseURL + play);
  await expect(page.getByText('Четыре').first()).toBeVisible();
  expect(methods).toEqual(['HEAD','HEAD','HEAD','HEAD']);
});
