import { expect, it } from 'vitest';
import { buildIndexes, nodeById } from '../src/engine/indexing';
import { executeLogic } from '../src/engine/logic';
import { resolveNextNode } from '../src/engine/navigation';
import { getState, resetState } from '../src/engine/state';
import { LOGIC_TYPES } from '../src/engine/constants';
import { createFallbackQuizData, prepareGeneratedGraph, type QuizNode, type QuizEdge } from './generatedQuizGraph';
import { endingScores } from './generatedScores';

function generate(count: number, ...options: string[]) {
  const source = createFallbackQuizData('Планеты', '', '', count);
  return prepareGeneratedGraph(source.nodes, source.edges, options, 'Планеты');
}

// Exercise actual player transitions independently of the score analysis.
function play(graph: { nodes: QuizNode[]; edges: QuizEdge[] }, answers: string[]) {
  resetState();
  buildIndexes(graph);
  let current: string | null = graph.nodes.find(node => node.type === 'startNode')!.id;
  const visited: string[] = [];
  for (let i = 0; i < 150 && current; i++) {
    const node = nodeById[current];
    visited.push(current);
    if (node.type === 'resultNode') return {id:current, visited, ...getState()};
    if (LOGIC_TYPES.some(type => type === node.type)) {
      current = executeLogic(node, resolveNextNode);
    } else {
      const question = ['questionNode','multipleChoiceNode','textInputNode'].includes(node.type);
      current = resolveNextNode(node.id, question ? answers.shift() ?? 'correct' : null);
    }
  }
  throw new Error('No result after ' + visited.join(' → '));
}

it.each([5, 6, 7, 8, 9, 10])('uses attainable score bands for %i questions and keeps every ending playable', count => {
  const graph = generate(count, 'bonus_branch', 'multiple_endings');
  expect(graph.validation.issues).toEqual([]);
  const finals = new Set(graph.nodes.filter(n => n.type === 'resultNode').map(n => n.id));
  expect(finals.size).toBeGreaterThanOrEqual(4);
  const reached = new Set<string>();
  for (let correct = 0; correct <= count; correct++) {
    const answers = Array.from({length:count}, (_, i) => i < correct ? 'correct' :
      (i+1) % 4 === 0 || (i+1) % 5 === 0 ? 'incorrect' : 'wrong');
    const result = play(graph, answers);
    expect(result.score).toEqual(10 * correct);
    expect(result.achievements.includes('Бонус открыт')).toBe(correct / count >= 0.8);
    reached.add(result.id);
  }
  expect(reached).toEqual(finals);
  expect(play(graph, []).id).toBe('fallback-result-good');
});

it('stops immediately on the third error, including a partial answer and a legacy multiple choice', () => {
  const graph = generate(6, 'lives_system', 'bonus_branch', 'multiple_endings');
  expect(graph.validation.isValid).toBe(true);
  const failure = play(graph, ['wrong', 'partial', 'correct', 'incorrect']);
  expect(failure.id).toBe('ai-lives-empty-result');
  expect(failure.variables.lives).toBe(0);
  expect(failure.score).toBe(14);
  expect(failure.visited).not.toContain('fallback-q-5');
  expect(play(graph, ['wrong', 'wrong']).variables.lives).toBe(1);
  expect(play(graph, []).variables.lives).toBe(3);
  expect(play(graph, ['correct','correct','wrong','incorrect','incorrect']).id).toBe(failure.id);
});

it('respects existing score blocks, direct jumps, and every incoming edge of one result', () => {
  const nodes = [
    {id:'start'}, {id:'pick',type:'questionNode',data:{question:'Ответ?',answers:[
      {id:'a',text:'A',isCorrect:true},{id:'b',text:'B'},{id:'c',text:'C'},
    ]}}, {id:'points',type:'scoreNode',data:{operation:'add',value:7}},
    {id:'jump',type:'goToNode',data:{targetNodeId:'end'}},{id:'end',type:'resultNode'},
  ];
  const edges = [
    {source:'pick',sourceHandle:'a',target:'points'}, {source:'points',target:'jump'},
    {source:'pick',sourceHandle:'b',target:'end',data:{effects:[{variableName:'score',op:'set',value:6}]}},
    {source:'pick',sourceHandle:'c',target:'end'},
  ];
  const graph = prepareGeneratedGraph(nodes, edges, ['bonus_branch','multiple_endings'], '');
  expect(graph.validation.isValid).toBe(true);
  const runs = ['a','b','c'].map(answer => play(graph,[answer]));
  expect(runs.map(run => run.score)).toEqual([7,6,0]);
  expect(runs.map(run => run.achievements.length)).toEqual([1,1,0]);
  expect(new Set(runs.map(run => run.id)).size).toBe(3);
  expect(graph.nodes.filter(node => node.type === 'resultNode')).toHaveLength(3);
});

it('deducts only once when a variable block already spends the last life', () => {
  const nodes = [
    {id:'start'}, {id:'l',type:'variableNode',data:{variableName:'lives',operation:'set',value:1}},
    {id:'q',type:'questionNode',data:{question:'Выбор?',correctAnswer:'a',answers:[{id:'a',text:'Да'},{id:'b',text:'Нет'}]}},
    {id:'lost',type:'variableNode',data:{variableName:'lives',operation:'subtract',value:1}},
    {id:'end',type:'resultNode'},
  ];
  const graph = prepareGeneratedGraph(nodes, [
    {source:'l',target:'q'},{source:'q',sourceHandle:'b',target:'lost'},
    {source:'q',sourceHandle:'a',target:'end'},{source:'lost',target:'end'},
  ], ['lives_system'], '');
  expect(graph.validation.isValid).toBe(true);
  expect(play(graph,['b'])).toMatchObject({id:'ai-lives-empty-result',variables:{lives:0}});
  expect(play(graph,['a'])).toMatchObject({id:'end',score:10,variables:{lives:1}});
});

