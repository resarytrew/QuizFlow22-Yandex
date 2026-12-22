# Administrative stabilization

The original stabilization work started on `a7d3177`. Current handlers run in the Yandex API router. Supabase files are archival.

## Audit register

| Finding | Before this change | Resolution |
|---|---|---|
| TypeScript project boundaries | Already corrected in working branch | Preserved |
| Account blocking | Already central, but also blocked support/cancellation | Identity separated from action policy |
| Permissions | No route enforcement; production role permission table empty | Shared route matrix and seeded roles |
| Audit | Missing runtime columns in actual production schema | Additive migration; writes use transaction client |
| PRO | Invalid upsert; non-atomic; two endpoints | Shared idempotent grant ledger; effective entitlement |
| Moderation | Successful response contained null quiz | Stored entity response and runtime validation |
| Support/reports | UI invented state; history/notes/dates missing | Server transitions and canonical entities |
| Finance | Filters/totals/refunds inconsistent | SQL filters before pagination and full recorded refunds |
| Mobile navigation | Sidebar hidden below lg | Accessible collapsible navigation |
| Deployment | Manual functions bypassed checks | Shared verification workflow and SHA-named artifacts |

## Historical production metadata inspection

Read-only inspection on 2026-09-13 confirmed function version d4e1a4kctqtf3oj2ds59, nodejs22.
At that time, the audit table had payload/ip_address/request_id but lacked permission/actor_fingerprint/user_agent.
The subscription uniqueness constraint was partial (active, past_due). The role permission table was empty.
The new grant ledger and refresh_effective_entitlement function were absent. No production user records were fetched.

## Database migration and compatibility

Apply 004_admin_stabilization.sql after 003_quizflow_auth.sql, first to staging.
The SQL preserves manual entitlement expiry and subscription history, adds stable numeric quiz display codes,
and seeds the archived role defaults plus billing.grant. Per-user overrides are preserved.
The shared schema catalogue is imported from yc-functions/_shared/admin-contracts by both runtimes.
Old response envelopes retain staff/ok/generated_at. The new client updates staff only through session.
Legacy grant callers lacking idempotency_key are deduplicated by actor and canonical payload for the transition release;
new callers must use a fresh key for each intended grant, and reuse it when retrying.

## Local verification

Use a disposable PostgreSQL 16 database named `quizflow_admin_test` on a loopback host. Set `PG_HOST`, `PG_PORT`, `PG_USER` and `PG_PASSWORD` for this cluster. Both suites recreate the public schema. Run them sequentially. The browser suite serves the built frontend and router on port 4178 and directs API calls to the local server even when the bundle contains an absolute API URL.

```sh
npm ci
npm run install:functions
npm run lint
npm run test:coverage
npm run lint:functions
npm --prefix yc-functions run test:coverage
npm --prefix yc-functions run build
VITE_API_URL=/api npm run build
PG_DATABASE=quizflow_admin_test npm --prefix yc-functions run test:integration
PG_DATABASE=quizflow_admin_test npm run test:admin:e2e
```

Install Chromium for Playwright before browser testing. For the remaining isolated databases, tests and release checks, see the [root instructions](../README.md#проверки).

## Release and rollback

Inspect metadata with `node scripts/inspect-admin-schema.mjs` and local `PG_*` settings.
For an authorized cloud inspection, `--from-yandex` uses `YC_CLI` and the API version tagged `$latest`.
The inspection and migration tools read the actual PostgreSQL values into memory, including `PG_CA_CERT`.
Each binding keeps its Lockbox key alias and uses its pinned version when present, otherwise the current secret version.
The operator needs access to that payload and a network route to the database. Keep command tracing disabled.

After schema 003, rehearse 004, 005, 006 and 007 on staging in that order. The bundled
`yc-functions/dist/admin-migration/index.cjs` defaults to 004. The other selectors are
`--workspace`, `--gallery` and `--editor`. Without `--apply` the runner only inspects metadata.
Each migration takes a transaction lock and checks its recorded checksum. Never edit SQL that has already been applied.
The automated release passes the same pinned PostgreSQL settings to these migrations and the new router.
Exercise all four roles before production migration. See the [release guide](../deploy/README.md) for the manual wrappers.
Deploy backend then frontend from the same verified SHA. Use additive schema rollback: keep new tables and audit rows.
Roll back only to an application version compatible with the grant ledger; the pre-fix backend is not a safe billing rollback.
Do not remove historical assets needed by cached frontend releases.
Watch structured admin_error/admin_audit_unavailable events, request IDs, 5xx, forbidden actions and idempotency conflicts.
Financial metrics include recorded full refunds only; partial refunds require a separate provider reconciliation project.

## Historical verification results for the original stabilization work

Local PostgreSQL 16: 14 integration scenarios passed (including all denied route aliases,
transaction rollback, concurrent/idempotent grants, service grant, promo redemption, and permitted blocked-user paths).
Backend: 18 unit tests. Frontend: 672 tests. Browser: 8 desktop/mobile scenarios with real HTTP handlers and PostgreSQL.
TypeScript, ESLint (existing warnings only), frontend build/SEO checks and all backend bundles passed.
The migration runner was rehearsed locally: first application and checksum-verified repeat both succeeded.
A pre-existing flaky TOTP tampering test changed a base64 padding bit; it now flips a ciphertext byte deterministically.
