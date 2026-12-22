import { gallerySql, publishedPlayerSql } from '../_shared/publication';
import { query, queryOne } from '../_shared/db';
import { pageRows, readPage } from '../_shared/pagination';

// The C locale used by some PostgreSQL installations only folds ASCII.
const fold = (sql: string) => `lower(translate(${sql},'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ','абвгдеёжзийклмнопрстуфхцчшщъыьэюя'))`;
const keywords = (doc: string) => `CASE jsonb_typeof(${doc}->'keywords')
  WHEN 'array' THEN ${doc}->'keywords'
  WHEN 'string' THEN to_jsonb(regexp_split_to_array(${doc}->>'keywords', '[,;[:cntrl:]]'))
  ELSE '[]'::jsonb END`;

// Facets describe the whole published catalog, not just the first page.
async function galleryFacets() {
  return queryOne(`WITH docs AS (
    SELECT published_quiz_data->>'templateId' AS template, ${keywords('published_quiz_data')} AS words
      FROM public.quizzes WHERE deleted_at IS NULL AND ${gallerySql}
  )
  SELECT ARRAY(SELECT DISTINCT template FROM docs WHERE template IS NOT NULL ORDER BY template LIMIT 64) AS templates,
    ARRAY(SELECT min(trim(word)) FROM docs CROSS JOIN LATERAL jsonb_array_elements_text(words) AS k(word)
      WHERE length(trim(word)) BETWEEN 1 AND 24 GROUP BY ${fold('trim(word)')}
      ORDER BY count(*) DESC, min(trim(word)) LIMIT 64) AS keywords`);
}

export async function quizPage(owner: string | null, params: Record<string, string>) {
  const page = readPage(params, owner ? 100 : 200);
  const search = String(params.q ?? '').trim();
  const tag = String(params.template ?? '').trim();
  const keyword = String(params.keyword ?? '').trim();
  if (!page || search.length > 200 || tag.length > 64 || keyword.length > 24) return null;
  const { limit, cursor } = page;
  // All identifiers below are server constants. The public query must never read a draft.
  const doc = owner ? 'quiz_data' : 'published_quiz_data';
  const name = owner ? 'name' : 'published_name';
  const time = owner ? 'updated_at' : 'COALESCE(published_at,created_at)';
  const nodes = `CASE WHEN jsonb_typeof(${doc}->'nodes')='array' THEN ${doc}->'nodes' ELSE '[]'::jsonb END`;
  const projection = owner
    ? `user_id, revision, updated_at, moderation_status, (published_quiz_data IS NOT NULL) AS has_published_version,
       jsonb_array_length(${nodes}) AS node_count, quiz_data->>'templateId' AS template_id`
    : `true AS is_published, ${params.summary === 'true'
        ? `true AS is_summary, jsonb_build_object('description',${doc}->'description','cover_image_url',${doc}->'cover_image_url',
           'templateId',${doc}->'templateId','keywords',${doc}->'keywords','passport',${doc}->'passport',
           'globalTimer',${doc}->'globalTimer','nodes','[]'::jsonb,'edges','[]'::jsonb) AS quiz_data`
        : `${publishedPlayerSql} AS quiz_data`}`;
  const permission = owner ? 'user_id = $1::uuid' : `$1::uuid IS NULL AND ${gallerySql}`;
  const facets = !owner && params.facets === 'true' && !cursor;
  const rows = await query(
    `SELECT id, ${name} AS name, visibility, created_at, published_at, is_favorite,
            ${facets ? 'count(*) OVER ()::integer AS total_matches,' : ''}
            ${doc}->>'description' AS description, ${doc}->>'cover_image_url' AS cover_image_url,
            to_char(${time} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,
            (SELECT count(*)::integer FROM jsonb_array_elements(${nodes}) n
              WHERE n->>'type' IN ('questionNode','multipleChoiceNode'${owner ? '' : ",'textInputNode','matchingNode','timelineNode'"})) AS question_count,
            ${projection}
     FROM public.quizzes
     WHERE deleted_at IS NULL AND ${permission}
       AND ($2::text = '' OR strpos(${fold(name)},$2)>0
          OR strpos(${fold(`${doc}->>'description'`)},$2)>0 OR strpos(${fold(`${doc}->>'keywords'`)},$2)>0)
       AND ($7::text = '' OR ${doc}->>'templateId'=$7)
       AND ($8::text = '' OR EXISTS (SELECT FROM jsonb_array_elements_text(${keywords(doc)}) AS k(word)
             WHERE ${fold('trim(word)')}=$8))
       AND ($3::timestamptz IS NULL OR (${time},id) < ($3::timestamptz,$4::uuid))
       AND (NOT $6::boolean OR is_favorite IS TRUE)
     ORDER BY ${time} DESC, id DESC LIMIT $5`,
    [owner, search.toLowerCase(), cursor?.time, cursor?.id, limit + 1, params.featured === 'true', tag, keyword.toLowerCase()],
  );
  if (!facets) return pageRows(rows, limit);
  const total = rows[0]?.total_matches ?? 0;
  for (const row of rows) delete row.total_matches;
  return { ...pageRows(rows, limit), total, facets: await galleryFacets() };
}
