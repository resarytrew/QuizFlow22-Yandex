import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { quizEnginePlugin } from './vite-plugin-quiz-engine';
import { replaceInlineScriptCspMarker } from './utils/viteCsp';
import { seoPlugin } from './seo/vite-plugin-seo';

function reactRefreshCspPlugin(): Plugin {
  return {
    name: 'potok-react-refresh-csp',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        return replaceInlineScriptCspMarker(
          html,
          '__VITE_REACT_REFRESH_CSP__',
        );
      },
    },
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      base: './',
      server: {
        port: 3000,
        proxy: {
          '/api': {
            target: env.DEV_API_TARGET || 'http://127.0.0.1:4173',
            changeOrigin: true,
            secure: true,
          },
        },
        // host intentionally omitted: do NOT bind 0.0.0.0 by default in
        // production builds. Pass --host 0.0.0.0 explicitly only when
        // running behind a trusted reverse proxy in a private network.
        // Allowing LAN-wide binding by default exposes the dev server
        // (with HMR websocket) to anyone on the same network.
      },
      plugins: [react(), reactRefreshCspPlugin(), quizEnginePlugin(), seoPlugin()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      },
      build: {
        outDir: 'dist',
        emptyOutDir: true,
        sourcemap: false,
        // Не вставлять inline-полифилл modulePreload, чтобы CSP мог запретить
        // inline-скрипты (script-src без 'unsafe-inline'). Современные браузеры
        // поддерживают modulepreload нативно.
        modulePreload: { polyfill: false },
        rollupOptions: {
          input: {
            main: path.resolve(__dirname, 'index.html'),
            play: path.resolve(__dirname, 'play.html'),
          },
          output: {
            // Keep editor-only dependencies out of the shared React DOM chunk.
            manualChunks: {
              'vendor-utils': [
                'clsx',
                'zustand',
              ],
            },
          },
        },
      },
    };
});
