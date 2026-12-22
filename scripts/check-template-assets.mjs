import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const dir = new URL('../services/templates/', import.meta.url);
const checked = new Map();
for (const file of await readdir(dir)) {
  if (!file.endsWith('.ts')) continue;
  const template = await readFile(new URL(file, dir), 'utf8');
  for (const [,url,integrity] of template.matchAll(/src="(https:\/\/(?:cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\/[^"]+)" integrity="([^"]+)"/g)) {
    if (!checked.has(url)) {
      const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
      assert.equal(response.status, 200, url);
      const digest = createHash('sha384').update(Buffer.from(await response.arrayBuffer())).digest('base64');
      checked.set(url, 'sha384-' + digest);
    }
    assert.equal(integrity, checked.get(url), file + ': ' + url);
  }
}
assert.ok(checked.size > 0);
console.log('Verified CDN assets:', checked.size);