it('handles counted multiple choice, keeps an authored partial reward, and excludes ungraded choices', () => {
  const source = createFallbackQuizData('Тема', '', '', 5);
  const edges = source.edges.filter(edge => edge.source !== 'fallback-q-4');
  for (const n of [0, 1, 2]) edges.push({
    id:'count-' + n, source:'fallback-q-4', target:'fallback-feedback-4', sourceHandle:'correct-' + n,
    data:n === 1 ? {effects:[{variableName:'score',op:'add',value:4}]} : undefined,
  });
  const graph = prepareGeneratedGraph(source.nodes, edges, ['difficulty_choice','lives_system'], '');
  expect(graph.validation.isValid).toBe(true);
  const run = (count:string) => play(graph,['medium','correct','correct','correct',count]);
  expect(run('correct-2')).toMatchObject({score:50,variables:{lives:3}});
  expect(run('correct-1')).toMatchObject({score:44,variables:{lives:2}});
  expect(run('correct-0')).toMatchObject({score:40,variables:{lives:2}});
});

it('does not invent score thresholds in an ungraded quiz or for a runtime formula', () => {
  const plain = prepareGeneratedGraph([{id:'start'},{id:'end',type:'resultNode'}],[],['bonus_branch','multiple_endings'],'');
  expect(plain.nodes).toHaveLength(2);
  const graph = generate(5);
  const intro = graph.nodes.find(node => node.id === 'fallback-intro')!;
  intro.type = 'formulaNode';
  expect(endingScores(graph.nodes, graph.edges).size).toBe(0);
});

it('only spends hints when showing one and checks the last life before showing a hint', () => {
  const graph = generate(6, 'hint_system');
  const missed = play(graph, ['wrong','partial','wrong','incorrect','incorrect','wrong']);
  expect(missed.variables.hints).toBe(0);
  expect(missed.visited.filter(id => id.startsWith('ai-hint-card'))).toHaveLength(3);
  expect(play(graph, []).variables.hints).toBe(3);
  const limited = play(generate(6,'lives_system','hint_system'), ['wrong','partial','wrong']);
  expect(limited).toMatchObject({id:'ai-lives-empty-result', variables:{hints:1,lives:0}});
  expect(limited.visited.filter(id => id.startsWith('ai-hint-card'))).toHaveLength(2);
});

it('offers recall after three successes, restores the original choices on a miss and grades only once', () => {
  const graph = generate(6, 'adaptive_difficulty','hint_system','lives_system');
  const strong = play(graph, []);
  expect(strong.visited.filter(id => id.startsWith('ai-adaptive-recall-'))).toHaveLength(2);
  expect(strong.visited).not.toContain('fallback-q-4');
  expect(strong).toMatchObject({score:60,variables:{lives:3,hints:3,streak:6}});
  const developing = play(graph,['correct','wrong','correct','correct','incorrect','wrong']);
  expect(developing.visited.some(id => id.startsWith('ai-adaptive-recall-'))).toBe(false);
  expect(developing.visited).toContain('fallback-q-4');
  const retry = play(graph,['correct','correct','correct','incorrect','correct']);
  expect(retry.visited).toContain('fallback-q-4');
  expect(retry).toMatchObject({score:60,variables:{lives:3,hints:3,streak:6}});
});

it('reapplying all mechanics preserves the generated choices, conditions and rewards', () => {
  const options = ['adaptive_difficulty','difficulty_choice','storytelling_mode','bonus_branch',
    'multiple_endings','hint_system','lives_system','secret_branch'];
  const graph = generate(8, ...options);
  const second = prepareGeneratedGraph(graph.nodes,graph.edges,options,'Планеты');
  expect(graph.validation.issues).toEqual([]);
  expect(second.validation.issues).toEqual([]);
  expect(second.nodes.map(n => n.id)).toEqual(graph.nodes.map(n => n.id));
  expect(second.edges).toEqual(graph.edges);
  const strong = play(second,['medium']);
  expect(strong.achievements).toContain('Бонус открыт');
  expect(strong).toMatchObject({score:80, variables:{streak:8, hints:3, lives:3}});
  expect(play(second,['medium','secret_answer'])).toMatchObject({id:'ai-secret-result', variables:{hints:3, lives:3}});
});

it('does not replace an author-defined secret_answer, a start effect or an explicit default', () => {
  const graph = prepareGeneratedGraph([
    {id:'start'}, {id:'quiz',type:'questionNode',data:{question:'Выбор',answers:[
      {id:'secret_answer',text:'А',isCorrect:true}, {id:'no',text:'Б'},
    ]}}, {id:'end',type:'resultNode'},
  ], [
    {id:'start-edge',source:'start',target:'quiz',data:{effects:[{variableName:'hints',op:'set',value:1}]}},
    {id:'yes',source:'quiz',sourceHandle:'secret_answer',target:'end',data:{effects:[{variableName:'score',op:'add',value:7}]}},
    {id:'rest',source:'quiz',target:'end',data:{effects:[{variableName:'route',op:'set',value:'authored'}]}},
  ], ['secret_branch','hint_system'], 'Тема');
  expect(graph.validation.isValid).toBe(true);
  expect(graph.edges.find(e => e.id === 'rest')).toMatchObject({source:'quiz',sourceHandle:null});
  expect(play(graph,['secret_answer'])).toMatchObject({id:'end',score:7,variables:{hints:1}});
  expect(play(graph,['no'])).toMatchObject({id:'end',score:0,variables:{route:'authored',hints:0}});
});
