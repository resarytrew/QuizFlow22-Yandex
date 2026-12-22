import { AccountBlockedError, verifyAuth, ensureUser } from '../_shared/auth';
import { playableSql, publishedPlayerSql, unlistedPlayerSql } from '../_shared/publication';
import { quizPage } from './list';
import { planLimits } from '../_shared/plans';
import { query, queryOne, withTransaction } from '../_shared/db';
import { corsHeaders, handleCors } from '../_shared/cors';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function limitsFor(userId: string) {
  const entitlement = await queryOne<{plan: string}>(
    "SELECT public.get_effective_entitlement($1)->>'plan' AS plan", [userId]);
  return planLimits(entitlement?.plan);
}

function parseMutation(body: string) {
  try {
    const value = typeof body === 'string' ? JSON.parse(body) : body;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    const {name, visibility, quiz_data: doc, is_favorite: favorite} = value;
    if (name !== undefined && typeof name !== 'string') return null;
    if (visibility !== undefined && !['public','private','unlisted'].includes(visibility)) return null;
    if (favorite !== undefined && typeof favorite !== 'boolean') return null;
    if (doc !== undefined && (!doc || typeof doc !== 'object' || Array.isArray(doc) ||
        (doc.nodes !== undefined && !Array.isArray(doc.nodes)) ||
        (doc.edges !== undefined && !Array.isArray(doc.edges)))) return null;
    return value;
  } catch { return null; }
}

export async function handler(event: any) {
  const { httpMethod, body, pathParameters, queryStringParameters } = event;

  if (httpMethod === 'OPTIONS') return handleCors(event);

  if ((pathParameters?.id || httpMethod === 'PUT' || httpMethod === 'DELETE') &&
      !uuid.test(pathParameters?.id ?? '')) return notFound();

  try {
    switch (httpMethod) {
      case 'GET':
        return pathParameters?.id
          ? await getQuiz(event, pathParameters.id)
          : await listQuizzes(event, queryStringParameters);
      case 'POST':
        return await createQuiz(event, body);
      case 'PUT':
        return await updateQuiz(event, pathParameters?.id, body);
      case 'DELETE':
        return await deleteQuiz(event, pathParameters?.id);
      default:
        return { statusCode: 405, headers: corsHeaders(), body: 'Method not allowed' };
    }
  } catch (error) {
    if (error instanceof AccountBlockedError) return { statusCode: 403, headers: corsHeaders(), body: JSON.stringify({ error: error.code }) };
    console.error('API error:', error);
    return {
      statusCode: 500,
      headers: corsHeaders(),
      body: JSON.stringify({ error: 'Internal server error' }),
    };
  }
}

async function listQuizzes(event: any, params: any) {
  let owner: string | null = null;
  if (String(params?.public) !== 'true') {
    const user = await verifyAuth(event);
    if (!user) return unauthorized();
    await ensureUser(user.id, user.email);
    owner = user.id;
  }
  const page = await quizPage(owner, params || {});
  if (!page) return ok({ error: 'invalid_page' }, 400);
  // Keep the array contract for older deployed clients.
  return ok(params?.paged === 'true' ? page : page.items);
}

async function getQuiz(event: any, quizId: string) {
  const player = event.queryStringParameters?.view === 'player';
  const user = player ? null : await verifyAuth(event, { allowBlocked: true });
  if (user) {
    const owned = await queryOne(
      'SELECT * FROM public.quizzes WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL',
      [quizId, user.id],
    );
    if (owned) return ok({ ...owned, has_published_version: !!owned.published_quiz_data });
  }

  // Select visibility and content in the same statement. Even an authenticated
  // owner opening a public URL should see precisely what a participant sees.
  const quiz = await queryOne(
    `SELECT id, visibility, created_at,
        CASE WHEN visibility='public' THEN published_name ELSE name END AS name,
        CASE WHEN visibility='public' THEN ${publishedPlayerSql} ELSE ${unlistedPlayerSql} END AS quiz_data,
        CASE WHEN visibility='public' THEN published_at ELSE updated_at END AS updated_at
     FROM public.quizzes WHERE id=$1 AND deleted_at IS NULL AND ${playableSql}`,
    [quizId],
  );
  if (quiz?.visibility === 'unlisted') return ok(quiz);
  if (quiz?.visibility === 'public') return ok({ ...quiz, published_at: quiz.updated_at,
    moderation_status: 'approved', is_published: true });
  return notFound();
}

