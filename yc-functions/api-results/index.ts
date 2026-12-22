import { AccountBlockedError } from '../_shared/auth';
import { verifyAuth, ensureUser, type AuthUser } from '../_shared/auth';
import { playableSql } from '../_shared/publication';
import { query } from '../_shared/db';
import { corsHeaders, handleCors } from '../_shared/cors';
import { readAnalytics } from './analytics';
import { randomUUID } from 'node:crypto';
import { enforceRateLimit } from '../_shared/rateLimit';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;

export async function handler(event: any) {
  const { httpMethod, headers } = event;

  if (httpMethod === 'OPTIONS') return handleCors(event);

  if (httpMethod !== 'GET' && httpMethod !== 'POST') {
    return response(405, { error: 'Method not allowed' }, headers);
  }

  try {
    if (httpMethod === 'GET') return await getAnalytics(event, event.queryStringParameters || {});
    return await saveResult(event);
  } catch (error) {
    if (error instanceof AccountBlockedError) return { statusCode: 403, headers: corsHeaders(), body: JSON.stringify({ error: error.code }) };
    if (error && typeof error === 'object' && 'statusCode' in error && (error as { statusCode?: unknown }).statusCode === 429) return response(429, { error: 'Rate limit exceeded. Try again in a minute.' }, headers);
    console.error('Results error:', error);
    return response(500, { error: 'Internal server error' }, headers);
  }
}

