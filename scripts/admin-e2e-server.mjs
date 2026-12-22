import { createServer } from "node:http";
import { once } from "node:events";
import { createLocalServer } from "./local-server.mjs";
import { createRequire } from "node:module";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { randomUUID, randomBytes, createHash } from "node:crypto";
const require = createRequire(
  new URL("../yc-functions/package.json", import.meta.url),
);
if (!['127.0.0.1','localhost','::1'].includes(process.env.PG_HOST ?? ''))
  throw new Error('Integration tests require an isolated local PostgreSQL host');
if (process.env.PG_DATABASE !== "quizflow_admin_test")
  throw new Error("E2E requires isolated quizflow_admin_test database");
process.env.PG_DISABLE_SSL = "true";
process.env.AUTH_COOKIE_SECURE = "false";
process.env.SESSION_PEPPER = "admin-e2e-test";
process.env.OTP_PEPPER = "admin-e2e-test";
// A second loopback port makes Chromium enforce CORS without interception.
const client = createServer((_req, res) => res.writeHead(200, {
  "Content-Type": "text/html",
  "Content-Security-Policy": "default-src 'none'; connect-src http://127.0.0.1:4178",
}).end("<!doctype html><title>Local CORS probe</title>"));
client.listen(0, "127.0.0.1");
await once(client, "listening");
const clientOrigin = "http://127.0.0.1:" + client.address().port;
const origin = "http://127.0.0.1:4178";
process.env.FRONTEND_URL = origin;
process.env.ALLOWED_ORIGINS = origin + "," + clientOrigin;
// No server-side fetch in this process may reach an external service.
const payments = new Map();
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  if (url.origin !== 'https://api.yookassa.ru') throw Error('Unexpected upstream in browser test');
  if (options.method === 'POST' && url.pathname === '/v3/payments') {
    const { amount, metadata, confirmation, payment_method_data } = JSON.parse(options.body);
    const target = new URL(confirmation.return_url);
    if (target.origin !== origin || !/^#\/billing\/return\?orderId=[\da-f-]{36}$/i.test(target.hash))
      throw Error('Unexpected checkout destination');
    const canceled = payment_method_data?.type === 'sbp';
    const id = randomUUID();
    payments.set('/v3/payments/' + id, {
      id, status: canceled ? 'canceled' : 'succeeded', paid: !canceled, amount, metadata,
    });
    target.searchParams.set('utm_source', 'simulator');
    return Response.json({id, confirmation: {confirmation_url:target.href}});
  }
  const record = payments.get(url.pathname);
  if (record && (options.method ?? 'GET') === 'GET') return Response.json(record);
  throw Error('Unexpected payment request in browser test');
};
process.env.YOOKASSA_SHOP_ID = 'test-shop';
process.env.YOOKASSA_SECRET_KEY = 'test-only';
// Resolve both release artifacts before resetting the dedicated test schema.
const server = await createLocalServer({adminTest:true});
const { Pool } = require("pg");
const db = new Pool({
  host: process.env.PG_HOST,
  port: Number(process.env.PG_PORT),
  database: process.env.PG_DATABASE,
  user: process.env.PG_USER,
  password: process.env.PG_PASSWORD,
});
await db.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
for (const path of [
  "yc_migration.sql",
  "yc-functions/migrations/003_quizflow_auth.sql",
  "yc-functions/migrations/004_admin_stabilization.sql",
    "yc-functions/migrations/005_admin_workspace.sql",
    "yc-functions/migrations/006_gallery_moderation.sql",
    "yc-functions/migrations/007_editor_versions.sql",
])
  await db.query(readFileSync(path, "utf8"));
const fixtures = {clientOrigin};
for (const role of ["owner", "admin", "moderator", "support", "user", "buyerDesktop", "buyerMobile"]) {
  const id = randomUUID(),
    token = randomBytes(32).toString("base64url");
  await db.query(
    "INSERT INTO public.users(id,email,email_verified_at) VALUES($1,$2,now())",
    [id, role + "@e2e.invalid"],
  );
  await db.query(
    "INSERT INTO public.profiles(user_id,account_code,display_name) VALUES($1,$2,$3)",
    [id, String(200000 + Object.keys(fixtures).length), "E2E " + role],
  );
  if (["owner", "admin", "moderator", "support"].includes(role))
    await db.query(
      "INSERT INTO public.admin_staff(user_id,role) VALUES($1,$2)",
      [id, role],
    );
  await db.query(
    "INSERT INTO public.auth_sessions(user_id,token_hash,expires_at,mfa_verified_at) VALUES($1,$2,now()+interval '1 day',now())",
    [id, createHash("sha256").update(token).digest("hex")],
  );
  fixtures[role] = { id, token };
}
fixtures.quiz = (
  await db.query(
    "INSERT INTO public.quizzes(user_id,name,visibility,quiz_data) VALUES($1,'E2E moderation','public','{\"nodes\":[],\"edges\":[]}'::jsonb) RETURNING id",
    [fixtures.user.id],
  )
).rows[0];
fixtures.ticket = (
  await db.query(
    "INSERT INTO public.support_tickets(user_id,subject,message) VALUES($1,'E2E support','Please help with this test') RETURNING id",
    [fixtures.user.id],
  )
).rows[0];
fixtures.report = (
  await db.query(
    "INSERT INTO public.quiz_reports(quiz_id,reporter_user_id,reason) VALUES($1,$2,'other') RETURNING id",
    [fixtures.quiz.id, fixtures.user.id],
  )
).rows[0];
fixtures.payment=(await db.query("INSERT INTO public.payments(user_id,plan_id,amount_kopecks,provider_payment_id) VALUES($1,'pro_monthly',39900,'e2e-payment-only') RETURNING id",[fixtures.user.id])).rows[0];
payments.set('/v3/payments/e2e-payment-only', {
  id:'e2e-payment-only',status:'succeeded',paid:true,amount:{value:'399.00',currency:'RUB'},
  metadata:{user_id:fixtures.user.id,plan_id:'pro_monthly'},
});
await db.end();
mkdirSync(".cache", { recursive: true });
writeFileSync(".cache/admin-e2e.json", JSON.stringify(fixtures));
server.listen(4178, "127.0.0.1");