async function createQuiz(event: any, body: string) {
  const user = await verifyAuth(event);
  if (!user) return unauthorized();

  await ensureUser(user.id, user.email);

  const data = parseMutation(body);
  if (!data) return ok({error:'invalid_quiz'}, 400);
  const { name, quiz_data, visibility } = data;

  return withTransaction(async () => {
    // Serialize all create, import and duplicate requests for the same account.
    await query('SELECT id FROM public.users WHERE id=$1 FOR UPDATE', [user.id]);
    const limits = await limitsFor(user.id);
    if (visibility === 'unlisted' && !limits.unlisted) return ok({error:'visibility_requires_pro'}, 403);
    const limit = limits.quizzes;
    if (limit !== null) {
      const count = await queryOne<{ total: number }>(
        'SELECT count(*)::integer AS total FROM public.quizzes WHERE user_id=$1 AND deleted_at IS NULL', [user.id]);
      if (count && count.total >= limit) return ok({error:'quiz_limit_reached',limit}, 403);
    }
    const [quiz] = await query(
      `INSERT INTO public.quizzes (user_id, name, quiz_data, visibility, moderation_status)
       VALUES ($1, $2, $3, $4, 'unreviewed') RETURNING *`,
      [user.id, name || 'Без названия', quiz_data || {}, visibility || 'private'],
    );
    return ok(quiz, 201);
  });
}

async function updateQuiz(event: any, quizId: string, body: string) {
  const user = await verifyAuth(event);
  if (!user) return unauthorized();

  const updates = parseMutation(body);
  if (!updates) return ok({error:'invalid_quiz'}, 400);
  // Keep pre-existing unlisted links usable after a downgrade. The WHERE
  // clause checks the current visibility atomically with the write.
  const allowUnlisted = updates.visibility !== 'unlisted' || (await limitsFor(user.id)).unlisted;
  if (updates.expected_revision !== undefined && (!Number.isInteger(updates.expected_revision) || updates.expected_revision < 1)) {
    return ok({ error: 'invalid_revision' }, 400);
  }

  const [quiz] = await query(
    `UPDATE public.quizzes
     SET name = COALESCE($3, name),
         quiz_data = CASE WHEN $4::jsonb IS NULL THEN quiz_data ELSE quiz_data || $4::jsonb END,
         visibility = COALESCE($5, visibility),
         is_favorite = COALESCE($6, is_favorite),
         updated_at = now()
     WHERE id = $1 AND user_id = $2 AND deleted_at IS NULL
       AND ($7::integer IS NULL OR revision = $7)
       AND ($8::boolean OR visibility = 'unlisted')
     RETURNING *`,
    [
      quizId, user.id,
      updates.name, updates.quiz_data,
      updates.visibility, updates.is_favorite, updates.expected_revision, allowUnlisted,
    ],
  );

  if (!quiz) {
    const existing = await queryOne('SELECT visibility FROM public.quizzes WHERE id=$1 AND user_id=$2 AND deleted_at IS NULL', [quizId,user.id]);
    if (existing && !allowUnlisted && existing.visibility !== 'unlisted') return ok({error:'visibility_requires_pro'},403);
    return existing ? ok({error:'revision_conflict'},409) : notFound();
  }
  return ok({ ...quiz, has_published_version: !!quiz.published_quiz_data });
}

async function deleteQuiz(event: any, quizId: string) {
  const user = await verifyAuth(event);
  if (!user) return unauthorized();

  await query(
    `UPDATE public.quizzes SET deleted_at = now() WHERE id = $1 AND user_id = $2`,
    [quizId, user.id],
  );

  return ok({ deleted: true });
}

function ok(data: any, status = 200) {
  return {
    statusCode: status,
    headers: { ...corsHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  };
}

function unauthorized() {
  return {
    statusCode: 401,
    headers: corsHeaders(),
    body: JSON.stringify({ error: 'Unauthorized' }),
  };
}

function notFound() {
  return {
    statusCode: 404,
    headers: corsHeaders(),
    body: JSON.stringify({ error: 'Not found' }),
  };
}