async function getAnalytics(event: any, params: any) {
  const headers = event.headers || {};
  const user = await verifyAuth(event);
  if (!user) return response(401, { error: 'Unauthorized' }, headers);

  const quizId = params.quiz_id;
  if (!quizId || !UUID_RE.test(String(quizId))) {
    return response(400, { error: 'valid quiz_id is required' }, headers);
  }

  const ownerRows = await query(
    `SELECT id FROM public.quizzes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [quizId, user.id],
  );
  if (!ownerRows.length) return response(401, { error: 'Unauthorized' }, headers);

  const report = await readAnalytics(quizId, params);
  return report ? response(200, report, headers) : response(400, {error: 'invalid_period_or_page'}, headers);
}

async function saveResult(event: any) {
  const headers = event.headers || {};
  const ip = getIp(event);
  await enforceRateLimit('public_result', ip, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS / 1000);

  const body = parseBody(event.body);
  if (!body || typeof body !== 'object') {
    return response(400, { error: 'Invalid JSON' }, headers);
  }

  const quizId = typeof body.quiz_id === 'string' ? body.quiz_id : '';
  if (!UUID_RE.test(quizId)) {
    return response(400, { error: 'valid quiz_id is required' }, headers);
  }

  const user = await optionalUser(event);
  if (user) await ensureUser(user.id, user.email);

  const quizRows = await query(
    `SELECT id, user_id, visibility, (${playableSql}) AS playable
     FROM public.quizzes
     WHERE id = $1 AND deleted_at IS NULL`,
    [quizId],
  );
  const quiz = quizRows[0];
  if (!quiz) return response(404, { error: 'Quiz not found' }, headers);

  if (!canSavePublicResult(quiz, user)) {
    return response(404, { error: 'Quiz not found' }, headers);
  }

  const sessionId = normalizeSessionId(body.session_id);
  const scoreValue = body.score === undefined ? 0 : body.score;
  if ((typeof scoreValue !== 'number' && !(typeof scoreValue === 'string' && scoreValue.trim() !== '')) ||
      !Number.isFinite(Number(scoreValue)) || !Number.isInteger(Number(scoreValue)) || Number(scoreValue) < 0 || Number(scoreValue) > 10_000_000) {
    return response(400, { error: 'score must be an integer between 0 and 10000000' }, headers);
  }
  const score = Number(scoreValue);
  const timeSpentSeconds = clampInt(
    body.time_spent_seconds ?? body.time_spent,
    0,
    604_800,
    0,
  );
  const participantName = clampString(body.participant_name, 200, 'Guest');
  const participantEmail = clampString(body.participant_email, 320, null);
  const finalNodeTitle = clampString(body.final_node_title, 300, 'Завершено');
  const resultsData: Record<string, unknown> = { ...normalizeJsonObject(body.results_data), score_trust: 'unverified' };
  const pathData = clampPathData(body.path_data);
  const receipt = typeof body.submission_id === 'string' && UUID_RE.test(body.submission_id)
    ? body.submission_id : null;
  delete resultsData._submission_id;
  delete resultsData._exit_revision;
  if (receipt) resultsData._submission_id = receipt;
  if (receipt && resultsData.abandoned === true && Number.isSafeInteger(body.exit_revision) && body.exit_revision > 0) {
    resultsData._exit_revision = body.exit_revision;
  }
  const values = [
    quizId, sessionId, user?.id ?? null, score, participantName, participantEmail,
    finalNodeTitle, JSON.stringify(resultsData), JSON.stringify(pathData), timeSpentSeconds,
  ];

  let [result] = await query(
    `INSERT INTO public.quiz_results
       (quiz_id, session_id, user_id, score, participant_name, participant_email,
        final_node_title, results_data, path_data, time_spent_seconds)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10)
     ON CONFLICT (session_id) DO NOTHING
     RETURNING id, score`,
    values,
  );

  // Only the same unfinished attempt may advance to a later exit or finish.
  // Check the revision under the row lock so out-of-order beacons cannot
  // roll back progress. Old clients without revisions can still finish.
  if (!result && receipt && (resultsData.abandoned !== true || resultsData._exit_revision)) {
    [result] = await query(
      `UPDATE public.quiz_results
          SET score=$4, participant_name=$5, participant_email=$6, final_node_title=$7,
              results_data=$8::jsonb, path_data=$9::jsonb, time_spent_seconds=$10, created_at=now()
        WHERE quiz_id=$1 AND session_id=$2 AND user_id IS NOT DISTINCT FROM $3::uuid
          AND results_data->'abandoned'='true'::jsonb
          AND results_data->>'_submission_id' = ($8::jsonb->>'_submission_id')
          AND (($8::jsonb->'abandoned') IS DISTINCT FROM 'true'::jsonb OR
               ($8::jsonb->'_exit_revision') > COALESCE(results_data->'_exit_revision', '0'::jsonb))
        RETURNING id, score`, values,
    );
  }
  if (!result) {
    // A second statement can see a concurrent insert that won the unique-key race.
    // A session ID alone must never confirm another participant's submission.
    if (receipt) {
      const [saved] = await query(
        `SELECT id, score FROM public.quiz_results
          WHERE quiz_id=$1 AND session_id=$2 AND user_id IS NOT DISTINCT FROM $3::uuid
            AND score=$4 AND participant_name=$5 AND participant_email IS NOT DISTINCT FROM $6::text
            AND final_node_title=$7 AND results_data=$8::jsonb AND path_data=$9::jsonb
            AND time_spent_seconds=$10`, values,
      );
      if (saved) return response(200, {
        id: saved.id, score: saved.score, session_id: sessionId, score_trust: 'unverified', replayed: true,
      }, headers);
    }
    return response(409, { error: 'Result already submitted' }, headers);
  }

  // An opaque session token or row ID is not sufficient authorization on its own.
  if (user && resultsData.abandoned !== true) await query(
    `UPDATE public.quiz_sessions
     SET status = 'completed', completed_at = COALESCE(completed_at, now()), path_data = $1::jsonb
     WHERE quiz_id = $3 AND user_id = $4 AND (session_token = $2 OR id::text = $2)`,
    [JSON.stringify(pathData), sessionId, quizId, user.id],
  ).catch((error) => {
    console.warn('[api-results] session update skipped:', error?.message || error);
  });

  return response(201, { id: result.id, score: result.score, session_id: sessionId, score_trust: 'unverified' }, headers);
}

function canSavePublicResult(quiz: any, user: AuthUser | null): boolean {
  if (quiz.playable === true) return true;
  return quiz.visibility === 'private' && Boolean(user && user.id === quiz.user_id);
}

async function optionalUser(event: any): Promise<AuthUser | null> {
  try {
    return await verifyAuth(event);
  } catch (error) {
    if (error instanceof AccountBlockedError) throw error;
    return null;
  }
}

function parseBody(body: unknown): any {
  if (body && typeof body === 'object') return body;
  if (typeof body !== 'string' || !body.trim()) return null;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

function normalizeSessionId(value: unknown): string {
  if (typeof value === 'string') {
    const trimmed = value.trim().slice(0, 160);
    if (trimmed) return trimmed;
  }
  return `anon_${Date.now()}_${randomUUID()}`;
}

function normalizeJsonObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function clampPathData(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  return value.length > 1000 ? value.slice(-1000) : value;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(Math.max(Math.round(num), min), max);
}

function clampString(
  value: unknown,
  maxLength: number,
  fallback: string | null,
): string | null {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : fallback;
}

function getHeader(headers: any, name: string): string | undefined {
  if (!headers) return undefined;
  const lower = name.toLowerCase();
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === lower);
  const value = found?.[1];
  return typeof value === 'string' ? value : undefined;
}

function getIp(event: any): string {
  // Request context is supplied by API Gateway; caller-provided forwarding
  // headers are not an authenticated client address.
  return event.requestContext?.identity?.sourceIp || event.requestContext?.http?.sourceIp || 'unknown';
}


function response(statusCode: number, body: unknown, headers?: any) {
  return {
    statusCode,
    headers: { ...corsHeaders(getHeader(headers, 'origin')), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  };
}
