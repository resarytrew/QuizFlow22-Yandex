import { postgresSsl } from "../yc-functions/_shared/postgres-ssl.cjs";
import { createRequire } from "node:module";
import cloudConfig from "../yc-functions/deploy/cloud-config.cjs";
const require = createRequire(
  new URL("../yc-functions/package.json", import.meta.url),
);
const { Client } = require("pg");
const active = process.argv.includes("--from-yandex") ? cloudConfig.activeEnvironment() : null;
const env = active?.env ?? process.env;
if (active) console.log(JSON.stringify({ function_version: active.version }));
const client = new Client({
  host: env.PG_HOST,
  port: Number(env.PG_PORT || 6432),
  database: env.PG_DATABASE,
  user: env.PG_USER,
  password: env.PG_PASSWORD,
  ssl: postgresSsl(env),
  connectionTimeoutMillis: 7000,
});
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const columns =
    await client.query(`SELECT table_name,column_name,data_type FROM information_schema.columns WHERE table_schema='public'
 AND table_name IN ('admin_audit_log','admin_staff','profiles','subscriptions','entitlements','admin_pro_grants','quizzes','auth_sessions') ORDER BY table_name,ordinal_position`);
  const indexes = await client.query(
    `SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public' AND tablename IN ('subscriptions','quizzes','admin_pro_grants')`,
  );
  const permissions = await client.query(
    "SELECT role,permission FROM public.admin_role_permissions ORDER BY role,permission",
  );
  const routines = await client.query(
    `SELECT routine_name FROM information_schema.routines WHERE routine_schema='public' AND routine_name IN ('get_effective_entitlement','refresh_effective_entitlement')`,
  );
  console.log(
    JSON.stringify(
      {
        columns: columns.rows,
        indexes: indexes.rows,
        permissions: permissions.rows,
        routines: routines.rows,
      },
      null,
      2,
    ),
  );
  await client.query("ROLLBACK");
} catch (error) {
  console.error("Schema inspection failed:", error.code || error.name);
  process.exitCode = 1;
} finally {
  await client.end();
}
