import { defineConfig } from '@playwright/test';

const browser = process.env.PLAYER_BROWSER ?? 'chromium';
if (browser !== 'chromium' && browser !== 'firefox' && browser !== 'webkit') {
  throw new Error('PLAYER_BROWSER must be chromium, firefox or webkit');
}
const devServer = process.env.PLAYER_DEV_SERVER === '1';
const port = { chromium: 5184, firefox: 5185, webkit: 5186 }[browser] + (devServer ? 10 : 0);
const url = `http://127.0.0.1:${port}`;
export default defineConfig({
  outputDir: 'test-results/player/' + browser + (devServer ? '-dev' : ''),
  testDir: './e2e/player',
  workers: 3,
  timeout: 30000,
  expect: { timeout: 12000 },
  use: { baseURL: url, browserName: browser, trace: 'retain-on-failure' },
  projects: [...[320, 390, 768, 1440].map(width => ({
    testMatch: 'play.spec.ts',
    name: String(width), use: { viewport: { width, height: width < 768 ? 844 : 900 } },
  })), { name: 'extended', testMatch: 'extended.spec.ts' }],
  webServer: {
    command: `npm run ${devServer ? 'dev' : 'preview'} -- --host 127.0.0.1 --port ${port} --strictPort`,
    url, reuseExistingServer: false,
  },
});
