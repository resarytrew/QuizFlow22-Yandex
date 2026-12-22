import { createHash } from 'node:crypto';
import { bundleTemplateRunners } from './build/template-runners';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import type { Plugin } from 'vite';

const engineEntry = resolve('src/engine/index.ts');
const legacyEnginePaths = ['__quiz_engine.js', 'assets/__quiz_engine.js'];

async function bundleEngine(production: boolean) {
  const { outputFiles } = await build({
    entryPoints: [engineEntry],
    bundle: true,
    format: 'esm',
    write: false,
    target: 'es2020',
    minify: production,
    define: { 'process.env.NODE_ENV': JSON.stringify(production ? 'production' : 'development') },
  });
  if (!outputFiles[0]?.text) throw new Error('Empty preview engine');
  return outputFiles[0].text;
}

function versioned(name: string, source: string) {
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 16);
  return { fileName: `assets/__quiz_${name}-${hash}.js`, source };
}

// The parent document's CSP requires external scripts in srcdoc. Emit the
// exact bytes used to derive both URLs. Older clients still use fixed names.
export function quizEnginePlugin(): Plugin {
  let scripts: ReturnType<typeof versioned>[] = [];
  return {
    name: 'potok-quiz-engine',
    async config(_, { command }) {
      if (command !== 'build') return;
      const [engine, runners] = await Promise.all([bundleEngine(true), bundleTemplateRunners(true)]);
      scripts = [versioned('engine', engine)];
      const urls: Record<string, string> = {};
      for (const [name, source] of runners) {
        const asset = versioned('template_runner_' + name, source);
        scripts.push(asset);
        urls[name] = '/' + asset.fileName;
      }
      return {
        define: {
          __QUIZ_ENGINE_URL__: JSON.stringify('/' + scripts[0].fileName),
          __QUIZ_RUNNER_URLS__: JSON.stringify(urls),
        },
      };
    },
    generateBundle() {
      if (!scripts.length) return;
      for (const script of scripts) this.emitFile({ type: 'asset', ...script });
      for (const fileName of legacyEnginePaths) {
        this.emitFile({ type: 'asset', fileName, source: scripts[0].source });
      }
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const path = req.url?.split('?')[0];
        const custom = path?.match(/^\/assets\/__quiz_template_runner_(\w+)\.js$/);
        if (!custom && !legacyEnginePaths.some(fileName => path === '/' + fileName)) return next();
        try {
          const code = custom ? (await bundleTemplateRunners(false)).get(custom[1]) : await bundleEngine(false);
          if (!code) { res.statusCode = 404; res.end(); return; }
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(code);
        } catch (error) {
          next(error);
        }
      });
    },
  };
}
