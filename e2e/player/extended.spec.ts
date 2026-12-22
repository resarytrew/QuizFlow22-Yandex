import { expect, test, type Page, type Route } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { isolateBrowser } from '../isolateBrowser';

const id = '11111111-1111-4111-8111-111111111111';
const url = '/play.html?play=' + id;
const interactive = ['default', 'army', 'history', 'science', 'math', 'newyear', 'ww2', 'economic', 'yandex'];

function fixture(templateId: string, multi = false) {
  return { id, name: 'Викторина', visibility: 'public', quiz_data: {
    templateId, designSettings: { screenQuiz: { timerSeconds: 5, introEnabled: false } },
    nodes: [
      { id:'s', type:'startNode', data:{} },
      { id:'q', type:multi ? 'multipleChoiceNode' : 'questionNode', data:{
        label:'Вопрос', question:'Выберите планету', buttonText:'Проверить ответ',
        answers:[{id:'a',text:'Марс',isCorrect:true},{id:'b',text:'Венера',isCorrect:false}],
        correctAnswer:'a', correctOptions:['a'], minSelections:1,
      }},
      { id:'yes', type:'resultNode', data:{title:'Завершено успешно'} },
      { id:'no', type:'resultNode', data:{title:'Ошибочный итог'} },
    ],
    edges:[
      {id:'1', source:'s',target:'q'},
      {id:'2', source:'q',sourceHandle:multi ? 'correct-0' : 'b',target:'no'},
      {id:'3', source:'q',sourceHandle:multi ? 'correct-1' : 'a',target:'yes'},
    ],
  }};
}

test.beforeEach(async ({page,baseURL}) => {
  await isolateBrowser(page, baseURL);
  await page.route('**/auth/me', route => route.fulfill({ json: {user:null} }));
});

async function choose(page: Page, template: string, multi = false) {
  await expect(page.getByText('Марс').first()).toBeVisible();
  if (template === 'newyear' && !multi) await page.locator('#frost-canvas.active').click();
  await page.getByText('Марс').first().click();
  if (multi) await page.getByRole('button',{name:/Проверить ответ/i}).click();
  else if (template === 'history') await page.getByRole('button',{name:/Ответить/}).click();
}

async function quiz(page: Page, template: string, multi = false) {
  await page.route('**/quizzes/' + id + '?*', route => route.fulfill({json:fixture(template, multi)}));
}

for (const template of interactive) {
  test('uses editor count handles for multiple choice ' + template, async ({page}) => {
    await quiz(page, template, true);
    const saved: string[] = [];
    await page.route('**/results', route => {
      const body = route.request().postDataJSON();
      saved.push(body.final_node_title);
      return route.fulfill({status:201,json:{id:'ok',session_id:body.session_id}});
    });
    await page.goto(url);
    await choose(page, template, true);
    await expect.poll(() => saved).toEqual(['Завершено успешно']);
  });
}

for (const template of [...interactive, 'screenQuiz']) {
  test('offline HTML file ' + template, async ({page,context,browserName},info) => {
    await quiz(page, template);
    // Capture the actual production generator output before any script mutates it.
    await page.addInitScript(() => {
      if (location.protocol === 'file:') return;
      Object.defineProperty(document, 'open', { value: () => document });
      document.write = (source: string) => { (window as Window & {file?:string}).file = source; };
    });
    await page.goto(url);
    const source = await page.waitForFunction(() => (window as Window & {file?:string}).file);
    const file = info.outputPath('export.html');
    await writeFile(file, await source.jsonValue() as string);
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const writes: string[] = [];
    page.on('request', req => { if (req.method() === 'POST') writes.push(req.url()); });
    await page.unrouteAll();
    // WebKit rejects even file: navigation in Playwright offline mode.
    // Block HTTP(S) before navigation so the export cannot rely on the network.
    if (browserName === 'webkit') {
      await context.route(/^https?:/i, route => route.abort('internetdisconnected'));
    } else {
      await context.setOffline(true);
    }
    await page.goto(pathToFileURL(file).href);
    if (template !== 'screenQuiz') {
      await choose(page, template);
      await expect(page.getByText(/Автономный режим/)).toBeVisible();
    } else {
      await expect(page.getByText('Марс').first()).toBeVisible();
      await expect(page.getByText(/Завершено успешно/i).first()).toBeVisible();
    }
    expect(errors).toEqual([]);
    expect(writes).toEqual([]);
  });
}

