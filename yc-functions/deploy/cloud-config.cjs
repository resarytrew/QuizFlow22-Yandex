// CLI-only helpers shared by the release, inspection and bundled maintenance tools.
// Never expose a payload, its parser errors or the CLI's stderr to the caller.
const { spawnSync } = require('node:child_process');

const api = 'potok-api-quizzes';
const dbKeys = ['PG_HOST', 'PG_PORT', 'PG_DATABASE', 'PG_USER', 'PG_PASSWORD', 'PG_CA_CERT'];
const billingKeys = ['YOOKASSA_SHOP_ID', 'YOOKASSA_SECRET_KEY'];

function id(value, name) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(value)) throw Error('Missing or invalid ' + name);
  return value;
}

function yc(...args) {
  if (process.env.YC_FOLDER_ID && !args.includes('--folder-id')) {
    args.push('--folder-id', id(process.env.YC_FOLDER_ID, 'YC_FOLDER_ID'));
  }
  const result = spawnSync(process.env.YC_CLI || 'yc', [...args, '--format', 'json'], {
    encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const operation = args.slice(0, 3).join(' ');
  if (result.status !== 0) throw Error('yc failed at ' + operation);
  try { return JSON.parse(result.stdout); }
  catch { throw Error('Invalid yc response at ' + operation); }
}

function activeApi() {
  const active = yc('serverless', 'function', 'version', 'get-by-tag', '--function-name', api, '--tag', '$latest');
  id(active?.id, 'active API version');
  if (active.secrets && !Array.isArray(active.secrets)) throw Error('Invalid active API bindings');
  return active;
}

function readPayload(secretId, versionId) {
  const payload = yc('lockbox', 'payload', 'get', '--id', id(secretId, 'Lockbox id'),
    ...(versionId ? ['--version-id', id(versionId, 'Lockbox version')] : []));
  if (!Array.isArray(payload?.entries)) throw Error('Invalid Lockbox entries');
  if (versionId && payload.version_id && payload.version_id !== versionId) throw Error('Lockbox version mismatch');
  return payload;
}

function textValue(payload, key, name) {
  const matches = payload.entries.filter(entry => entry?.key === key);
  if (matches.length > 1) throw Error('Ambiguous Lockbox key ' + name);
  const value = matches[0]?.text_value;
  return typeof value === 'string' && value.trim() ? value : undefined;
}

// Use the exact active bindings, including custom key names. Never mix a local
// connection, plaintext overrides or a different version with these credentials.
function activeEnvironment(includeBilling = false) {
  const active = activeApi();
  const cache = new Map();
  const env = { PG_DISABLE_SSL: 'false', PG_PORT: '6432' };
  for (const name of [...dbKeys, ...(includeBilling ? billingKeys : [])]) {
    const matches = (active.secrets || []).filter(binding => binding.environment_variable === name);
    if (!matches.length && name === 'PG_PORT' && !active.environment?.PG_PORT) continue;
    if (matches.length !== 1 || !matches[0].key) throw Error('Missing or ambiguous active binding ' + name);
    const { id: secretId, version_id: versionId, key } = matches[0];
    const cacheKey = id(secretId, 'Lockbox id') + ':' + (versionId || '');
    if (!cache.has(cacheKey)) cache.set(cacheKey, readPayload(secretId, versionId));
    const value = textValue(cache.get(cacheKey), key, name);
    if (!value) throw Error('Missing or empty active Lockbox key ' + name);
    env[name] = value;
  }
  return { version: active.id, env };
}

module.exports = { api, dbKeys, billingKeys, id, yc, activeApi, readPayload, textValue, activeEnvironment };
