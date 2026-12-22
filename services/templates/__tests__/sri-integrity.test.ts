// @vitest-environment node
// Regression test for C-06 (AUDIT_REPORT.md):
// Every <script src="https://cdn.jsdelivr.net/..."> or
// <script src="https://cdnjs.cloudflare.com/..."> in a published
// template MUST carry an `integrity` attribute with a valid
// sha384-base64 hash AND `crossorigin="anonymous"`. Otherwise the
// browser will execute whatever the CDN serves, including a
// hijacked version of a third-party JS file.
//
// Updating a dependency = re-running the hash command documented
// in scripts/check-template-assets.mjs and updating the EXPECTED map below.

import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const TEMPLATES_DIR = join(process.cwd(), 'services', 'templates');

const EXPECTED: Record<string,string> = {
  "https://cdn.jsdelivr.net/npm/canvas-confetti@1.6.0/dist/confetti.browser.min.js": "sha384-HAH79XdRvHr6axVGh4xQWVCp14kcd32bNk4Xu0sHDHtFQ42n6BAM8ykvB47dGz6D",
  "https://cdnjs.cloudflare.com/ajax/libs/mathjs/12.4.1/math.min.js": "sha384-Q3PTxA/UJ8CgmtdkeyhsM/NPwQTzD8MzAvwQW+BI3zc1T8fdGiePP8VN6D4Sxleg",
  "https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-mml-chtml.js": "sha384-Wuix6BuhrWbjDBs24bXrjf4ZQ5aFeFWBuKkFekO2t8xFU0iNaLQfp2K6/1Nxveei",
};

// Match both <script ...></script> and <script ...><\/script> forms
// (army.ts uses the escaped close tag inside a template literal).
const SCRIPT_RE = /<script\b([^>]*?)\bsrc="(https:\/\/(?:cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)\/[^"]+)"([^>]*)>/g;
const SHA384_RE = /^sha384-[A-Za-z0-9+/=]{64}$/;

describe('C-06: CDN <script> tags in templates have SRI integrity', () => {
  const templateFiles = readdirSync(TEMPLATES_DIR)
    .filter((f) => f.endsWith('.ts') && f !== 'index.ts')
    .map((f) => join(TEMPLATES_DIR, f));

  it('checks the complete set of pinned resources', () => {
    const tags = templateFiles.flatMap(file => Array.from(readFileSync(file, 'utf8').matchAll(SCRIPT_RE)));
    expect(tags).toHaveLength(14);
    expect(new Set(tags.map(tag => tag[2]))).toEqual(new Set(Object.keys(EXPECTED)));
  });

  for (const file of templateFiles) {
    const shortName = file.split(/[\\/]/).pop()!;
    it(`${shortName}: every CDN <script> has integrity + crossorigin`, () => {
      const src = readFileSync(file, 'utf8');
      const matches = [...src.matchAll(SCRIPT_RE)];
      for (const m of matches) {
        const before = m[1];
        const url = m[2];
        const after = m[3];
        const fullTag = m[0];

        // A blocking CDN script can stall document.write in Firefox when offline.
        expect(before).toMatch(/\b(async|defer)\b/);
        // 1) URL must be in the EXPECTED map
        expect(EXPECTED, `${shortName}: unknown CDN URL ${url}`).toHaveProperty(url);
        const expectedHash = EXPECTED[url];

        // 2) integrity attribute must be present on the same tag
        const allAttrs = before + after;
        const integrityMatch = allAttrs.match(/integrity="([^"]+)"/);
        expect(integrityMatch, `${shortName}: missing integrity on <script src="${url}">`).not.toBeNull();
        const integrity = integrityMatch![1];

        // 3) Hash must match expected exactly
        expect(integrity, `${shortName}: integrity mismatch for ${url}`).toBe(expectedHash);

        // 4) Hash format must be sha384-<64 base64 chars>
        expect(integrity, `${shortName}: bad hash format on ${url}`).toMatch(SHA384_RE);

        // 5) crossorigin="anonymous" is required for SRI to work
        const crossoriginMatch = allAttrs.match(/crossorigin="([^"]+)"/);
        expect(crossoriginMatch, `${shortName}: missing crossorigin on <script src="${url}">`).not.toBeNull();
        expect(crossoriginMatch![1]).toBe('anonymous');

        // 6) No leftover single-quote escape from old sanitizeAssetUrl
        expect(fullTag, `${shortName}: stray quote-escape`).not.toContain("\\'");
      }
    });
  }
});
