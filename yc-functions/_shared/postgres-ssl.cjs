'use strict';
const { checkServerIdentity } = require('node:tls');

// The CLI and bundled functions must make the same decision before connecting.
// A missing host must not silently switch to the pg driver's PGHOST fallback.
function postgresSsl(env) {
  if (!env.PG_HOST?.trim()) throw new Error('PG_HOST is required');
  if (env.PG_DISABLE_SSL === 'true') {
    if (!['127.0.0.1', 'localhost', '::1'].includes(env.PG_HOST) || env.NODE_ENV === 'production') {
      throw new Error('PG_DISABLE_SSL is only permitted for local development and tests');
    }
    return false;
  }
  if (!env.PG_CA_CERT?.trim()) throw new Error('PG_CA_CERT is required for PostgreSQL TLS');
  const host = env.PG_HOST;
  return {
    rejectUnauthorized: true,
    ca: env.PG_CA_CERT,
    // pg does not send an SNI name for IPs. Do not validate against a
    // default hostname when TLS is layered over an already open socket.
    checkServerIdentity: (_name, cert) => checkServerIdentity(host, cert),
  };
}

module.exports = { postgresSsl };
