import { postgresSsl } from './postgres-ssl.cjs';
import { Pool, type PoolClient } from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';

// Request-scoped transaction: domain helpers and audit always use the same connection.
const transaction = new AsyncLocalStorage<PoolClient>();

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    pool = new Pool({
      host: process.env.PG_HOST,
      port: parseInt(process.env.PG_PORT || '6432'),
      database: process.env.PG_DATABASE || 'potok',
      user: process.env.PG_USER,
      password: process.env.PG_PASSWORD,
      ssl: postgresSsl(process.env),
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    pool.on('error', (err) => {
      console.error('[db] unexpected pool error:', err.message);
    });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  const current = pool;
  pool = null;
  await current?.end();
}

export async function query<T = any>(sql: string, params?: any[]): Promise<T[]> {
  const result = await (transaction.getStore() ?? getPool()).query(sql, params);
  return result.rows;
}

export async function queryOne<T = any>(sql: string, params?: any[]): Promise<T | null> {
  const rows = await query<T>(sql, params);
  return rows[0] ?? null;
}

export async function execute(sql: string, params?: any[]): Promise<number> {
  const result = await (transaction.getStore() ?? getPool()).query(sql, params);
  return result.rowCount ?? 0;
}

export async function withTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const existing = transaction.getStore();
  if (existing) return work(existing);
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const value = await transaction.run(client, () => work(client));
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
