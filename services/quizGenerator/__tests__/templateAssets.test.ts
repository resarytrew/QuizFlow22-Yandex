import { describe, expect, it } from 'vitest';
import { generateQuizHtml } from '../lazy';
import { catalog } from '../../templates/catalog';

const mathLibrary = /<script defer src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/mathjs\//;
const base = { nodes: [{ id: 's', type: 'startNode', data: {} }], edges: [] };

describe('optional template libraries', () => {
  it.each(Object.keys(catalog) as (keyof typeof catalog)[])('avoids blocking CDN scripts for %s', async templateId => {
    const html = await generateQuizHtml({ ...base, templateId });
    expect(html).not.toMatch(/<script\b(?![^>]*\b(?:async|defer)\b)[^>]*\bsrc="https?:/i);
    expect(mathLibrary.test(html)).toBe(templateId === 'math');
  });

  it('keeps formula support in the exported player', async () => {
    const html = await generateQuizHtml({
      nodes: [...base.nodes, { id: 'f', type: 'formulaNode', data: { expression: 'sqrt(4)' } }],
      edges: [],
    });
    expect(html).toMatch(mathLibrary);
  });
});
