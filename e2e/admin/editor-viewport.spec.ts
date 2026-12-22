import { test, expect, type Page } from './fixture';
import { readFileSync } from 'node:fs';

test.beforeEach(async ({ context }) => {
  const fixtures = JSON.parse(readFileSync('.cache/admin-e2e.json', 'utf8'));
  await context.addCookies([{name:'qf_session',value:fixtures.user.token,domain:'127.0.0.1',path:'/'}]);
});

async function expectStartCentered(page: Page) {
  const start=page.locator('.react-flow__node[data-id="start"]');
  await expect(start).toBeVisible();
  await expect.poll(async()=>{
    const node=await start.boundingBox();
    const canvas=await page.locator('.react-flow').boundingBox();
    if(!node||!canvas) return 10000;
    return Math.max(Math.abs(node.x+node.width/2-canvas.x-canvas.width/2),Math.abs(node.y+node.height/2-canvas.y-canvas.height/2));
  }).toBeLessThan(5);
  expect(await start.evaluate(element => {
    const bounds = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2));
  })).toBe(true);
}

test('a new quiz opens with Start centered on the canvas', async ({ page, isMobile }) => {
  await page.goto('/#/editor', {waitUntil:'networkidle'});
  await expectStartCentered(page);
  await page.screenshot({path:`.cache/editor-viewport-${isMobile?'mobile':'desktop'}.png`});
});

test('adding a second node and the first autosave preserve the camera', async ({ page, isMobile }) => {
  let releaseSave:()=>void=()=>{};
  const saveGate=new Promise<void>(resolve=>{releaseSave=resolve;});
  await page.route('**/api/quizzes',async route=>{
    if(route.request().method()==='POST') await saveGate;
    await route.fallback();
  });
  await page.goto('/#/editor',{waitUntil:'domcontentloaded'});
  if (!isMobile) await page.getByTitle('По размеру экрана', {exact:false}).click();
  await expectStartCentered(page);
  const start=page.locator('.react-flow__node[data-id="start"]');
  await expect(start).toBeInViewport();
  if (isMobile) {
    await page.getByRole('button', {name:'Блоки', exact:true}).tap();
    await page.getByRole('button', {name:'Добавить блок «Вопрос»', exact:true}).first().tap();
    await expect(page.getByRole('button', {name:'Холст', exact:true})).toHaveAttribute('aria-pressed','true');
  } else {
    const pane=page.locator('.react-flow__pane');
    const bounds=(await pane.boundingBox())!;
    const target={x:bounds.x+bounds.width/2+120,y:bounds.y+bounds.height/2+100};
    await page.getByTitle('Перетащите: Вопрос',{exact:true}).first().dragTo(pane,{targetPosition:{x:target.x-bounds.x,y:target.y-bounds.y}});
  }
  await expect(page.locator('.react-flow__node')).toHaveCount(2);
  const viewport=page.locator('.react-flow__viewport');
  // Compare the actual camera, allowing subpixel rounding at the end of fitView.
  const camera = () => viewport.evaluate(element => {
    const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
    return { x: matrix.e, y: matrix.f, zoom: matrix.a };
  });
  const before = await camera();
  releaseSave();
  await expect(page).toHaveURL(/#\/editor\/[\w-]+$/);
  // A delayed POST must reach the isolated router even for a cross-origin build.
  const id = new URL(page.url()).hash.split('/').at(-1);
  const saved = await page.request.get('/api/quizzes/' + id);
  expect(saved.status()).toBe(200);
  expect((await saved.json()).quiz_data.nodes).toHaveLength(2);
  await expect(start).toBeInViewport();
  await expect(page.locator('.react-flow__node-questionNode')).toBeInViewport();
  await expect(async () => {
    const after = await camera();
    expect(Math.abs(after.x - before.x)).toBeLessThan(1);
    expect(Math.abs(after.y - before.y)).toBeLessThan(1);
    expect(after.zoom).toBeCloseTo(before.zoom, 5);
  }).toPass({ timeout: 5000 });
  await page.screenshot({path:`.cache/editor-after-first-save-${isMobile?'mobile':'desktop'}.png`});
  // The saved project should keep its checkpoints. A subsequent new
  // document must not suggest recovering that already-saved project.
  await page.goto('/?fresh=1#/editor',{waitUntil:'networkidle'});
  await expectStartCentered(page);
  await expect(page.getByText(/Есть локальная копия/)).toHaveCount(0);
  expect(await page.evaluate(quizId => Object.keys(localStorage).some(key =>
    key.startsWith('potok_backups_v2:') && key.endsWith(':' + quizId)), id)).toBe(true);
});

test('an existing quiz with distant coordinates opens in view', async ({page}) => {
  await page.goto('/',{waitUntil:'networkidle'});
  const response=await page.request.post('/api/quizzes',{
    headers:{Origin:'http://127.0.0.1:4178'},
    data:{name:'Viewport distant nodes',quiz_data:{nodes:[
      {id:'far-start',type:'startNode',position:{x:5000,y:-2000},data:{label:'Старт'}},
      {id:'far-result',type:'resultNode',position:{x:5300,y:-1800},data:{label:'Результат'}},
    ],edges:[]}},
  });
  expect(response.status()).toBe(201);
  const quiz=await response.json();
  await page.goto('/#/editor/'+quiz.id,{waitUntil:'networkidle'});
  await expect(page.locator('.react-flow__node[data-id="far-start"]')).toBeInViewport();
  await expect(page.locator('.react-flow__node[data-id="far-result"]')).toBeInViewport();
});
