import { query } from '../_shared/db';
import { pageRows, readPage } from '../_shared/pagination';

// A session's internal UUID and its opaque token are aliases for one play.
// Only the UUID leaves this query. Prefer the latest reported outcome over
// the session row and fetch large paths only for the requested page.
const reportSql = `
WITH aliases AS (
  SELECT id, id::text AS key FROM public.quiz_sessions WHERE quiz_id=$1
  UNION ALL
  SELECT id, session_token FROM public.quiz_sessions WHERE quiz_id=$1
), events AS (
  SELECT coalesce(a.id, r.id) AS id, r.id AS result_id, r.created_at,
         CASE WHEN r.results_data->'abandoned'='true'::jsonb THEN 'abandoned' ELSE 'completed' END AS status,
         coalesce(r.score,0) AS score, r.time_spent_seconds
    FROM public.quiz_results r LEFT JOIN aliases a ON a.key=r.session_id
   WHERE r.quiz_id=$1 AND r.created_at < $3
  UNION ALL
  SELECT id, null::uuid, created_at,
         CASE WHEN status='active' THEN 'in_progress' ELSE status END, 0, NULL::integer
    FROM public.quiz_sessions WHERE quiz_id=$1 AND created_at < $3
), latest AS (
  SELECT DISTINCT ON (id) * FROM events
  ORDER BY id, (result_id IS NOT NULL) DESC, created_at DESC, result_id DESC
), period AS (
  SELECT * FROM latest WHERE ($2::timestamptz IS NULL OR created_at >= $2)
), totals AS (
  SELECT jsonb_build_object(
    'totalSessions',count(*),
    'completed',count(*) FILTER (WHERE status='completed'),
    'abandoned',count(*) FILTER (WHERE status='abandoned'),
    'inProgress',count(*) FILTER (WHERE status='in_progress'),
    'avgScore',coalesce(round(avg(score) FILTER (WHERE status='completed'),1),0),
    'topScore',coalesce(max(score) FILTER (WHERE status='completed'),0),
    'avgTime',coalesce(floor(avg(time_spent_seconds) FILTER (WHERE status='completed' AND time_spent_seconds>0)),0)
  ) AS summary FROM period
), page AS (
  SELECT * FROM period WHERE $4::timestamptz IS NULL OR (created_at,id)<($4::timestamptz,$5::uuid)
  ORDER BY created_at DESC,id DESC LIMIT $6
)
SELECT p.*, totals.summary,
       to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time,
       $1::uuid AS quiz_id, coalesce(s.user_id,r.user_id) AS user_id,
       coalesce(s.started_at,p.created_at - coalesce(p.time_spent_seconds,0) * interval '1 second') AS started_at,
       CASE WHEN p.status='completed' THEN coalesce(s.completed_at,r.created_at) END AS completed_at,
       r.participant_name,r.participant_email,r.final_node_title,
       CASE WHEN jsonb_typeof(r.results_data)='object' THEN r.results_data - '_submission_id' - '_exit_revision'
            ELSE '{}'::jsonb END AS results_data,
       coalesce(nullif(r.path_data,'[]'::jsonb),s.path_data,'[]'::jsonb) AS path_data
FROM page p CROSS JOIN totals
LEFT JOIN public.quiz_sessions s ON s.id=p.id AND s.quiz_id=$1
LEFT JOIN public.quiz_results r ON r.id=p.result_id AND r.quiz_id=$1
ORDER BY p.created_at DESC,p.id DESC`;

export async function readAnalytics(quizId: string, params: Record<string, string>) {
  const page = readPage(params, 200);
  const until = params.until ? new Date(params.until) : new Date();
  const from = params.from ? new Date(params.from) : null;
  if (!page || !Number.isFinite(until.getTime()) || (from && (!Number.isFinite(from.getTime()) || from >= until))) return null;
  const { limit, cursor } = page;
  const rows = await query(reportSql, [quizId, from, until, cursor?.time, cursor?.id, limit + 1]);
  const {items, next_cursor} = pageRows(rows, limit);
  const sessions = [], results = [];
  for (const {summary: _summary, result_id, results_data, ...row} of items) {
    const details = results_data && typeof results_data === 'object' && !Array.isArray(results_data) ? results_data : {};
    if (result_id) {
      results.push({...row, id: result_id, session_id: row.id, score_trust: 'unverified',
        results_data: {...details, score_trust: 'unverified'}});
    } else {
      sessions.push({...row, variables: {}, achievements: []});
    }
  }
  const summary = rows[0]?.summary ?? {totalSessions: 0, completed: 0, abandoned: 0, inProgress: 0, avgTime: 0, avgScore: 0, topScore: 0};
  return { sessions, results, summary, next_cursor, until: until.toISOString() };
}
