import type { Page } from '@playwright/test';

// Register before scenario-specific mocks. Never proxy unmatched API requests.
export async function isolateBrowser(page: Page, baseURL?: string) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === baseURL && !url.pathname.startsWith('/api/')) return route.continue();
    return route.abort();
  });
}
