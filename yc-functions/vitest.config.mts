import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    coverage: {
      provider: 'v8',
      thresholds: { lines: 21, statements: 20, functions: 26, branches: 14 },
      include: ['{_shared,api-*,billing-*,cron-cleanup,save-quiz-session,upload-asset,public-quiz-seo}/**/*.{ts,cjs}'],
      exclude: ['**/*.d.ts', '**/*.d.cts', '**/*.test.ts'],
      reporter: ['text-summary', 'html', 'json-summary'],
    },
  },
});
