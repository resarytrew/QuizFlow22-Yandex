import { describe, expect, it, vi } from 'vitest';
import { handler } from '../api-router';

vi.mock('../api-quizzes', () => ({
  handler: vi.fn().mockRejectedValue(new Error('private diagnostic')),
}));

describe('API origin handling', () => {
  const allowed = 'https://mykviz.online';
  const headers = { ORIGIN: allowed, CoOkIe: 'qf_session=fixture' };

  it('keeps the exact requesting origin on preflight and error responses', async () => {
    for (const [method, path, status] of [
      ['OPTIONS', '/api/quizzes', 204],
      ['GET', '/api/unknown', 404],
      ['GET', '/api/%', 400],
      ['GET', '/api/quizzes', 500],
    ] as const) {
      const result = await handler({httpMethod: method, path, headers});
      expect(result.statusCode).toBe(status);
      expect(result.body).not.toContain('private diagnostic');
      expect(result.headers).toMatchObject({
        'Access-Control-Allow-Origin': allowed, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin',
      });
    }
  });

  it('rejects a session write from an unknown origin without sending CORS approval', async () => {
    const result = await handler({
      httpMethod: 'POST', path: '/api/quizzes', headers: {...headers, ORIGIN: 'https://untrusted.invalid'},
    });
    expect(result.statusCode).toBe(403);
    expect(result.headers).not.toHaveProperty('Access-Control-Allow-Origin');
    expect(result.headers).not.toHaveProperty('Access-Control-Allow-Credentials');
  });
});
