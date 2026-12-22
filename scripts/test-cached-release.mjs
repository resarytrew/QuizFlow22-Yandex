// Build two isolated copies of the app. Browser request interception disables
// Chromium's HTTP cache, so the fixtures and the files share a real HTTP server.
import { chromium } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, cp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('..', import.meta.url));
const cache = join(root, '.cache');
await mkdir(cache, {recursive:true});
const dir = await mkdtemp(join(cache, 'cached-release-'));
const id = '22222222-2222-4222-8222-222222222222';
let templateId, base;
const assets = new Map();
const writes = [], reads = [], hits = [];
const contentTypes = {'.html':'text/html', '.css':'text/css', '.js':'application/javascript', '.svg':'image/svg+xml'};
const server = createServer(async (req,res) => {
  const {pathname, searchParams} = new URL(req.url, 'http://localhost');
  const path = pathname === '/' ? 'index.html' : pathname.slice(1);
  if (assets.has(path)) {
    const {cache, bytes} = assets.get(path);
    hits.push(path);
    res.writeHead(200, {'Cache-Control':cache,'Content-Type':contentTypes[extname(path)] || 'application/octet-stream'}).end(bytes);
    return;
  }
  const json = value => res.writeHead(200, {'Cache-Control':'no-store','Content-Type':'application/json'}).end(JSON.stringify(value));
  if (pathname.endsWith('/auth/me')) return json({user:null});
  if (pathname === base + '/quizzes/' + id && searchParams.get('view') === 'player') {
    reads.push(pathname);
    return json({id, name:'Тест', visibility:'public', quiz_data:{templateId,
      nodes:[{id:'s',type:'startNode',data:{}},
        {id:'q',type:'questionNode',data:{question:'Выберите планету',answers:[{id:'a',text:'Марс',isCorrect:true}],correctAnswer:'a'}},
        {id:'r',type:'resultNode',data:{title:'Готово'}}],
      edges:[{id:'1',source:'s',target:'q'},{id:'2',source:'q',sourceHandle:'a',target:'r'}],
    }});
  }
  if (pathname === base + '/results' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const result = JSON.parse(body);
    writes.push(result);
    return json({id:'saved',session_id:result.session_id});
  }
  res.writeHead(404).end();
});

async function build(version, url) {
  for (const path of ['src/engine/index.ts','services/templates/science.ts']) {
    const source = await readFile(join(root,path),'utf8');
    const marker = '\ndocument.documentElement.dataset.release = "' + version + '";\n';
    const data = 'const quizData = %%QUIZ_DATA_INJECTION%%;';
    const changed = path.endsWith('science.ts') ? source.replace(data, data + marker) : source + marker;
    assert.notEqual(changed, source);
    await writeFile(join(dir,path), changed);
  }
  const result = spawnSync(process.execPath,[join(root,'node_modules/vite/bin/vite.js'),'build'],{
    cwd:dir,env:{...process.env,VITE_API_URL:url},encoding:'utf8',timeout:120000,
  });
  if (result.error) throw result.error;
  assert.equal(result.status,0,result.stderr);
  const {plan} = await import(pathToFileURL(join(dir,'deploy/static-files.mjs')));
  const files = await plan();
  for (const file of files) {
    const bytes = await readFile(join(dir,'dist',file.path));
    assets.set(file.path,{cache:file.cache,bytes});
  }
  return files.filter(f=>/^assets\/__quiz_.+-[0-9a-f]{16}\.js$/.test(f.path)).map(f=>f.path);
}

let browser;
try {
  for (const path of [
    '.generated/quizEngine.iife.js','components','src','public','hooks','store','services','utils','data','seo',
    'index.html','index.tsx','index.css','play.ts','play.html','package.json','tsconfig.json','types.ts',
    'build/template-runners.ts','tailwind.config.js','tailwind.quiz.config.js','postcss.config.js','vite.config.ts','vite-plugin-quiz-engine.ts',
    'yc-functions/_shared','deploy/static-files.mjs',
  ]) await cp(join(root,path),join(dir,path),{recursive:true});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  browser = await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on('pageerror', err=>errors.push(err.message));
  const versions = new Set();
  for (const version of ['A','B']) {
    base = version === 'A' ? '/gateway/api' : '/api';
    const scripts = await build(version, version === 'A' ? origin + base + '/' : '');
    assert.equal(scripts.length,7);
    for (const script of scripts) versions.add(script);
    for (const template of ['default','science']) {
      templateId = template;
      const start = writes.length;
      const name = template === 'default' ? 'engine' : 'template_runner_science';
      const script = scripts.find(s => s.includes('__quiz_' + name + '-'));
      // A different document URL causes a full navigation without a cache bypass.
      await page.goto(origin + '/?run=' + start + '#/play/' + id,{waitUntil:'domcontentloaded'});
      const frame = page.frameLocator('iframe[title="Quiz Player"]');
      await frame.locator('html[data-release="'+version+'"]').waitFor({state:'attached'});
      await frame.getByText('Марс').first().click();
      await frame.getByText('Готово',{exact:true}).first().waitFor();
      await frame.getByText('Отправляем результат…').waitFor({state:'hidden'});
      assert.equal(writes.length,start+1);
      assert.equal(writes.at(-1).final_node_title,'Готово');
      assert.equal(reads.length,writes.length);
      assert.equal(hits.filter(path=>path===script).length,1);
      // The same immutable file must now be in the actual HTTP cache.
      await page.evaluate(async path => (await fetch('/' + path)).text().then(text=>text.length),script);
      assert.equal(hits.filter(path=>path===script).length,1);
      console.log('Verified',version,base,script,'GET + POST, cache hit');
    }
  }
  // Only the engine and science changed. All five other URLs remain stable.
  assert.equal(versions.size,9);
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  server.close();
  await rm(dir, {recursive:true,force:true});
}
