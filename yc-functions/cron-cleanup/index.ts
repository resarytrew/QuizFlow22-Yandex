import { queryOne, execute, withTransaction } from '../_shared/db';

export async function handler() {
  console.log('[cron] starting cleanup...');

  const results: string[] = [];

  // 1. Clean expired rate limits
  const deletedRateLimits = await execute(
    `DELETE FROM public.ai_rate_limits WHERE window_start < now() - interval '48 hours'`
  );
  results.push(`rate_limits: ${deletedRateLimits} deleted`);

  // 2. Cancel expired subscriptions (past due: period ended > 24h ago)
  const expiredSubs = await execute(
    `UPDATE public.subscriptions
     SET status = 'canceled', canceled_at = now(), updated_at = now()
     WHERE status = 'active'
       AND current_period_end < now() - interval '24 hours'
       AND cancel_at_period_end = true`
  );
  results.push(`expired_subs_canceled: ${expiredSubs}`);

  // 3. Downgrade entitlements for canceled/expired subscriptions
  const downgraded = await execute(
    `SELECT public.refresh_effective_entitlement(user_id) FROM public.entitlements`
  );
  results.push(`entitlements_refreshed: ${downgraded}`);

  // 4. Mark past_due subscriptions (period ended but not yet canceled)
  const markedPastDue = await execute(
    `UPDATE public.subscriptions
     SET status = 'past_due', updated_at = now()
     WHERE status = 'active'
       AND current_period_end < now()
       AND cancel_at_period_end = false`
  );
  results.push(`marked_past_due: ${markedPastDue}`);

  // 5. Strip only the detailed path. The score, completion and session key stay intact.
  const [oldResults, oldSessions] = await withTransaction(async () => {
    const results = await execute(
      `UPDATE public.quiz_results SET path_data = NULL
       WHERE created_at < now() - interval '90 days' AND path_data IS NOT NULL`,
    );
    const sessions = await execute(
      `UPDATE public.quiz_sessions SET path_data = NULL
       WHERE COALESCE(completed_at, abandoned_at, created_at) < now() - interval '90 days'
         AND path_data IS NOT NULL`,
    );
    return [results, sessions];
  });
  results.push(`result_paths_cleared: ${oldResults}`, `session_paths_cleared: ${oldSessions}`);

  // 6. Clean old webhook events (> 30 days)
  const oldWebhooks = await execute(
    `DELETE FROM public.webhook_events
     WHERE created_at < now() - interval '30 days'`
  );
  results.push(`old_webhooks_cleaned: ${oldWebhooks}`);

  // 7. Clean abandoned quiz sessions (> 7 days)
  const abandonedSessions = await execute(
    `UPDATE public.quiz_sessions
     SET status = 'abandoned', abandoned_at = now()
     WHERE status = 'active'
       AND started_at < now() - interval '7 days'`
  );
  results.push(`abandoned_sessions: ${abandonedSessions}`);

  // 8. Clean old CSP reports (> 30 days)
  const oldCsp = await execute(
    `DELETE FROM public.csp_reports WHERE created_at < now() - interval '30 days'`
  );
  results.push(`old_csp_reports: ${oldCsp}`);

  const expiredAuthSessions = await execute(
    `DELETE FROM public.auth_sessions
     WHERE expires_at < now() - interval '30 days'
        OR revoked_at < now() - interval '30 days'`
  );
  results.push(`auth_sessions_cleaned: ${expiredAuthSessions}`);

  const expiredAuthArtifacts = await queryOne<{ total: number }>(
    `WITH deleted_codes AS (
       DELETE FROM public.auth_codes WHERE expires_at < now() - interval '1 day' RETURNING 1
     ), deleted_resets AS (
       DELETE FROM public.auth_reset_tokens WHERE expires_at < now() - interval '1 day' RETURNING 1
     ), deleted_states AS (
       DELETE FROM public.auth_oauth_states WHERE expires_at < now() - interval '1 day' RETURNING 1
     ) SELECT ((SELECT count(*) FROM deleted_codes) +
               (SELECT count(*) FROM deleted_resets) +
               (SELECT count(*) FROM deleted_states))::int AS total`
  );
  results.push(`auth_artifacts_cleaned: ${expiredAuthArtifacts!.total}`);

  const oldAuthLimits = await execute(
    `DELETE FROM public.auth_rate_limits WHERE updated_at < now() - interval '1 day'`
  );
  results.push(`auth_rate_limits_cleaned: ${oldAuthLimits}`);

  console.log('[cron] cleanup results:', results.join(', '));

  return {
    statusCode: 200,
    body: JSON.stringify({ ok: true, results }),
  };
}