for (const template of ['default','science']) {
  test('retries unconfirmed submissions without losing the session ' + template, async ({page}) => {
    await quiz(page, template);
    const writes: string[] = [];
    await page.route('**/results', async (route: Route) => {
      const payload = route.request().postDataJSON();
      writes.push(route.request().postData()!);
      switch (writes.length) {
        case 1: return route.abort('internetdisconnected');
        case 2: return route.fulfill({status:503, json:{error:'retry'}});
        case 3: return route.fulfill({status:409, json:{error:'conflict'}});
        case 4: return route.fulfill({status:200, contentType:'application/json',body:'{'});
        case 5: return route.fulfill({status:201, json:{id:'wrong',session_id:'another'}});
        default: return route.fulfill({status:201, json:{id:'ok',session_id:payload.session_id}});
      }
    });
    await page.goto(url);
    await choose(page,template);
    for (let attempt = 1; attempt <= 5; attempt++) {
      await expect(page.getByText(attempt === 3 ? /уже есть результат/ : /Не удалось подтвердить/)).toBeVisible();
      expect(writes.length).toBe(attempt);
      await page.getByRole('button',{name:'Повторить',exact:true}).click();
    }
    await expect.poll(() => writes.length).toBe(6);
    await expect(page.getByRole('button',{name:'Повторить',exact:true})).toHaveCount(0);
    await expect(page.getByText(/Отправляем результат/)).toHaveCount(0);
    expect(new Set(writes).size).toBe(1);
    expect(JSON.parse(writes[0]).session_id).toBeTruthy();
    expect(JSON.parse(writes[0]).submission_id).toMatch(/^[a-f0-9-]{36}$/);
  });
}

for (const path of [url, '/#/play/' + id]) {
  for (const status of [404, 503]) {
    test('distinguishes ' + status + ' on ' + path, async ({page}) => {
      await page.route('**/quizzes/' + id + '?*', route => route.fulfill({status,json:{error:'unavailable'}}));
      await page.goto(path);
      await expect(page.getByText(status === 404 ? /Квиз не найден/ : /сервис/i).first()).toBeVisible();
    });
  }
}

for (const template of interactive) {
  test('validates text alternatives and keyword branches ' + template, async ({page}) => {
    const textNode = (id: string, data: Record<string, unknown>) => ({
      id, type: 'textInputNode',
      data: {label:id, question:'Ответ ' + id, buttonText:'Проверить текст', ...data},
    });
    const data = {
      id, name: 'Проверка ответов', visibility: 'public', quiz_data: {
        templateId:template, designSettings:{},
        nodes:[
          {id:'s',type:'startNode',data:{}},
          textNode('first',{acceptedAnswers:['Марс', 'Mars']}),
          textNode('second',{keyword:'планета'}),
          textNode('third',{acceptedAnswers:['Марс','Mars'], keyword:'земля'}),
          {id:'done',type:'resultNode',data:{title:'Три шага'}},
          {id:'error',type:'resultNode',data:{title:'Ошибка проверки'}},
        ],
        edges:[
          {id:'1',source:'s',target:'first'},
          {id:'2',source:'first',target:'error',sourceHandle:'correct'},
          {id:'3',source:'first',target:'second',sourceHandle:'incorrect'},
          {id:'4',source:'second',target:'error',sourceHandle:'incorrect'},
          {id:'5',source:'second',target:'third',sourceHandle:'correct'},
          {id:'6',source:'third',target:'error',sourceHandle:'incorrect'},
          {id:'7',source:'third',target:'done',sourceHandle:'correct'},
        ],
      },
    };
    await page.route('**/quizzes/' + id + '?*', route => route.fulfill({json:data}));
    const reports: string[] = [];
    await page.route('**/results', route => {
      const body = route.request().postDataJSON();
      reports.push(body.final_node_title);
      return route.fulfill({status:201,json:{id:'ok',session_id:body.session_id}});
    });
    await page.goto(url);
    for (const [step, text] of [['first', 'Марсель'], ['second', 'Эта ПЛАНЕТА красная'], ['third', ' mArS ']]) {
      const field = page.getByRole('textbox', {name: 'Ответ ' + step, exact: true});
      if (template === 'newyear') await page.locator('#frost-canvas.active').click();
      await field.fill(text, {timeout:7000});
      await page.getByRole('button', {name:/Проверить текст|Открыть сейф/i}).click();
    }
    await expect.poll(() => reports).toEqual(['Три шага']);
  });
}

