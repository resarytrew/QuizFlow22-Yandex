import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build, transform } from 'esbuild';
import { splitTemplateScripts } from '../services/quizGenerator/templateScripts';

type Templates = typeof import('../services/templates').templates;

// Read the project's own template modules with the same ?raw semantics as Vite.
// No quiz, environment secret or user-provided JS participates in this step.
async function readTemplates(): Promise<Templates> {
  const {outputFiles} = await build({
    entryPoints: [resolve('services/templates/index.ts')],
    bundle: true, write: false, platform: 'node', format: 'esm', target: 'node22',
    plugins: [{
      name: 'template-raw-imports',
      setup(builder) {
        builder.onResolve({filter: /\.js\?raw$/}, args => ({
          path: resolve(args.resolveDir, args.path.slice(0, -4)), namespace: 'template-raw',
        }));
        builder.onLoad({filter: /.*/, namespace: 'template-raw'}, async ({path}) => ({
          contents: await readFile(path, 'utf8'), loader: 'text',
        }));
      },
    }],
  });
  const url = 'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64');
  return (await import(url)).templates;
}

export async function bundleTemplateRunners(production: boolean) {
  const templates = await readTemplates();
  const runners = new Map<string, string>();
  for (const [name, {engine, template}] of Object.entries(templates)) {
    if (engine === 'shared') continue;
    const {scripts} = splitTemplateScripts(template);
    if (!scripts.length) throw Error('Missing preview runner for ' + name);
    const code = scripts.map(script => '(function(){\n' + script.replaceAll(
      '%%QUIZ_DATA_INJECTION%%', 'JSON.parse(document.getElementById("quiz-data").textContent)',
    ) + '\n})();').join('\n');
    const result = await transform(code, {
      target: 'es2020', sourcefile: name + '.js', minifySyntax: production, minifyWhitespace: production,
    });
    runners.set(name, result.code);
  }
  return runners;
}
