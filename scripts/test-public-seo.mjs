import { createRequire } from 'node:module';
import { createLocalServer } from './local-server.mjs';
import { checkPublicSeo } from './check-public-quiz-seo.mjs';
import { rehearseMigrations } from './test-migration-runner.mjs';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const env = process.env;
assert.equal(env.PG_DATABASE, 'quizflow_seo_test', 'Use only the isolated SEO test database');
assert(['localhost', '127.0.0.1', '::1'].includes(env.PG_HOST), 'SEO tests require local PostgreSQL');
env.PG_DISABLE_SSL = 'true';
env.SESSION_PEPPER = 'seo-tests-only';
env.OTP_PEPPER = 'seo-tests-only';
const require = createRequire(new URL('../yc-functions/package.json', import.meta.url));
const db = new (require('pg').Client)({
  database: env.PG_DATABASE, host: env.PG_HOST, port: Number(env.PG_PORT), user: env.PG_USER, password: env.PG_PASSWORD,
});
const server = await createLocalServer({staticFiles:false});
await db.connect();
try {
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  for (const migration of ['yc_migration.sql', 'yc-functions/migrations/003_quizflow_auth.sql']) {
    await db.query(await readFile(new URL('../' + migration, import.meta.url), 'utf8'));
  }
  await rehearseMigrations(db);
  const owner = randomUUID();
  const id = randomUUID();
  await db.query("INSERT INTO public.users(id,email) VALUES ($1,'seo@example.invalid')",[owner]);
  await db.query(`INSERT INTO public.quizzes(id,user_id,name,quiz_data,visibility)
    VALUES ($1,$2,'Первая версия','{"nodes":[],"edges":[],"description":"Изучаем историю"}','public')`,[id,owner]);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const card = '/quizzes/' + id + '.html';
  const play = '/api/quizzes/' + id + '?view=player';
  async function get(path, status = 200) {
    const res = await fetch(origin + path, {redirect:'manual'});
    assert.equal(res.status, status, path);
    if (status === 404 && path === card) assert.equal(res.headers.get('x-robots-tag'),'noindex');
    return res.text();
  }
  const update = sql => db.query('UPDATE public.quizzes SET ' + sql + ' WHERE id=$1', [id]);
  await get(card,404);
  await get(play,404);
  await update("moderation_status='approved', moderated_at=now()");
  const initial = await get('/quizzes/sitemap-1.xml');
  assert.match(initial, /<lastmod>/);
  assert(initial.includes(id));
  const published = await get(card);
  assert(published.includes('Первая версия'));
  assert.equal((await fetch(origin + card, {method:'HEAD'})).status,200);
  await update("name='Черновик', updated_at=now()");
  assert.equal(await get('/quizzes/sitemap-1.xml'),initial);
  assert.equal(await get(card),published);
  assert.equal(JSON.parse(await get(play)).name, 'Первая версия');
  assert.deepEqual(await checkPublicSeo(origin), { quizzes: 1, pages: 1, details: 1 });
  await update("visibility='private'");
  await get(card,404);
  await get(play,404);
  assert(!(await get('/quizzes/index.html')).includes(id));
  assert(!(await get('/quizzes/sitemap.xml')).includes('sitemap-1.xml'));
  await update("visibility='unlisted'");
  await get(card,404);
  assert.equal(JSON.parse(await get(play)).name, 'Черновик');
  await update("moderation_status='blocked'");
  await get(play,404);
  await update("visibility='public', moderation_status='approved', moderated_at=now()");
  assert((await get(card)).includes('Черновик'));
  assert.notEqual(await get('/quizzes/sitemap-1.xml'), initial);
  await update('deleted_at=now()');
  await get(card,404);
  await get(play,404);
  console.log('Publication lifecycle, HEAD, gallery, guest player and sitemap lastmod passed.');
  assert.deepEqual(await checkPublicSeo(origin), { quizzes: 0, pages: 1, details: 0 });

  // Cross all three pagination boundaries with identical publication times.
  await db.query(`INSERT INTO public.quizzes(user_id, name, quiz_data, visibility)
    SELECT $1, 'Страница ' || n, '{"nodes":[],"edges":[]}', 'public' FROM generate_series(1,1001) AS n`, [owner]);
  await db.query("UPDATE public.quizzes SET moderation_status='approved', moderated_at=now() WHERE deleted_at IS NULL");
  const full = process.env.SEO_FULL === '1';
  const snapshot = await checkPublicSeo(origin, undefined, { full });
  assert.deepEqual(snapshot, { quizzes: 1001, pages: 42, details: full ? 1001 : 27 });
  await get('/quizzes/page-43.html', 404);
  await get('/quizzes/sitemap-3.xml', 404);
  // Simulate a gallery that diverges only after the first 1000 results.
  let batches = 0;
  const request = async (url, options) => {
    const res = await fetch(url, options);
    if (new URL(url).pathname !== '/api/quizzes' || ++batches !== 6) return res;
    const body = await res.json();
    body.items[0].id = id;
    return Response.json(body);
  };
  await assert.rejects(checkPublicSeo(origin, undefined, { request }), /Duplicate or non-public card/);
  assert.equal(batches, 6);
  console.log('Pagination verified across six gallery batches, 42 catalogs and two card sitemaps. Divergent final batch rejected.');
} finally {
  server.close();
  await db.end();
}