for (const template of interactive) {
  test('only records exits on a non-persisted pagehide, including the path ' + template, async ({page}) => {
    await quiz(page, template);
    await page.addInitScript(() => {
      const beacons: string[] = [];
      Object.defineProperty(window,'beacons',{value:beacons});
      Object.defineProperty(navigator,'sendBeacon',{ value: (_url: string, data: string) => {
        beacons.push(data);
        return true;
      }});
    });
    const saved: Array<{session_id: string; submission_id: string}> = [];
    await page.route('**/results', route => {
      const body = route.request().postDataJSON();
      saved.push(body);
      return route.fulfill({status:201,json:{id:'ok',session_id:body.session_id}});
    });
    await page.goto(url);
    await expect(page.getByText('Марс').first()).toBeVisible();
    const reports = await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}));
      return (window as Window & {beacons?:string[]}).beacons?.map(data=>JSON.parse(data));
    });
    expect(reports).toHaveLength(1);
    expect(reports?.[0]).toMatchObject({quiz_id:id,results_data:{abandoned:true,lastNodeId:'q'}});
    expect(reports?.[0].path_data.at(-1)).toMatchObject({nodeId:'q'});
    if (template === 'army') {
      expect(reports?.[0].exit_revision).toBe(0);
      for (const revision of [1,2]) {
        await page.reload();
        await expect(page.getByText('Марс').first()).toBeVisible();
        const resumed = await page.evaluate(() => {
          window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}));
          const records = (window as Window & {beacons?:string[]}).beacons ?? [];
          return records.map(data => JSON.parse(data));
        });
        expect(resumed).toHaveLength(1);
        expect(resumed[0]).toMatchObject({
          exit_revision:revision, session_id:reports?.[0].session_id, submission_id:reports?.[0].submission_id,
          results_data:{abandoned:true,lastNodeId:'q'},
        });
        expect(resumed[0].time_spent_seconds).toBeGreaterThanOrEqual(reports?.[0].time_spent_seconds);
      }
    }
    await choose(page, template);
    await expect.poll(() => saved.length).toBe(1);
    if (template === 'army') {
      expect(reports?.[0]).toMatchObject({session_id:saved[0].session_id, submission_id:saved[0].submission_id});
      expect(saved[0].submission_id).toBeTruthy();
    }
    const beacons = await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}));
      return (window as Window & {beacons?: string[]}).beacons?.length;
    });
    expect(beacons).toBe(1);
  });
}

for (const template of interactive) {
  test('rejects a complete set with an extra wrong answer ' + template, async ({page}) => {
    const data = fixture(template, true);
    Object.assign(data.quiz_data.edges[2], {data:{effects:[{variableName:'score',op:'add',value:10}]}});
    await page.route('**/quizzes/' + id + '?*', route => route.fulfill({json:data}));
    const reports: Array<{final_node_title:string;score:number}> = [];
    await page.route('**/results', route => {
      const body = route.request().postDataJSON();
      reports.push(body);
      return route.fulfill({status:201,json:{id:'ok',session_id:body.session_id}});
    });
    await page.goto(url);
    await page.getByText('Марс').first().click();
    await page.getByText('Венера').first().click();
    await page.getByRole('button',{name:/Проверить ответ/i}).click();
    await expect.poll(() => reports.length).toBe(1);
    expect(reports[0]).toMatchObject({final_node_title:'Ошибочный итог', score:0});
  });
}

test('accepts numeric parameters in legacy player links', async ({ page }) => {
  await quiz(page, 'default');
  await page.goto('/#/play/' + id + '?preview=1&startNodeId=42');
  const frame = page.frameLocator('iframe[title="Quiz Player"]');
  await expect(frame.getByText('Марс').first()).toBeVisible();
});
