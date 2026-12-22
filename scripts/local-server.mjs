// Smoke-test the same built functions and cache policy that are shipped.
// This adapter never initializes, seeds, migrates or resets a database.
import { randomUUID, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';
import { readFile } from 'node:fs/promises';
import { plan } from '../deploy/static-files.mjs';

const mime = {
  '.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8',
  '.js':'application/javascript; charset=utf-8', '.json':'application/json',
  '.xml':'application/xml; charset=utf-8', '.txt':'text/plain; charset=utf-8',
  '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp',
  '.svg':'image/svg+xml', '.woff2':'font/woff2', '.ico':'image/x-icon',
};

export async function createLocalServer({ staticFiles = true, adminTest = false } = {}) {
  const env = process.env;
  if (!['127.0.0.1', '::1', 'localhost'].includes(env.PG_HOST) ||
      !(adminTest ? ['quizflow_admin_test'] : ['quizflow_local_test', 'quizflow_seo_test']).includes(env.PG_DATABASE)) {
    throw new Error('A dedicated local PostgreSQL database is required. See README.md.');
  }
  const files = new Map(staticFiles ? (await plan()).map(f => ['/' + f.path, f]) : []);
  const require = createRequire(new URL('../yc-functions/package.json', import.meta.url));
  const api = require('./dist/api-router/index.js');
  const seo = require('./dist/public-quiz-seo/index.js');
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      const path = url.pathname;
      if (path.startsWith('/api/') || path === '/quizzes' || path.startsWith('/quizzes/')) {
        const chunks = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 8 * 1024 * 1024) return res.writeHead(413).end();
          chunks.push(chunk);
        }
        const handler = path.startsWith('/api/') ? api.handler : seo.handler;
        const result = await handler({
          httpMethod: req.method, path, headers: req.headers,
          body: Buffer.concat(chunks).toString('utf8'),
          queryStringParameters: Object.fromEntries(url.searchParams),
          requestContext: { requestId: randomUUID(), http: { sourceIp: '127.0.0.1' } },
        });
        // API Gateway also carries separate Set-Cookie values on redirects.
        return res.writeHead(result.statusCode, { ...result.headers, ...result.multiValueHeaders }).end(result.body);
      }
      const file = files.get(path === '/' ? '/index.html' : path);
      if (!file) return res.writeHead(404).end();
      if (!['HEAD','GET'].includes(req.method)) return res.writeHead(405).end();
      const data = await readFile(new URL('../dist/' + file.path, import.meta.url));
      res.writeHead(200, {
        'Content-Type': mime[extname(file.path)] ?? 'application/octet-stream',
        'Content-Length': data.length, 'Cache-Control': file.cache,
      }).end(req.method === 'HEAD' ? undefined : data);
    } catch {
      res.writeHead(500, {'Cache-Control':'no-store'}).end();
    }
  });
}

export async function startLocalServer() {
  const env = process.env;
  const origin = 'http://127.0.0.1:4173';
  env.PG_HOST ??= '127.0.0.1';
  env.PG_PORT ??= '5432';
  env.PG_DATABASE ??= 'quizflow_local_test';
  env.PG_DISABLE_SSL = 'true';
  env.AUTH_COOKIE_SECURE = 'false';
  env.ALLOWED_ORIGINS = [origin, 'http://127.0.0.1:3000', 'http://localhost:3000'].join(',');
  env.FRONTEND_URL = origin;
  env.SESSION_PEPPER ||= randomBytes(32).toString('hex');
  env.OTP_PEPPER ||= randomBytes(32).toString('hex');
  const server = await createLocalServer();
  server.listen(4173, '127.0.0.1', () => console.log(origin));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await startLocalServer();
}
