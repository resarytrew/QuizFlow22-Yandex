import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { handler as cleanup } from '../cron-cleanup';
import { getPool, query, withTransaction } from '../_shared/db';

vi.mock('../_shared/auth', () => ({ AccountBlockedError: class extends Error {}, verifyAuth: async (event: {httpMethod:string}) => event.httpMethod === "GET" ? {id:ownerId} : null, ensureUser: async () => {} }));
import { handler } from '../api-results';

if (!['127.0.0.1','localhost','::1'].includes(process.env.PG_HOST ?? ''))
  throw new Error('Integration tests require an isolated local PostgreSQL host');
if (process.env.PG_DATABASE !== 'quizflow_results_test') throw new Error('Results tests require isolated PG_DATABASE=quizflow_results_test');
const quizId = randomUUID(), otherId = randomUUID(), ownerId = randomUUID();
process.env.OTP_PEPPER = 'test-results-integration-only';
process.env.PG_DISABLE_SSL = 'true';
beforeAll(async () => {
  await query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  for (const file of [
    '../yc_migration.sql',
    'migrations/003_quizflow_auth.sql',
    'migrations/004_admin_stabilization.sql',
    'migrations/005_admin_workspace.sql',
    'migrations/006_gallery_moderation.sql',
    'migrations/007_editor_versions.sql',
  ]) await query(readFileSync(file, 'utf8'));
  await query("INSERT INTO public.users(id,email) VALUES ($1,'owner@test.invalid')", [ownerId]);
  await query("INSERT INTO public.quizzes(id,user_id,name,visibility) VALUES ($1,$3,'A','unlisted'),($2,$3,'B','unlisted')", [quizId, otherId, ownerId]);
}, 30000);
afterAll(async () => { await getPool().end(); });

const submit = (quiz: string, session: string, score: number) => handler({
  httpMethod: 'POST', headers: {}, requestContext: { http: { sourceIp: '127.0.0.1' } },
  body: JSON.stringify({ quiz_id: quiz, session_id: session, score }),
});

describe('result PostgreSQL conflict protection', () => {
  it('never overwrites an existing result even for concurrent submissions of another quiz', async () => {
    const responses = await Promise.all([submit(quizId, 'same-session', 3), submit(otherId, 'same-session', 999)]);
    expect(responses.map(result => result.statusCode).sort()).toEqual([201, 409]);
    const rows = await query('SELECT quiz_id, score, results_data FROM public.quiz_results WHERE session_id=$1', ['same-session']);
    expect(rows).toHaveLength(1);
    const saved = rows[0];
    expect((saved.quiz_id === quizId && saved.score === 3) || (saved.quiz_id === otherId && saved.score === 999)).toBe(true);
    expect(saved.results_data.score_trust).toBe('unverified');
    expect((await submit(saved.quiz_id, 'same-session', 5000)).statusCode).toBe(409);
    expect((await query('SELECT score FROM public.quiz_results WHERE session_id=$1', ['same-session']))[0].score).toBe(saved.score);
  });
});

it('confirms only an identical retry after a lost response and never exports the receipt', async () => {
  const payload = {quiz_id:quizId,session_id:randomUUID(),submission_id:randomUUID(),
    score:12,final_node_title:'Финал',path_data:[{node:'s'}]};
  const send = (changes:Record<string, unknown> = {}) => handler({
    httpMethod:'POST', headers:{}, requestContext:{http:{sourceIp:'127.0.0.1'}},
    body:JSON.stringify({...payload,...changes}),
  });
  const responses = await Promise.all([send(),send()]);
  expect(responses.map(r=>r.statusCode).sort()).toEqual([200,201]);
  const records = responses.map(r=>JSON.parse(r.body));
  expect(records[0].id).toBe(records[1].id);
  expect(records.some(r=>r.replayed === true)).toBe(true);
  for (const changes of [{score:13},{submission_id:randomUUID()},{submission_id:null},
    {quiz_id:otherId},{path_data:[]},{participant_name:'Different'}]) {
    expect((await send(changes)).statusCode).toBe(409);
  }
  const report = await handler({httpMethod:'GET', headers:{},queryStringParameters:{quiz_id:quizId}});
  expect(report.statusCode).toBe(200);
  expect(JSON.parse(report.body).results.filter((r:{id:string})=>r.id===records[0].id)).toHaveLength(1);
  expect(report.body).not.toContain(payload.submission_id);
});

