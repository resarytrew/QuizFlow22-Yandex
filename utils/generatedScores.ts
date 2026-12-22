import { applyBranchEffects, evaluateCondition, nextScore } from '../src/engine/branchRules.js';
import { nodeOutputs } from './editorValidation';
import type { QuizEdge, QuizNode } from './generatedQuizGraph';

type Run = { id: string; score: number; variables: Record<string, string | number | boolean> };

// Determine actual score bands before adding optional mechanics. Enumerate
// states rather than paths, merging equivalent scores and condition variables.
// If a graph needs runtime input or exceeds the budget, keep the original
// routes instead of guessing thresholds from the number of questions.
export function endingScores(
  nodes: QuizNode[], edges: QuizEdge[], afterStreak?: Set<string>,
): Map<string, number[]> {
  const start = nodes.find(node => node.type === 'startNode');
  const runs: Run[] = start ? [{id: start.id, score: 0, variables: {}}] : [];
  const byId = new Map(nodes.map(node => [node.id, node]));
  const ports = new Map<string, Map<string, QuizEdge>>();
  for (const edge of edges) {
    const from = ports.get(edge.source) ?? new Map<string, QuizEdge>();
    from.set(edge.sourceHandle || 'default', edge);
    ports.set(edge.source, from);
  }
  const variables = [...new Set(nodes.flatMap(node =>
    node.type === 'conditionNode' && typeof node.data.variable === 'string' && node.data.variable !== 'score'
      ? [node.data.variable] : []))];
  if (afterStreak && !variables.includes('streak')) variables.push('streak');
  const seen = new Set<string>();
  const scores = new Map<string, Set<number>>();
  const routes = new Map<string, QuizEdge[]>();
  for (const run of runs) {
    if (runs.length > 20000) return new Map();
    const node = byId.get(run.id);
    if (!node) continue;
    const key = JSON.stringify([run.id, run.score, ...variables.map(name => run.variables[name])]);
    if (seen.has(key)) continue;
    seen.add(key);
    const { id, type, data } = node;
    if (afterStreak && Number(run.variables.streak) >= 3) afterStreak.add(id);
    if (type === 'resultNode') {
      const points = scores.get(id) ?? new Set<number>();
      points.add(run.score);
      scores.set(id, points);
      continue;
    }
    if (type === 'goToNode' && typeof data.targetNodeId === 'string') {
      runs.push({ ...run, id: data.targetNodeId });
      continue;
    }
    if (type === 'groupNode' || type === 'formulaNode' || type === 'allocatorNode' ||
        type === 'collectInfoNode' || (type === 'progressionNode' && (ports.get(id)?.size ?? 0) > 1)) return new Map();
    if (type === 'scoreNode') {
      run.score = nextScore(run.score, String(data.operation ?? 'set'), data.value);
    }
    if (type === 'variableNode') {
      const variableName = data.variableName;
      const op = data.operation ?? 'set';
      if (typeof variableName !== 'string' || variableName === 'score' ||
          (op !== 'set' && op !== 'add' && op !== 'subtract') ||
          (typeof data.value !== 'string' && typeof data.value !== 'number')) return new Map();
      const value = data.value;
      applyBranchEffects({source:id, target:id, data:{effects:[{variableName, op, value}]}}, run);
    }
    const from = ports.get(id);
    if (!from) continue;
    let next = routes.get(id);
    if (!next) {
      const handles = type === 'conditionNode'
        ? [evaluateCondition(data, run) ? 'true' : 'false']
        : nodeOutputs(node, [...from.keys()]).map(output => output.id);
      next = [...new Set(handles.map(handle => from.get(handle) ?? from.get('default')).filter(
        (edge): edge is QuizEdge => edge !== undefined,
      ))];
      if (type !== 'conditionNode') routes.set(id, next);
    }
    for (const edge of next) {
      const branch = {id:edge.target, score:run.score, variables:{...run.variables}};
      applyBranchEffects(edge, branch);
      runs.push(branch);
    }
  }
  return new Map([...scores].map(([id, points]) => [id, [...points].sort((a,b) => a - b)]));
}
