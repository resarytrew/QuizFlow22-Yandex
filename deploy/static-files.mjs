import { readdir, readFile, stat } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';

const run = promisify(execFile);
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const fixed = 'public, max-age=0, must-revalidate';
const versioned = 'public, max-age=31536000, immutable';

export async function plan() {
  const files = [];
  async function walk(prefix) {
    for (const entry of await readdir(join(dist, prefix), { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) { await walk(path + '/'); continue; }
      assert(entry.isFile() && !entry.name.startsWith('.') && !path.endsWith('.map'), 'Unexpected file ' + path);
      const copied = await stat(join(publicDir, path)).then(() => true, err => {
        if (err.code !== 'ENOENT') throw err;
        return false;
      });
      const hashed = !copied && /^assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/i.test(path);
      const order = path === 'index.html' ? 3 : path.endsWith('.html') ? 2 : hashed ? 0 : 1;
      files.push({ path, cache: hashed ? versioned : fixed, order });
    }
  }
  await walk('');
  for (const path of ['index.html', 'play.html', 'legal/privacy-policy.html', 'legal/project-rules.html',
    'legal/public-offer.html', 'legal/legal.css', '__quiz_engine.js', 'assets/__quiz_engine.js', 'assets/__quiz_template_runner.js']) {
    assert(files.some(f => f.path === path && f.cache === fixed), 'Missing revalidated file ' + path);
  }
  // Only the old /assets/ loader was referenced by previously shipped editors.
  assert(!files.some(f => f.path === '__quiz_template_runner.js'), 'Redundant template runner at the root');
  for (const name of ['engine', 'template_runner_army', 'template_runner_science', 'template_runner_math',
    'template_runner_history', 'template_runner_newyear', 'template_runner_screenQuiz']) {
    const alias = 'assets/__quiz_' + name;
    const names = files.filter(f => f.path.startsWith(alias + '-') && f.cache === versioned);
    assert.equal(names.length, 1, alias);
    if (name !== 'engine') continue;
    const bytes = await readFile(join(dist, names[0].path));
    for (const path of [alias + '.js', '__quiz_engine.js']) {
      assert(bytes.equals(await readFile(join(dist, path))), 'Inconsistent preview script ' + path);
    }
  }
  return files.sort((a,b) => a.order - b.order || a.path.localeCompare(b.path));
}

async function upload() {
  const { YC_BUCKET: bucket, YC_S3_ENDPOINT: endpoint = 'https://storage.yandexcloud.net' } = process.env;
  const files = await plan();
  if (process.argv.includes('--dry-run')) {
    console.log(JSON.stringify(files, null, 2));
    return;
  }
  assert(bucket, 'YC_BUCKET is required');
  // Never prune old versions. Pages already open can request a lazy chunk later.
  for (const order of [0, 1, 2, 3]) {
    const queue = files.filter(f => f.order === order);
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) {
        const { path, cache } = queue.shift();
        await run('aws', ['--endpoint-url', endpoint, 's3', 'cp', join(dist, path),
          `s3://${bucket}/${path}`, '--cache-control', cache, '--only-show-errors']);
        console.log(path);
      }
    }));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await upload();
