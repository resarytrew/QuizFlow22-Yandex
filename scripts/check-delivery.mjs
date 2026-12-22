import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { plan } from '../deploy/static-files.mjs';

const origin = process.argv[2];
const files = await plan();
const scripts = await Promise.all(files.filter(f => /^assets\/.*\.js$/.test(f.path) && !f.path.includes('__quiz_'))
  .map(f => readFile(new URL('../dist/' + f.path, import.meta.url),'utf8')));
// Compat aliases remain revalidated for old tabs. New pages must use only
// compiled runners and content-addressed engine URLs.
const legacy = /(?:__quiz_(?:engine|template_runner)\.js|data-quiz-inline-script)/i;
for (const source of scripts) assert(!legacy.test(source), 'Unversioned preview dependency in application code');
let checked = 0;
for (const file of files) {
  const { path, cache } = file;
  const match = /^assets\/__quiz_(?:engine|template_runner_\w+)-([a-f0-9]{16})\.js$/.exec(path);
  const entry = ['index.html','play.html','og-image.png','sitemap.xml','robots.txt'].includes(path);
  if (!entry && !match && !path.startsWith('legal/') && !/^(?:assets\/)?(?:__quiz_engine|__quiz_template_runner|legal-redirect)\.js$/.test(path)) continue;
  const bytes = await readFile(new URL('../dist/' + path, import.meta.url));
  if (path.endsWith('.html') || match) {
    assert(!legacy.test(bytes.toString()), 'Unversioned preview dependency in ' + path);
  }
  if (path === 'index.html') {
    const policy = bytes.toString().match(/content="[^"]*?script-src ([^;]+)/i)?.[1];
    assert(policy && policy.includes("'self'") && !/unsafe-eval|unsafe-inline/.test(policy), 'Unexpected SPA script policy');
  }
  if (match) {
    assert(!/%%QUIZ_DATA_INJECTION%%/.test(bytes.toString()), 'Uncompiled template script ' + path);
    assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 16), match[1], path);
    assert(scripts.some(source => source.includes('/' + path)), 'Unused script ' + path);
  }
  if (path.startsWith('legal/')) {
    assert(bytes.equals(await readFile(new URL('../public/' + path, import.meta.url))), 'Incorrect document ' + path);
  }
  if (origin) {
    const response = await fetch(new URL(path === 'index.html' ? '/' : '/' + path, origin), { redirect:'error', signal:AbortSignal.timeout(20000) });
    assert.equal(response.status, 200, path);
    const mime = ({js:/javascript/, css:/text\/css/, html:/text\/html/, png:/image\/png/, xml:/xml/, txt:/text\/plain/})[path.split('.').pop()];
    assert.match(response.headers.get('content-type') ?? '', mime, path);
    const header = response.headers.get('cache-control') || '';
    for (const part of cache.split(', ')) assert(header.toLowerCase().split(/,\s*/).includes(part), 'Cache-Control ' + path + ' ' + header);
    if (!match) assert(!header.includes('immutable'), path);
    assert(bytes.equals(Buffer.from(await response.arrayBuffer())), 'Stale artifact ' + path);
  }
  checked++;
}
assert.equal(files.filter(f => f.path.startsWith('legal/') && f.path.endsWith('.html')).length >= 3, true);
console.log('Verified delivery of', checked, 'documents and scripts', origin || 'in dist');