describe('scheduled retention', () => {
  it('preserves summaries and counts expired artifacts without a cross product', async () => {
    await withTransaction(async () => {
      await query(`INSERT INTO public.quiz_results(quiz_id,session_id,score,path_data,created_at)
          SELECT $1, 'old-' || age, 7, CASE WHEN age = 92 THEN NULL ELSE '[]'::jsonb END,
                 now() - age * interval '1 day'
          FROM generate_series(89, 92) AS age`, [quizId]);
      await query(`INSERT INTO public.quiz_sessions(quiz_id,session_token,status,path_data,created_at)
          VALUES($1,'old-91','completed','[1]',now()-interval '91 days')`, [quizId]);
      await query(`INSERT INTO public.auth_codes(email,purpose,code_hash,expires_at)
          SELECT 'x@test.invalid','verify_email','test',now()-interval '2 days'
          FROM generate_series(1,2)`);
      await query(`INSERT INTO public.auth_oauth_states(state_hash,verifier_encrypted,expires_at)
          SELECT 'state'||i,'test',now()-interval '2 days' FROM generate_series(1,3) i`);
      const first = JSON.parse((await cleanup()).body).results;
      expect(first).toContain('auth_artifacts_cleaned: 5');
      expect(first).toContain('result_paths_cleared: 1');
      expect(first).toContain('session_paths_cleared: 1');
      expect((await query("SELECT path_data FROM public.quiz_sessions WHERE session_token='old-91'"))[0].path_data).toBeNull();
      const second = JSON.parse((await cleanup()).body).results;
      expect(second).toContain('auth_artifacts_cleaned: 0');
      expect(second).toContain('result_paths_cleared: 0');
      expect(second).toContain('session_paths_cleared: 0');
      const rows = await query("SELECT score, path_data FROM public.quiz_results WHERE session_id LIKE 'old-%' ORDER BY session_id");
      expect(rows.map(r => r.path_data)).toEqual([[], [], null, null]);
      expect(rows.reduce((sum,r) => sum + r.score, 0)).toBe(28);
    });
  });
});

it('reports all 501 results, deduplicates token and UUID aliases and uses the same period for totals', async () => {
  const id = randomUUID();
  await query("INSERT INTO public.quizzes(id,user_id,name) VALUES ($1,$2,'Analytics')",[id,ownerId]);
  const [s1,s2] = await query(`INSERT INTO public.quiz_sessions(quiz_id,session_token)
    VALUES($1,'token-1'),($1,'token-2') RETURNING id`,[id]);
  await query(`INSERT INTO public.quiz_results(quiz_id,session_id,score,created_at)
      SELECT $1, CASE WHEN i=2 THEN $2 ELSE 'token-'||i END, i, '2025-10-12T01:02:03.987654Z'
      FROM generate_series(1,501) i`,[id,s2.id]);
  const requests = async (cursor = '', from = '2025-10-01') => {
    const response = await handler({httpMethod:'GET',headers:{},queryStringParameters:{quiz_id:id,from,cursor}});
    expect(response.statusCode).toBe(200);
    return JSON.parse(response.body);
  };
  const a = await requests();
  const b = await requests(a.next_cursor);
  const c = await requests(b.next_cursor);
  expect(a.summary).toMatchObject({totalSessions:501, completed:501, avgScore:251, topScore:501});
  expect(c.next_cursor).toBeNull();
  const rows = [...a.results,...b.results,...c.results];
  expect(rows).toHaveLength(501);
  expect(new Set(rows.map(row=>row.session_id)).size).toBe(501);
  expect(rows.find(row=>row.score===1).session_id).toBe(s1.id);
  expect(rows.find(row=>row.score===2).session_id).toBe(s2.id);
  expect(JSON.stringify(rows)).not.toContain('token-');
  expect((await requests('', '2025-11-01')).summary.totalSessions).toBe(0);
});

it('estimates a missing start from duration and never assigns a finish to an abandoned attempt', async () => {
  const id = randomUUID();
  await query("INSERT INTO public.quizzes(id,user_id,name) VALUES ($1,$2,'Times')",[id,ownerId]);
  await query(`INSERT INTO public.quiz_results(quiz_id,session_id,score,created_at,time_spent_seconds,results_data,path_data)
     VALUES ($1,'done-time',9,'2026-01-02T00:00:30Z',90,'{}','[]'),
            ($1,'exit-time',2,'2026-01-02T00:00:10Z',25,'{"abandoned":true}','[{"nodeId":"exit"}]')`, [id]);
  const result = await handler({httpMethod:'GET',headers:{},queryStringParameters:{quiz_id:id}});
  expect(result.statusCode).toBe(200);
  const body = JSON.parse(result.body);
  expect(body.summary).toMatchObject({totalSessions:2, completed:1,abandoned:1,avgTime:90,avgScore:9});
  expect(body.results[0]).toMatchObject({started_at:'2026-01-01T23:59:00.000Z', completed_at:'2026-01-02T00:00:30.000Z'});
  expect(body.results[1]).toMatchObject({started_at:'2026-01-01T23:59:45.000Z', completed_at:null, path_data:[{nodeId:'exit'}]});
});

