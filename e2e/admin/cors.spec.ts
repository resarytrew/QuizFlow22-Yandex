import { readFileSync } from 'node:fs';
import { test, expect } from './fixture';

test('credentialed cross-origin requests use the local router and reject foreign origins', async ({
  context, baseURL,
}) => {
  const { clientOrigin, user } = JSON.parse(readFileSync('.cache/admin-e2e.json', 'utf8'));
  expect(baseURL).toBe('http://127.0.0.1:4178');
  expect(clientOrigin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(clientOrigin).not.toBe(baseURL);
  await context.addCookies([{ name: 'qf_session', value: user.token, domain: '127.0.0.1', path: '/' }]);

  // No page fixture or request interception. The browser must perform preflight
  // and expose both success and validation errors to the second local origin.
  const page = await context.newPage();
  await page.goto(clientOrigin);
  const url = baseURL + '/api/quizzes';
  const statuses = await page.evaluate(async endpoint => {
    const read = await fetch(endpoint, { credentials: 'include' });
    const write = await fetch(endpoint, {
      method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: [] }),
    });
    const missing = await fetch(new URL('/api/unknown', endpoint), { credentials: 'include' });
    return [read.status, write.status, (await write.json()).error, missing.status];
  }, url);
  expect(statuses).toEqual([200, 400, 'invalid_quiz', 404]);

  const options = await context.request.fetch(url, {
    method: 'OPTIONS', headers: {
      Origin: clientOrigin, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type',
    },
  });
  expect(options.status()).toBe(204);
  expect(options.headers()).toMatchObject({
    'access-control-allow-origin': clientOrigin, 'access-control-allow-credentials': 'true',
    'access-control-allow-methods': expect.stringContaining('POST'), vary: 'Origin',
  });
  const denied = await context.request.post(url, {
    headers: {Origin: 'https://untrusted.invalid'}, data: {name: []},
  });
  expect(denied.status()).toBe(403);
  expect(denied.headers()['access-control-allow-origin']).toBeUndefined();
  expect(denied.headers()['access-control-allow-credentials']).toBeUndefined();
});
