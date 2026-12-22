import type { PeerCertificate } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { postgresSsl } from '../_shared/postgres-ssl.cjs';

describe('PostgreSQL transport configuration', () => {
  const remote = { PG_HOST: 'db.example.invalid', PG_CA_CERT: 'test-ca' };
  it('requires explicit host and CA for TLS and keeps certificate validation enabled', () => {
    expect(postgresSsl(remote)).toMatchObject({ rejectUnauthorized: true, ca: 'test-ca' });
    expect(() => postgresSsl({ PGHOST: 'localhost', PG_CA_CERT: 'test-ca' })).toThrow('PG_HOST');
    expect(() => postgresSsl({ PG_HOST: remote.PG_HOST })).toThrow('PG_CA_CERT');
    expect(() => postgresSsl({ ...remote, PG_CA_CERT: '  \n' })).toThrow('PG_CA_CERT');
    expect(() => postgresSsl({ PG_HOST: 'localhost' })).toThrow('PG_CA_CERT');
    expect(postgresSsl({ ...remote, PG_DISABLE_SSL: '1' })).toMatchObject({ rejectUnauthorized: true, ca: 'test-ca' });
  });

  it('uses PG_HOST for identity checks even when the socket defaults to localhost', () => {
    const env = { ...remote, PG_HOST: '127.0.0.1' };
    const ssl = postgresSsl(env);
    if (!ssl) throw new Error('TLS unexpectedly disabled');
    expect(ssl.checkServerIdentity('localhost', { subjectaltname: 'DNS:localhost' } as PeerCertificate))
      .toMatchObject({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
    expect(ssl.checkServerIdentity('localhost', { subjectaltname: 'IP Address:127.0.0.1' } as PeerCertificate))
      .toBeUndefined();
  });

  it.each(['127.0.0.1', 'localhost', '::1'])('requires an explicit opt-out on %s outside production', host => {
    const env = { PG_HOST: host, PG_DISABLE_SSL: 'true' };
    expect(postgresSsl(env)).toBe(false);
    expect(() => postgresSsl({ ...env, NODE_ENV: 'production' })).toThrow('PG_DISABLE_SSL');
    expect(postgresSsl({ ...remote, PG_HOST: host })).toMatchObject({ rejectUnauthorized: true, ca: 'test-ca' });
  });

  it.each(['localhost.invalid', '127.0.0.1.example.invalid', '::', '0.0.0.0', '10.0.0.1', remote.PG_HOST])(
    'refuses plaintext connections to %s', host => {
      expect(() => postgresSsl({ ...remote, PG_HOST: host, PG_DISABLE_SSL: 'true' })).toThrow('PG_DISABLE_SSL');
    },
  );
});
