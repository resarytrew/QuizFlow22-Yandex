import { test as base, expect } from '@playwright/test';
export type { Page } from '@playwright/test';

// The deploy build can contain the absolute API URL. Keep the tested
// artifact intact and send those requests only to the local built router.
export const test = base.extend({
  page: async ({page, baseURL, context}, runTest) => {
    if (baseURL !== 'http://127.0.0.1:4178') throw Error('Expected the isolated admin server');
    await context.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin === baseURL) return route.continue();
      if (!url.pathname.startsWith('/api/')) return route.abort();
      const response = await context.request.fetch(baseURL + url.pathname + url.search, {
        method:request.method(),
        data:request.postDataBuffer() ?? undefined,
        headers:{ origin:baseURL, 'content-type':request.headers()['content-type'] || 'application/json' },
        maxRedirects:0,
      });
      try {
        await route.fulfill({response});
      } finally {
        await response.dispose();
      }
    });
    await runTest(page);
  },
});
export { expect };
