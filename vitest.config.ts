// Unit tests, source-only coverage. Server and integration tests run separately.
import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    minWorkers: 1,
    maxWorkers: 2,
    setupFiles: ['./vitest.setup.ts'],
    include: [
      'src/**/*.{test,spec}.{ts,tsx}',
      'utils/**/*.{test,spec}.{ts,tsx}',
      'services/**/*.{test,spec}.{ts,tsx}',
      'store/**/*.{test,spec}.{ts,tsx}',
      'hooks/**/*.{test,spec}.{ts,tsx}',
      'components/**/*.{test,spec}.{ts,tsx}',
    ],
    coverage: {
      provider: 'v8',
      thresholds: { lines: 23, statements: 23, functions: 50, branches: 69 },
      reporter: ['text', 'html', 'json-summary'],
      include: [
        '{components,store,services,src,utils,hooks,data,seo}/**/*.{ts,tsx,js}',
        'index.tsx', 'play.ts', 'types.ts',
      ],
      exclude: [
        '**/*.d.ts',
        '**/__tests__/**',
        'node_modules',
        'dist',
        'coverage',
        'legacy',
        '**/*.test.{ts,tsx}',
        '**/*.spec.{ts,tsx}',
        '**/types.ts',
      ],
    },
  },
});