it('upgrades only the same abandoned attempt, refuses late beacons and competing finishes', async () => {
  const session = randomUUID();
  const receipt = randomUUID();
  const send = (body:Record<string,unknown> = {}) => handler({
    httpMethod:'POST', headers:{}, requestContext:{http:{sourceIp:'127.0.0.1'}},
    body:JSON.stringify({quiz_id:quizId,session_id:session,submission_id:receipt,score:10,...body}),
  });
  const exit = {score:1,results_data:{abandoned:true,lastNodeId:'q'}};
  const first = await send(exit);
  expect(first.statusCode).toBe(201);
  for (const invalid of [{submission_id:null},{submission_id:randomUUID()},{quiz_id:otherId}])
    expect((await send(invalid)).statusCode).toBe(409);
  const concurrent = await Promise.all([send(),send()]);
  expect(concurrent.map(res => res.statusCode).sort()).toEqual([200,201]);
  expect(concurrent.every(res => JSON.parse(res.body).id === JSON.parse(first.body).id)).toBe(true);
  expect((await send(exit)).statusCode).toBe(409);
  expect((await send({score:11})).statusCode).toBe(409);
  const rows = await query('SELECT score, results_data FROM quiz_results WHERE session_id=$1',[session]);
  expect(rows).toHaveLength(1);
  expect(rows[0].score).toBe(10);
  expect(rows[0].results_data.abandoned).toBeUndefined();
});

it('preserves the latest exit across reloads and never rolls a finished attempt back to an exit', async () => {
  const id = randomUUID();
  await query("INSERT INTO public.quizzes(id,user_id,name,visibility) VALUES ($1,$2,'Resumed','unlisted')",[id,ownerId]);
  const base = {quiz_id:id,session_id:randomUUID(),submission_id:randomUUID()};
  const send = (revision:number, last:string, changes:Record<string,unknown> = {}) => handler({
    httpMethod:'POST', headers:{origin:'https://mykviz.ru'}, requestContext:{http:{sourceIp:'127.0.0.2'}},
    body:JSON.stringify({...base,exit_revision:revision,score:revision,results_data:{abandoned:true,lastNodeId:last},
      path_data:[{nodeId:last}],...changes}),
  });
  const report = async () => JSON.parse((await handler({
    httpMethod:'GET', headers:{}, queryStringParameters:{quiz_id:id},
  })).body);
  const first = await send(0,'first');
  expect(first.statusCode).toBe(201);
  expect(first.headers).toMatchObject({'Access-Control-Allow-Origin':'https://mykviz.ru','Access-Control-Allow-Credentials':'true'});
  expect((await send(1,'next')).statusCode).toBe(201);
  expect((await send(1,'next')).statusCode).toBe(200);
  expect((await send(2,'fake',{submission_id:randomUUID()})).statusCode).toBe(409);
  expect((await send(0,'first')).statusCode).toBe(409);
  expect((await send(1,'stale')).statusCode).toBe(409);
  const partial = await report();
  expect(partial.summary).toMatchObject({totalSessions:1,completed:0,abandoned:1,topScore:0});
  expect(partial.results[0]).toMatchObject({id:JSON.parse(first.body).id,score:1,path_data:[{nodeId:'next'}]});
  expect(partial.results[0].results_data).not.toHaveProperty('_exit_revision');
  expect(partial.results[0].results_data).not.toHaveProperty('_submission_id');
  const complete = await send(0,'end',{score:17,results_data:{}});
  expect(complete.statusCode).toBe(201);
  expect((await send(3,'late')).statusCode).toBe(409);
  const done = await report();
  expect(done.summary).toMatchObject({totalSessions:1,completed:1,abandoned:0,topScore:17});
  expect(done.results[0]).toMatchObject({id:JSON.parse(first.body).id,score:17,path_data:[{nodeId:'end'}]});
});
