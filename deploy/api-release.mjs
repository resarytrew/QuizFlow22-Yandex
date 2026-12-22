// Release the verified router or its gateway. No implicit IAM changes or
// creation of per-handler functions. Never echo Lockbox payloads or CLI errors.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import cloudConfig from '../yc-functions/deploy/cloud-config.cjs';

const { api, dbKeys, billingKeys, id, yc, activeApi, readPayload, textValue } = cloudConfig;
const root = fileURLToPath(new URL('../yc-functions/', import.meta.url));
const dist = join(root, 'dist');
const required = [
  ...dbKeys, 'OTP_PEPPER','SESSION_PEPPER','MFA_ENCRYPTION_KEY','FRONTEND_URL','ALLOWED_ORIGINS',
  'YANDEX_OAUTH_CLIENT_ID','YANDEX_OAUTH_CLIENT_SECRET',
  'POSTBOX_SMTP_USER','POSTBOX_SMTP_PASSWORD','POSTBOX_FROM_EMAIL',
];
const optional = [
  'POSTBOX_FROM_NAME','YC_ACCESS_KEY_ID','YC_SECRET_ACCESS_KEY','S3_BUCKET','YANDEX_MEDIA_PUBLIC_BASE',
  ...billingKeys,'BILLING_WEBHOOK_SECRET','BILLING_ADMIN_SECRET',
  'OPENROUTER_API_KEY','OPEN_ROUTES_API_KEY','OPENROUTER_API_URL',
  'AI_PROXY_ALLOWED_MODELS','AI_PROXY_DEFAULT_MODEL','AI_PROXY_MAX_TOKENS',
  'AI_PROXY_MAX_PROMPT_CHARS','AI_PROXY_REFERER','AI_PROXY_TITLE',
];

function unique(list, name) {
  const items = list.filter(item => item.name === name);
  if (items.length !== 1) throw Error('Expected one ' + name);
  return id(items[0].id, name);
}
function record(message) {
  console.log(message);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n');
}

