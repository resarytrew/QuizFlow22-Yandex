import { expect, it } from 'vitest';
import {
  createFallbackQuizData, ensureSelectedOptionFeatures, normalizeEdges, normalizeNodes,
  cleanNodes, validateGraph, prepareGeneratedGraph,
} from './generatedQuizGraph';

it('keeps distinct edges when generated labels normalize to the same identifier', () => {
  const nodes = normalizeNodes([{id:'start',type:'startNode'},{id:'a b'},{id:'a-b'},{id:'a_b'}]);
  const edges = normalizeEdges(['a b','a-b','a_b'].map(target => ({source:'start',target})),nodes);
  expect(new Set(nodes.map(node => node.id)).size).toBe(4);
  expect(edges.map(edge => edge.target)).toEqual(nodes.slice(1).map(node => node.id));
  expect(cleanNodes(nodes).every(node => !('_originalId' in node))).toBe(true);
});

it('allows one reachable ending but rejects a missing start or disconnected result', () => {
  const nodes = normalizeNodes([{id:'start',type:'startNode'},{id:'r',type:'resultNode'},{id:'other',type:'resultNode'}]);
  const edges = normalizeEdges([{source:'start',target:'r'}], nodes);
  expect(validateGraph(nodes.slice(0,2),edges).isValid).toBe(true);
  expect(validateGraph(nodes.slice(1),[]).isValid).toBe(false);
  expect(validateGraph(nodes,edges).isValid).toBe(false);
});

it.each(['storytelling_mode','difficulty_choice','hint_system','lives_system','adaptive_difficulty',
  'secret_branch','bonus_branch','multiple_endings'])('keeps valid endpoints for %s', feature => {
  const graph = createFallbackQuizData('География','Проверка','Школьники',6);
  const result = ensureSelectedOptionFeatures(graph.nodes,graph.edges,[feature],'География');
  const ids = new Set(result.nodes.map(node => node.id));
  expect(ids.size).toBe(result.nodes.length);
  expect(result.edges.every(edge => ids.has(edge.source) && ids.has(edge.target))).toBe(true);
  expect(result.nodes.some(node => node.type === 'resultNode')).toBe(true);
});

it('normalizes numeric ids including zero and rewrites jump targets and overlapping edge ids', () => {
  const raw = [
    {id: 0, type: 'startNode'}, {id:'q', type:'questionNode', data:{question:'Выбор',answers:[{id:0,text:'A'},{id:1,text:'B'}]}},
    {id:'go',type:'goToNode',data:{targetNodeId:'end one'}},
    {id:'end one',type:'resultNode'}, {id:'end_one',type:'resultNode'},
  ];
  const edges = [
    {id:'e',source:0,target:'q'}, {id:'e',source:'q',sourceHandle:0,target:'go'},
    {id:'e',source:'q',sourceHandle:1,target:'end_one'},
  ];
  const output = prepareGeneratedGraph(raw, edges, [], '');
  expect(output.validation.issues).toEqual([]);
  expect(new Set(output.edges.map(edge => edge.id)).size).toBe(3);
  expect(output.nodes[2].data.targetNodeId).toBe(output.nodes[3].id);
  expect(output.edges[2].target).toBe(output.nodes[4].id);
  expect(output.edges[1].sourceHandle).toBe('0');
});

it('rejects detached components instead of hiding them behind a second default edge', () => {
  const graph = prepareGeneratedGraph([{id:'start'}, {id:'q',type:'infoNode'}, {id:'r',type:'resultNode'}, {id:'detached',type:'resultNode'}],
    [{source:'start',target:'q'}, {source:'q',target:'r'}], [], '');
  expect(graph.validation.isValid).toBe(false);
  expect(graph.edges).toHaveLength(2);
});

it('will not replace an explicit default or fabricate a missing answer in a partially connected question', () => {
  const nodes = [{id:'start'}, {id:'q',type:'questionNode',data:{question:'Как?',answers:[{id:'a',text:'A'},{id:'b',text:'B'}]}}, {id:'r',type:'resultNode'}];
  const fallback = prepareGeneratedGraph(nodes, [{source:'q',target:'r'}], [], '');
  expect(fallback.validation.isValid).toBe(true);
  expect(fallback.edges.filter(e => e.source === 'q')).toHaveLength(1);
  const partial = prepareGeneratedGraph(nodes, [{source:'q',target:'r',sourceHandle:'a'}], [], '');
  expect(partial.validation.isValid).toBe(false);
  expect(partial.edges.filter(e => e.source === 'q')).toHaveLength(1);
});

it('does not collide with a generated ending and rejects truly ambiguous input ids', () => {
  const graph = prepareGeneratedGraph([{id:'result-good',type:'infoNode'}], [], [], '');
  expect(graph.validation.isValid).toBe(true);
  expect(new Set(graph.nodes.map(n => n.id)).size).toBe(3);
  expect(() => prepareGeneratedGraph([{id:'a'},{id:'a'}],[],[], '')).toThrow(/повторяются/);
});

it('preserves an explicitly authored reward without stacking the automatic score', () => {
  const output = prepareGeneratedGraph([{id:'start'},{id:'q',type:'questionNode',data:{question:'Пример',answers:[{id:'a',text:'A',isCorrect:true}]}},{id:'r',type:'resultNode'}],
    [{source:'q',target:'r',sourceHandle:'a',data:{effects:[{variableName:'score',op:'add',value:3}]}}], [], '');
  expect(output.edges.find(edge => edge.source === 'q')?.data?.effects?.filter(e => e.variableName==='score'))
    .toEqual([{variableName:'score',op:'add',value:3}]);
});

it.each([['storytelling_mode'],['difficulty_choice'],['lives_system'],['hint_system'],['secret_branch'],
  ['adaptive_difficulty'],['multiple_endings'],['bonus_branch'],['bonus_branch','multiple_endings'],
  ['secret_branch','lives_system','storytelling_mode','adaptive_difficulty']].map(options => ({options})))(
  'checks the entire generation pipeline for $options', ({options}) => {
    const source = createFallbackQuizData('Планеты','','',6);
    const result = prepareGeneratedGraph(source.nodes,source.edges,options,'Планеты');
    expect(result.validation.issues).toEqual([]);
    expect(result.validation.isValid).toBe(true);
    expect(new Set(result.edges.map(edge => edge.id)).size).toBe(result.edges.length);
  },
);
