import { describe, expect, it } from 'vitest';
import { buildIndexes, edgesFrom, edgesFromHandle, nodeById, nodesByParent, normalizeHandle } from '../indexing';
import type { QuizData } from '../types';

describe('quiz indexes', () => {
  it('retains edge order per source and handle, and accepts legacy group fields', () => {
    const quiz: QuizData = {
      nodes: [
        { id: 'g', type: 'groupNode', data: {} },
        { id: '1', type: 'questionNode', parentId: 'g', data: { parentId: 'old' } },
        { id: '2', type: 'infoNode', data: { parentId: 'g' } },
        { id: '3', type: 'resultNode', data: {}, parentNode: 'g' },
      ],
      edges: [
        { source: '1', target: '2', sourceHandle: 'a' },
        { source: '1', target: '3', sourceHandle: null },
        { source: '1', target: '3', sourceHandle: 'a' },
      ],
    };
    buildIndexes(quiz);
    expect(nodeById['2']).toBe(quiz.nodes[2]);
    expect(nodesByParent.g).toEqual(quiz.nodes.slice(1));
    expect(nodesByParent.old).toBeUndefined();
    expect(edgesFrom['1']).toEqual(quiz.edges);
    expect(edgesFromHandle['1'].a).toEqual([quiz.edges[0], quiz.edges[2]]);
    expect(edgesFromHandle['1'].default).toEqual([quiz.edges[1]]);
  });

  it('does not collide on imported ids containing the old delimiter', () => {
    buildIndexes({ nodes: [], edges: [
      { source: 'a::b', sourceHandle: 'c', target: 'x' },
      { source: 'a', sourceHandle: 'b::c', target: 'y' },
    ] });
    expect(edgesFromHandle['a::b'].c.map(e => e.target)).toEqual(['x']);
    expect(edgesFromHandle.a['b::c'].map(e => e.target)).toEqual(['y']);
  });

  it('clears the previous quiz before processing a missing or incomplete graph', () => {
    buildIndexes({
      nodes: [{ id: 'old', type: 'infoNode', parentNode: 'p', data: {} }],
      edges: [{ source: 'old', target: 'next' }],
    });
    buildIndexes({ nodes: [], edges: [{ source: 'missing', target: '' }] });
    for (const index of [nodeById, nodesByParent, edgesFrom, edgesFromHandle]) {
      expect(Object.keys(index)).toEqual([]);
    }
  });

  it.each(['', undefined, null, 'default'])('maps %s to the default output', value => {
    expect(normalizeHandle(value)).toBe('default');
    expect(normalizeHandle('0')).toBe('0');
  });
});
