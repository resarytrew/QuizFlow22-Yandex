import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const site = 'https://mykviz.ru';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const catalog = page => page === 1 ? '/quizzes/index.html' : `/quizzes/page-${page}.html`;
const card = id => `/quizzes/${id}.html`;
const shard = index => `/quizzes/sitemap-${index + 1}.xml`;
const pageSize = 24;
const shardSize = 1000;

async function galleryPaths(base, request) {
  const paths = new Set();
  const cursors = new Set();
  const url = new URL(base + '/quizzes?public=true&summary=true&paged=true&limit=200');
  for (;;) {
    const response = await request(url.href, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
    assert.equal(response.status, 200, 'Gallery API');
    const { items, next_cursor: cursor } = await response.json();
    assert.ok(Array.isArray(items) && items.length <= 200, 'Expected a paginated gallery');
    for (const row of items) {
      assert.ok(uuid.test(row.id), 'Invalid gallery id');
      const path = card(row.id);
      assert.ok(!paths.has(path), 'Duplicate gallery item ' + path);
      paths.add(path);
    }
    if (cursor === null) return paths;
    assert.ok(items.length && typeof cursor === 'string' && cursor.length && !cursors.has(cursor),
      'Invalid or repeated gallery cursor');
    cursors.add(cursor);
    url.searchParams.set('cursor', cursor);
  }
}

function locations(text, kind) {
  const { window } = new JSDOM(text, { contentType: 'text/xml' });
  try {
    const doc = window.document;
    assert.equal(doc.documentElement.localName, kind);
    assert.equal(doc.documentElement.namespaceURI, 'http://www.sitemaps.org/schemas/sitemap/0.9');
    const item = kind === 'sitemapindex' ? 'sitemap' : 'url';
    return Array.from(doc.documentElement.children, node => {
      assert.equal(node.localName, item);
      const loc = node.querySelectorAll('loc');
      assert.equal(loc.length, 1, 'Each sitemap entry needs exactly one loc');
      const path = new URL(loc[0].textContent).pathname;
      assert.equal(loc[0].textContent, site + path, 'Expected a canonical URL without query or hash');
      return path;
    });
  } finally { window.close(); }
}

export async function checkPublicSeo(origin, apiBase, { full = false, request = fetch } = {}) {
  origin = origin.replace(/\/$/, '');
  const base = (apiBase || (origin === site ? 'https://api.mykviz.ru/api' : origin + '/api')).replace(/\/$/, '');
  async function fetchPage(path, mime, status = 200, method = 'GET') {
    const response = await request(origin + path, { method, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    const label = method + ' ' + path;
    assert.equal(response.status, status, label);
    if (status === 200 && /^\/quizzes\/[a-f0-9-]{36}\.html$/.test(path)) {
      assert.equal(response.headers.get('x-potok-page'), 'quiz', label + ' share link');
    }
    assert.ok(response.headers.get('content-type')?.includes(mime), label + ' MIME');
    assert.equal(response.headers.get('cache-control'), 'no-store', label + ' cache');
    if (status === 404) assert.equal(response.headers.get('x-robots-tag'), 'noindex', label);
    if (status === 200) assert.doesNotMatch(response.headers.get('x-robots-tag') || '', /noindex/i, label);
    const text = await response.text();
    if (method === 'HEAD') assert.equal(text, '', label);
    return text;
  }

  const index = '/quizzes/sitemap.xml';
  const maps = locations(await fetchPage(index, 'xml'), 'sitemapindex');
  await fetchPage(index, 'xml', 200, 'HEAD');
  const gallery = await galleryPaths(base, request);
  const shards = Math.ceil(gallery.size / shardSize);
  const pages = Math.max(1, Math.ceil(gallery.size / pageSize));
  assert.deepEqual(maps, ['/quizzes/catalog-sitemap.xml', ...Array.from({ length: shards }, (_, i) => shard(i))],
    'Unexpected sitemap index for the gallery size');
  const catalogs = locations(await fetchPage(maps[0], 'xml'), 'urlset');
  assert.deepEqual(catalogs, Array.from({ length: pages }, (_, i) => catalog(i + 1)), 'Missing or duplicate catalog page');

  const paths = [];
  const checks = [];
  const sample = (index, count) => full || index < 25 || index === count - 1;
  for (const map of maps.slice(1)) {
    const batch = locations(await fetchPage(map, 'xml'), 'urlset');
    assert.equal(batch.length, Math.min(shardSize, gallery.size), 'Wrong URL count in ' + map);
    for (const [i, path] of batch.entries()) {
      assert.ok(gallery.has(path), 'Duplicate or non-public card ' + path);
      gallery.delete(path);
      paths.push(path);
      if (sample(i, batch.length)) checks.push({ path });
    }
  }
  assert.equal(gallery.size, 0, 'Gallery cards missing from sitemap');
  const details = checks.length;
  for (const [i, path] of catalogs.entries()) {
    if (sample(i, catalogs.length)) checks.push({ path, page: i });
  }

  async function checkHtml({ path, page }) {
    const html = await fetchPage(path, 'text/html');
    const { window } = new JSDOM(html);
    try {
      const doc = window.document;
      const canonical = site + path;
      assert.equal(doc.documentElement.lang, 'ru', path);
      assert.equal(doc.querySelector('meta[property="og:image"]')?.content, site + '/og-image.png', path);
      assert.equal(doc.querySelector('meta[property="og:url"]')?.content, canonical, path);
      assert.ok(doc.querySelector('meta[property="og:title"]')?.content.trim(), path);
      assert.equal(doc.querySelectorAll('h1').length, 1, path);
      assert.equal(doc.querySelector('link[rel=canonical]')?.href, canonical, path);
      assert.ok(doc.querySelector('meta[name=description]')?.content.trim(), path);
      assert.ok(!doc.querySelector('script'), 'Summary pages work without scripts');
      if (page === undefined) {
        assert.equal(doc.querySelector('.start')?.href, site + '/#/play/' + path.slice('/quizzes/'.length, -5), path);
      } else {
        const expected = paths.slice(page * pageSize, (page + 1) * pageSize);
        assert.deepEqual(Array.from(doc.querySelectorAll('article h2 a'), a => a.href),
          expected.map(item => site + item), 'Catalog and sitemap disagree on ' + path);
        const adjacent = [catalogs[page - 1], catalogs[page + 1]].filter(Boolean);
        assert.deepEqual(Array.from(doc.querySelectorAll('nav[aria-label="Страницы каталога"] a'), a => a.href),
          adjacent.map(item => site + item), 'Broken catalog navigation on ' + path);
      }
    } finally { window.close(); }
  }
  for (let start = 0; start < checks.length; start += 4) {
    await Promise.all(checks.slice(start, start + 4).map(checkHtml));
  }
  await fetchPage(catalog(1), 'text/html', 200, 'HEAD');
  if (paths.length) await fetchPage(paths[0], 'text/html', 200, 'HEAD');
  const missing = card('00000000-0000-0000-0000-000000000000');
  for (const method of ['GET', 'HEAD']) await fetchPage(missing, 'text/html', 404, method);
  console.log(`Public quiz SEO verified on ${origin}: ${maps.length} sitemaps, ${checks.length} sampled pages (${details} cards), ${paths.length} public quizzes, ${pages} catalog pages, GET/HEAD, missing-quiz 404 and no-store.`);
  return { quizzes: paths.length, pages, details };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await checkPublicSeo(process.argv[2] || site, process.argv[3], { full: process.env.SEO_FULL === '1' });
}