function publishApi(dir, folder, migrate) {
  const previous = activeApi();
  const account = id(previous.service_account_id, 'active API service account');
  record('Previous ' + api + ' version ' + id(previous.id, 'active API version'));
  const secret = unique(yc('lockbox','secret','list','--folder-id',folder), 'potok-secrets');
  // Old PowerShell callers can assert the intended account/secret, never override them.
  for (const [name, actual] of [['POTOK_EXPECT_ACCOUNT', account], ['POTOK_EXPECT_LOCKBOX', secret]]) {
    if (process.env[name] && process.env[name] !== actual) throw Error('Release target mismatch: ' + name);
  }
  const payload = readPayload(secret);
  const version = id(payload.version_id, 'Lockbox version');
  const bindings = [];
  const database = {};
  const configured = new Set();
  const previousKeys = new Set();
  for (const name of [...required, ...optional]) {
    const prior = (previous.secrets || []).filter(b => b.environment_variable === name);
    if (prior.length > 1) throw Error('Ambiguous active binding ' + name);
    if (prior.length || previous.environment?.[name]) previousKeys.add(name);
    // Preserve aliases. A different backing secret needs an explicit operator
    // decision, especially before migrating the database.
    if (prior.length && prior[0].id !== secret) throw Error('Different active Lockbox for ' + name);
    const key = prior.length ? prior[0].key : name;
    if (typeof key !== 'string' || !/^[A-Za-z0-9_.-]+$/.test(key)) throw Error('Invalid binding for ' + name);
    const value = textValue(payload, key, name);
    if (!value) {
      if (required.includes(name)) throw Error('Missing or empty required Lockbox key ' + name);
      continue;
    }
    configured.add(name);
    bindings.push('--secret', 'environment-variable=' + name + ',id=' + secret + ',version-id=' + version + ',key=' + key);
    if (dbKeys.includes(name)) database[name] = value;
  }
  const aiAliases = ['OPENROUTER_API_KEY', 'OPEN_ROUTES_API_KEY'];
  for (const name of previousKeys) {
    if (aiAliases.includes(name) && aiAliases.some(key => configured.has(key))) continue;
    if (!configured.has(name)) throw Error('The release would remove active configuration ' + name);
  }
  for (const pair of [billingKeys, ['YC_ACCESS_KEY_ID', 'YC_SECRET_ACCESS_KEY']]) {
    if (pair.some(key => configured.has(key)) && !pair.every(key => configured.has(key))) {
      throw Error('Incomplete Lockbox pair: ' + pair.join(', '));
    }
  }
  const network = previous.connectivity?.network_id;
  if (network) id(network, 'API network');
  // yc accepts a directory. Copy just the verified bundle and avoid a
  // dependency on an external zip executable on Windows.
  const source = join(dir, 'api-router');
  const router = readFileSync(join(dist, 'api-router', 'index.js'));
  if (!router.length) throw Error('Empty router bundle');
  mkdirSync(source);
  writeFileSync(join(source, 'index.js'), router);

  if (migrate) {
    // The migration and new function use the same DB and same secret version.
    const runner = join(dist,'admin-migration','index.cjs');
    for (const migration of ['004_admin_stabilization','005_admin_workspace','006_gallery_moderation','007_editor_versions']) {
      const sql = readFileSync(join(dist,'admin-migration',migration+'.sql'), 'utf8');
      if (!sql.trim()) throw Error('Empty migration ' + migration);
    }
    for (const args of [[], ['--workspace'], ['--gallery'], ['--editor']]) {
      const result = spawnSync(process.execPath, [runner, '--apply', ...args], {
        env:{...process.env, ...database, PG_DISABLE_SSL:'false'}, stdio:'inherit',
      });
      if (result.status !== 0) throw Error('Migration failed ' + (args[0] || '004'));
    }
  }
  const created = yc('serverless','function','version','create','--function-name',api,
    '--runtime','nodejs22','--entrypoint','index.handler','--memory','512m','--execution-timeout','60s',
    '--service-account-id',account,'--source-path',source,
    ...(network ? ['--network-id', network] : []), ...bindings);
  record('New ' + api + ' version ' + id(created.id, 'new API version'));
}

function publishGateway(dir, folder) {
  const fn = id(yc('serverless','function','get','--name',api).id, 'router ID');
  const invoker = unique(yc('iam','service-account','list','--folder-id',folder), 'quizflow-functions');
  const gateway = 'potok-api';
  const existing = yc('serverless','api-gateway','list').filter(item => item.name === gateway);
  if (existing.length > 1) throw Error('Ambiguous API gateway');
  const template = readFileSync(join(root,'deploy','gateway-spec.yaml'),'utf8');
  const spec = template.replace('__API_ROUTER_ID__', fn).replace('__INVOKER_ID__', invoker);
  if (!spec.includes('function_id: ' + fn) || !spec.includes('service_account_id: ' + invoker)) {
    throw Error('Invalid gateway template');
  }
  const path = join(dir,'gateway-spec.yaml');
  writeFileSync(path,spec);
  const result = yc('serverless','api-gateway',existing.length ? 'update' : 'create',
    '--name', gateway, '--spec', path);
  if (!result.domain) throw Error('Gateway domain not returned');
}

const [mode, flag, ...rest] = process.argv.slice(2);
if (!['api','gateway'].includes(mode) || rest.length || (flag && (mode !== 'api' || flag !== '--migrate'))) {
  throw Error('Usage: node deploy/api-release.mjs api [--migrate] | gateway');
}
const folder = id(process.env.YC_FOLDER_ID, 'YC_FOLDER_ID');
const dir = mkdtempSync(join(tmpdir(), 'potok-api-'));
try {
  if (mode === 'api') publishApi(dir, folder, flag === '--migrate');
  else publishGateway(dir, folder);
} finally {
  rmSync(dir, {recursive:true, force:true});
}
