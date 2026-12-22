import { nodeOutputs, validateEditorGraph } from './editorValidation';
import { readAnswers } from './quizAnswers';
import { endingScores } from './generatedScores';

const MIN_NODE_X = 100;
const MAX_NODE_X = 1200;
const DEFAULT_NODE_Y_STEP = 150;
const START_NODE_Y_OFFSET = 150;

const START_NODE = {
  id: 'start',
  type: 'startNode',
  position: { x: 400, y: 50 },
  data: { label: 'Start' },
};

export interface QuizNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
  _originalId?: string;
}

export interface QuizEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  data?: {
    effects?: Array<{
      variableName: string;
      op: 'set' | 'add' | 'subtract';
      value: string | number;
    }>;
  };
}

// Graph Utilities
// ============================================================================

export const clamp = (n: number, min: number, max: number): number => Math.max(min, Math.min(max, n));

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const indexedTextFromRecord = (record: Record<string, unknown>): string | null => {
  const numericKeys = Object.keys(record)
    .filter(key => /^\d+$/.test(key))
    .sort((a, b) => Number(a) - Number(b));
  if (!numericKeys.length) return null;
  return numericKeys.map(key => String(record[key] ?? '')).join('').trim() || null;
};

const extractDataText = (data: unknown): string | null => {
  if (typeof data === 'string') return data.trim() || null;
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    return indexedTextFromRecord(data as Record<string, unknown>);
  }
  return null;
};

const parseInlineAnswers = (text: string): { question: string; answers: Array<{ id: string; text: string }> } | null => {
  const matches = [...text.matchAll(/(?:^|[\s;])([A-HА-З])\)\s*([^;]+)/g)];
  if (matches.length < 2) return null;

  const firstOptionIndex = matches[0].index ?? -1;
  const question = firstOptionIndex > 0
    ? text.slice(0, firstOptionIndex).replace(/[:;,\s-]+$/, '').trim()
    : text.trim();
  const answers = matches.map((match, index) => ({
    id: String(index + 1),
    text: String(match[2] ?? '').trim(),
  })).filter(answer => answer.text);

  return answers.length >= 2 ? { question: question || text, answers } : null;
};

const coerceNodeData = (type: string, rawData: unknown): Record<string, unknown> => {
  const rawObject = rawData && typeof rawData === 'object' && !Array.isArray(rawData)
    ? rawData as Record<string, unknown>
    : null;
  const text = extractDataText(rawData);

  if (!text) {
    return rawObject ? { ...rawObject } : {};
  }

  const withoutIndexedChars = rawObject
    ? Object.fromEntries(Object.entries(rawObject).filter(([key]) => !/^\d+$/.test(key)))
    : {};
  const parsedQuestion = parseInlineAnswers(text);

  if (type === 'startNode') {
    return { ...withoutIndexedChars, label: withoutIndexedChars.label ?? text };
  }

  if (type === 'resultNode') {
    return {
      ...withoutIndexedChars,
      label: withoutIndexedChars.label ?? 'Результат',
      title: withoutIndexedChars.title ?? text,
      description: withoutIndexedChars.description ?? text,
      showScore: withoutIndexedChars.showScore ?? true,
    };
  }

  if (type === 'infoNode' || type === 'dialogueNode' || type === 'feedbackNode' || type === 'achievementNode') {
    return {
      ...withoutIndexedChars,
      label: withoutIndexedChars.label ?? text,
      title: withoutIndexedChars.title ?? text.replace(/\?$/, ''),
      description: withoutIndexedChars.description ?? text,
      message: withoutIndexedChars.message ?? (type === 'feedbackNode' ? text : undefined),
    };
  }

  if ((type === 'questionNode' || type === 'multipleChoiceNode') && parsedQuestion) {
    return {
      ...withoutIndexedChars,
      label: withoutIndexedChars.label ?? parsedQuestion.question,
      question: withoutIndexedChars.question ?? parsedQuestion.question,
      answers: withoutIndexedChars.answers ?? parsedQuestion.answers,
      ...(type === 'multipleChoiceNode' && !withoutIndexedChars.correctOptions
        ? { correctOptions: [parsedQuestion.answers[0]?.id].filter(Boolean), minSelections: 1, maxSelections: 1 }
        : {}),
    };
  }

  if (type === 'textInputNode') {
    return {
      ...withoutIndexedChars,
      label: withoutIndexedChars.label ?? text,
      question: withoutIndexedChars.question ?? text,
      keyword: withoutIndexedChars.keyword ?? '',
    };
  }

  return {
    ...withoutIndexedChars,
    label: withoutIndexedChars.label ?? text,
    title: withoutIndexedChars.title ?? text,
  };
};

const identifier = (value: unknown): string | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return typeof value === 'string' && value.trim() ? value : undefined;
};

function reserveId(ids: Set<string>, base: string): string {
  let candidate = base;
  let suffix = 2;
  while (ids.has(candidate)) candidate = base + '-' + suffix++;
  ids.add(candidate);
  return candidate;
}

function uniqueEdges(edges: QuizEdge[]): QuizEdge[] {
  const ids = new Set<string>();
  return edges.map(edge => ({ ...edge, id: reserveId(ids, edge.id) }));
}

export const normalizeNodes = (rawNodes: unknown[]): QuizNode[] => {
  const ids = new Set<string>();
  const remap = new Map<string, string>();
  const nodes = rawNodes.map((node: unknown, index: number): QuizNode => {
    const n = isRecord(node) ? node : {};
    const originalId = identifier(n.id) ?? 'node-' + index;
    const base = originalId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const id = reserveId(ids, base);
    if (!remap.has(originalId)) remap.set(originalId, id);

    let type = identifier(n.type) ?? (originalId === 'start' ? 'startNode' : 'infoNode');
    const rawText = extractDataText(n.data);
    if (type === 'multipleChoiceNode' && rawText && /^[A-HА-З]\)/.test(rawText.trim()) && !parseInlineAnswers(rawText)) {
      type = 'infoNode';
    }
    const pos = isRecord(n.position) ? n.position : {};
    const data = coerceNodeData(type, n.data);
    if (Array.isArray(data.answers)) {
      data.answers = data.answers.map((answer, i) => {
        const row = isRecord(answer) ? answer : {};
        return { ...row, id: identifier(row.id) ?? String(i + 1),
          text: typeof answer === 'string' ? answer : typeof row.text === 'string' ? row.text : '' };
      });
    }
    if (Array.isArray(data.correctOptions)) data.correctOptions = data.correctOptions.map(String);
    if (identifier(data.correctAnswer)) data.correctAnswer = String(data.correctAnswer);
    return {
      id, type,
      position: {
        x: clamp(typeof pos.x === 'number' && Number.isFinite(pos.x) ? pos.x : 400, MIN_NODE_X, MAX_NODE_X),
        y: typeof pos.y === 'number' && Number.isFinite(pos.y) ? pos.y : 100 + index * DEFAULT_NODE_Y_STEP,
      },
      data: { label: type, ...data },
      _originalId: originalId,
    };
  });
  for (const { data } of nodes) {
    for (const field of ['parentId', 'targetNodeId']) {
      const ref = identifier(data[field]);
      if (ref) data[field] = remap.get(ref) ?? ref;
    }
  }
  return nodes;
};

export const normalizeEdges = (rawEdges: unknown[], nodes: QuizNode[]): QuizEdge[] => {
  const nodeIds = new Set(nodes.map(n => n.id));
  const originalToNormalized = new Map<string, string>();

  nodes.forEach(n => {
    if (n._originalId && !originalToNormalized.has(n._originalId)) {
      originalToNormalized.set(n._originalId, n.id);
    }
  });

  const edges: QuizEdge[] = [];
  const seenEdges = new Set<string>();

  (Array.isArray(rawEdges) ? rawEdges : []).forEach((e, index) => {
    if (!isRecord(e)) return;
    const sourceId = identifier(e.source);
    const targetId = identifier(e.target);
    if (!sourceId || !targetId) return;
    const source = originalToNormalized.get(sourceId) || sourceId;
    const target = originalToNormalized.get(targetId) || targetId;

    if (!nodeIds.has(source) || !nodeIds.has(target)) return;
    if (source === target) return;

    const handle = identifier(e.sourceHandle);
    const sourceHandle = !handle || handle === 'default' ? null : handle;
    const edgeKey = `${source}->${target}:${sourceHandle || ''}`;
    if (seenEdges.has(edgeKey)) return;
    seenEdges.add(edgeKey);

    edges.push({
      id: identifier(e.id) ?? `edge-${index}-${source}-${target}`,
      source,
      target,
      sourceHandle,
      data: isRecord(e.data) ? {
        ...e.data,
        effects: Array.isArray(e.data.effects) ? e.data.effects.filter((item): item is NonNullable<NonNullable<QuizEdge['data']>['effects']>[number] =>
          isRecord(item) && typeof item.variableName === 'string' &&
          ['set','add','subtract'].includes(String(item.op)) &&
          (typeof item.value === 'number' || typeof item.value === 'string')) : undefined,
      } : undefined,
    });
  });

  return uniqueEdges(edges);
};

const ensureStartNode = (nodes: QuizNode[]): QuizNode[] => {
  const hasStart = nodes.some(n => n.type === 'startNode');
  if (hasStart) return nodes;

  return [
    { ...START_NODE, id: uniqueNodeId(nodes, START_NODE.id) },
    ...nodes.map(n => ({
      ...n,
      position: { x: n.position.x, y: n.position.y + START_NODE_Y_OFFSET }
    }))
  ];
};

function ensureResultNodes(nodes: QuizNode[]): QuizNode[] {
  if (nodes.some(node => node.type === 'resultNode')) return nodes;
  const y = maxNodeY(nodes) + 200;
  return [...nodes, makeNode(nodes, 'result-good', 'resultNode', {x: 400, y}, {
    title: 'Квиз завершён', description: 'Вы прошли квиз.', showScore: true,
  })];
}

const ensureStartEdge = (nodes: QuizNode[], edges: QuizEdge[]): QuizEdge[] => {
  const startNode = nodes.find(n => n.type === 'startNode');
  if (!startNode) return edges;

  const hasStartEdge = edges.some(e => e.source === startNode.id);
  if (hasStartEdge) return edges;

  const firstContent = nodes.find(n => n.id !== startNode.id && n.type !== 'resultNode')
    ?? nodes.find(n => n.type === 'resultNode');
  if (!firstContent) return edges;

  return [{
    id: 'edge-start-first',
    source: startNode.id,
    target: firstContent.id,
    sourceHandle: null
  }, ...edges];
};

// Complete a linear outline only at empty outputs. A second default edge
// does not connect a detached branch in the player, which uses the first one.
function connectLinearSteps(nodes: QuizNode[], edges: QuizEdge[]): QuizEdge[] {
  const occupied = new Set(edges.map(edge => edge.source));
  const sorted = nodes.filter(node => node.type !== 'startNode')
    .sort((a,b) => Number(a.type === 'resultNode') - Number(b.type === 'resultNode') || a.position.y - b.position.y);
  const result = [...edges];
  const branched = ['questionNode', 'multipleChoiceNode', 'matchingNode', 'timelineNode',
    'textInputNode', 'conditionNode', 'resultNode', 'goToNode', 'groupNode'];
  for (const [index, node] of sorted.entries()) {
    if (occupied.has(node.id) || branched.includes(node.type)) continue;
    const next = sorted[index + 1];
    if (next) result.push(makeEdge('auto-edge-' + node.id, node.id, next.id));
  }
  return result;
}

const addMissingAnswerEdges = (nodes: QuizNode[], edges: QuizEdge[]): QuizEdge[] => {
  const existingEdges = new Set(edges.map(e => `${e.source}:${e.sourceHandle || 'default'}`));
  const newEdges = [...edges];
  const sortedNodes = [...nodes].sort((a, b) => a.position.y - b.position.y);

  nodes.forEach((node) => {
    if (node.type !== 'questionNode' || edges.some(edge => edge.source === node.id)) return;

    const answers = node.data?.answers as Array<{ id: string }> | undefined;
    if (!Array.isArray(answers) || answers.length === 0) return;

    const currentY = node.position.y;
    const nextNodes = sortedNodes.filter(n => n.position.y > currentY && n.id !== node.id && n.type !== 'startNode');

    answers.forEach((answer, idx) => {
      const edgeKey = `${node.id}:${answer.id}`;
      if (existingEdges.has(edgeKey)) return;

      const targetNode = nextNodes[idx] || nextNodes[0];
      if (!targetNode) return;

      newEdges.push({
        id: `ans-edge-${node.id}-${answer.id}`,
        source: node.id,
        target: targetNode.id,
        sourceHandle: answer.id
      });
      existingEdges.add(edgeKey);
    });
  });

  return newEdges;
};

const addMissingOutcomeEdges = (nodes: QuizNode[], edges: QuizEdge[]): QuizEdge[] => {
  const outcomeTypes = new Set(['multipleChoiceNode', 'textInputNode', 'matchingNode', 'timelineNode']);
  const resultNodes = nodes.filter(n => n.type === 'resultNode');
  const sortedNodes = [...nodes].sort((a, b) => a.position.y - b.position.y);
  const existingEdges = new Set(edges.map(e => `${e.source}:${e.sourceHandle || 'default'}`));
  const newEdges = [...edges];

  nodes.forEach((node) => {
    if (!outcomeTypes.has(node.type) || edges.some(edge => edge.source === node.id)) return;

    const currentY = node.position.y;
    const nextNodes = sortedNodes.filter(n => n.position.y > currentY && n.id !== node.id && n.type !== 'startNode');
    const successTarget = nextNodes.find(n => n.type !== 'resultNode') ?? resultNodes[0] ?? nextNodes[0];
    const failureTarget = nextNodes.find(n => n.type === 'feedbackNode') ?? resultNodes[1] ?? resultNodes[0] ?? successTarget;

    if (node.type === 'multipleChoiceNode' && (!Array.isArray(node.data.correctOptions) || !node.data.correctOptions.length)) {
      if (successTarget) newEdges.push(makeEdge('outcome-edge-' + node.id, node.id, successTarget.id, 'next'));
      return;
    }
    ([
      ['correct', successTarget],
      ['incorrect', failureTarget],
    ] as const).forEach(([handle, target]) => {
      const edgeKey = `${node.id}:${handle}`;
      if (existingEdges.has(edgeKey) || !target) return;

      newEdges.push({
        id: `outcome-edge-${node.id}-${handle}`,
        source: node.id,
        target: target.id,
        sourceHandle: handle,
      });
      existingEdges.add(edgeKey);
    });
  });

  return newEdges;
};

const normalizeNodeSemantics = (nodes: QuizNode[], edges: QuizEdge[]): QuizNode[] => {
  return nodes.map((node) => {
    if (node.type === 'questionNode' && Array.isArray(node.data?.answers)) {
      const correctAnswers = node.data.answers.filter((answer) => isRecord(answer) && answer.isCorrect === true);
      const answerIds = new Set(readAnswers(node.data).map(answer => answer.id));
      const authoredPorts = edges.some(edge => edge.source === node.id && edge.sourceHandle && answerIds.has(edge.sourceHandle));
      if (correctAnswers.length > 1 && !authoredPorts) {
        return {
          ...node,
          type: 'multipleChoiceNode',
          data: {
            ...node.data,
            correctOptions: correctAnswers.map((answer) => String(answer.id)),
            minSelections: correctAnswers.length,
            maxSelections: correctAnswers.length,
          },
        };
      }
    }

    if (node.type === 'matchingNode' && Array.isArray(node.data?.correctPairs)) {
      const normalizedPairs = node.data.correctPairs
        .map((pair) => {
          if (isRecord(pair) && pair.leftId && pair.rightId) return pair;
          if (typeof pair === 'string') {
            const [leftId, rightId] = pair.split(/[:|>\-]/).map(part => part.trim()).filter(Boolean);
            if (leftId && rightId) return { leftId, rightId };
          }
          return null;
        })
        .filter(Boolean);

      return {
        ...node,
        data: {
          ...node.data,
          correctPairs: normalizedPairs,
        },
      };
    }

    return node;
  });
};

// Only graded outcomes affect a streak or cost a life. A handle named
// "incorrect" on an ungraded survey or a difficulty selector is just an ID.
function grade(node: QuizNode | undefined, handle?: string | null): boolean | undefined {
  if (!node || !handle) return undefined;
  if (node.type === 'questionNode') {
    const answers = readAnswers(node.data);
    const chosen = answers.find(answer => answer.id === handle);
    if (!chosen) return undefined;
    if (answers.some(answer => answer.isCorrect === true)) return chosen.isCorrect === true;
    if (answers.some(answer => answer.id === node.data.correctAnswer)) return chosen.id === node.data.correctAnswer;
    return undefined;
  }
  if (node.type === 'multipleChoiceNode') {
    const options = node.data.correctOptions;
    if (!Array.isArray(options) || !options.length) return undefined;
    if (/^correct-\d+$/.test(handle)) return handle === 'correct-' + options.length;
  } else if (!['textInputNode','matchingNode','timelineNode'].includes(node.type)) {
    return undefined;
  }
  return handle === 'correct' ? true : handle === 'incorrect' ? false : undefined;
}

// A fallback can serve several answers. Preserve its identifier, effects and
// catch-all behaviour. Only the correct exceptions need dedicated edges.
function assessmentRoutes(nodes: QuizNode[], edges: QuizEdge[]) {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const handles = new Map<string, string[]>();
  for (const edge of edges) {
    const ports = handles.get(edge.source) ?? [];
    if (edge.sourceHandle) ports.push(edge.sourceHandle);
    handles.set(edge.source, ports);
  }
  const defaults = new Map<string, Array<{id:string; correct:boolean}>>();
  for (const edge of edges) {
    const node = byId.get(edge.source);
    if (edge.sourceHandle || !node) continue;
    const ports = handles.get(node.id) ?? [];
    const outputs = nodeOutputs(node, ports).flatMap(({id}) => {
      const correct = grade(node, id);
      return ports.includes(id) || correct === undefined ? [] : [{id, correct}];
    });
    if (outputs.length) defaults.set(node.id, outputs);
  }
  function outcome(edge: QuizEdge) {
    // An optional unassisted attempt offers the original choices if missed.
    // It and the secret detour must not be graded again on re-import.
    if (edge.source.startsWith('ai-adaptive-recall-') || edge.target.startsWith('ai-secret-gate')) return;
    if (edge.sourceHandle) return grade(byId.get(edge.source), edge.sourceHandle);
    const outputs = defaults.get(edge.source);
    if (outputs) return outputs.every(o => o.correct);
  }
  return {byId, defaults, outcome};
}

function addAssessmentEdgeEffects(nodes: QuizNode[], edges: QuizEdge[]): QuizEdge[] {
  const {byId, defaults, outcome} = assessmentRoutes(nodes, edges);
  const routes = edges.flatMap(edge => {
    const outputs = !edge.sourceHandle && defaults.get(edge.source);
    if (!outputs || outputs.every(o => o.correct)) return [edge];
    return [edge, ...outputs.filter(o => o.correct).map(o => ({
      ...edge, id:edge.id + '-' + o.id, sourceHandle:o.id,
    }))];
  });
  return routes.map(edge => {
    const correct = outcome(edge);
    if (correct === undefined) return edge;
    const target = byId.get(edge.target);
    const reward = correct && target?.type !== 'scoreNode'
      ? addEdgeEffect(edge, {variableName:'score', op:'add', value:10}) : edge;
    return addEdgeEffect(reward, {variableName:'streak', op:correct ? 'add' : 'set', value:correct ? 1 : 0});
  });
}

const uniqueNodeId = (nodes: QuizNode[], base: string): string => {
  return reserveId(new Set(nodes.map(n => n.id)), base);
};

const maxNodeY = (nodes: QuizNode[]): number => Math.max(50, ...nodes.map(n => n.position.y));

const makeNode = (
  nodes: QuizNode[],
  baseId: string,
  type: string,
  position: { x: number; y: number },
  data: Record<string, unknown>,
): QuizNode => ({
  id: uniqueNodeId(nodes, baseId),
  type,
  position,
  data: { label: data.label ?? data.title ?? type, ...data },
});

const makeEdge = (
  id: string,
  source: string,
  target: string,
  sourceHandle: string | null = null,
  data?: QuizEdge['data'],
): QuizEdge => ({ id, source, target, sourceHandle, ...(data ? { data } : {}) });

const findStartNode = (nodes: QuizNode[]): QuizNode | undefined =>
  nodes.find(n => n.type === 'startNode');

const insertChainAfterStart = (
  nodes: QuizNode[],
  edges: QuizEdge[],
  chain: QuizNode[],
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  if (!chain.length) return { nodes, edges };

  const startNode = findStartNode(nodes);
  if (!startNode) return { nodes: [...nodes, ...chain], edges };

  const startEdgeIndex = edges.findIndex(e => e.source === startNode.id && (e.sourceHandle ?? null) === null);
  const originalStartEdge = startEdgeIndex >= 0 ? edges[startEdgeIndex] : null;
  const fallbackTarget = nodes.find(n => n.id !== startNode.id && n.type !== 'resultNode')?.id ?? null;
  const targetAfterChain = originalStartEdge?.target ?? fallbackTarget;
  const nextEdges = startEdgeIndex >= 0
    ? edges.filter((_, index) => index !== startEdgeIndex)
    : [...edges];

  nextEdges.push(originalStartEdge ? {...originalStartEdge, target:chain[0].id}
    : makeEdge(`edge-${startNode.id}-${chain[0].id}`, startNode.id, chain[0].id));
  chain.slice(0, -1).forEach((node, index) => {
    nextEdges.push(makeEdge(`edge-${node.id}-${chain[index + 1].id}`, node.id, chain[index + 1].id));
  });
  if (targetAfterChain && targetAfterChain !== chain[chain.length - 1].id) {
    nextEdges.push(makeEdge(`edge-${chain[chain.length - 1].id}-${targetAfterChain}`, chain[chain.length - 1].id, targetAfterChain));
  }

  return { nodes: [...nodes, ...chain], edges: nextEdges };
};

const ensureVariableInit = (
  nodes: QuizNode[],
  edges: QuizEdge[],
  variableName: string,
  value: string | number,
  label: string,
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  const exists = nodes.some(n => n.type === 'variableNode' && n.data?.variableName === variableName && (n.data.operation ?? 'set') === 'set');
  const start = findStartNode(nodes);
  if (exists || edges.some(e => e.source === start?.id &&
      e.data?.effects?.some(effect => effect.variableName === variableName && effect.op === 'set'))) return { nodes, edges };

  const node = makeNode(nodes, `init-${variableName}`, 'variableNode', { x: 220, y: 120 }, {
    label,
    variableName,
    operation: 'set',
    value,
  });

  return insertChainAfterStart(nodes, edges, [node]);
};

const addEdgeEffect = (
  edge: QuizEdge,
  effect: { variableName: string; op: 'set' | 'add' | 'subtract'; value: string | number },
): QuizEdge => {
  const effects = edge.data?.effects ?? [];
  const hasSame = effects.some(e => e.variableName === effect.variableName);
  if (hasSame) return edge;
  return {
    ...edge,
    data: {
      ...(edge.data ?? {}),
      effects: [...effects, effect],
    },
  };
};

const ensureStoryIntro = (
  nodes: QuizNode[],
  edges: QuizEdge[],
  topic: string,
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  if (nodes.some(n => n.type === 'dialogueNode')) return { nodes, edges };

  const node = makeNode(nodes, 'ai-story-mentor', 'dialogueNode', { x: 420, y: 160 }, {
    label: 'Наставник',
    characterName: 'Наставник',
    characterRole: 'проводник по сценарию',
    mood: 'mysterious',
    dialogueText: `Перед тобой не тест, а маршрут по теме "${topic}". Решения будут менять траекторию, подсказки и финал.`,
    buttonText: 'Начать путь',
  });

  return insertChainAfterStart(nodes, edges, [node]);
};

function hintFor(node: QuizNode, topic: string) {
  for (const value of [node.data.hint, node.data.explanation]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  if (node.type === 'multipleChoiceNode' && Array.isArray(node.data.correctOptions))
    return 'Правильных вариантов в этом вопросе — ' + node.data.correctOptions.length + '. Проверь каждый выбранный вариант отдельно.';
  if (node.type === 'textInputNode') return 'Проверь написание ключевого слова. Вводить предложение целиком не нужно.';
  if (node.type === 'matchingNode') return 'Начни с самой очевидной пары. Затем проверь, какие соответствия ещё возможны.';
  if (node.type === 'timelineNode') return 'Сначала определи первое и последнее события. Затем расположи остальные между ними.';
  return 'Выдели ключевое условие вопроса. Исключи варианты, которые ему противоречат, даже если они связаны с темой «' + topic + '».';
}

function ensureHintSystem(nodes: QuizNode[], edges: QuizEdge[], topic: string) {
  if (nodes.some(n => n.id.startsWith('ai-hint-') ||
      (n.type === 'conditionNode' && n.data.variable === 'hints'))) return {nodes, edges};
  const result = ensureVariableInit(nodes, edges, 'hints', 3, 'Подсказки');
  const {byId, outcome} = assessmentRoutes(result.nodes, result.edges);
  const y = maxNodeY(result.nodes) + 180;
  const added: QuizNode[] = [];
  const links: QuizEdge[] = [];
  const routes = new Map<string, string>();
  const updated = result.edges.map(edge => {
    if (outcome(edge) !== false) return edge;
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target) return edge;
    // Keep a dedicated spending block next to the original answer. In
    // particular, a life debit must be checked before offering any feedback.
    if (target.type === 'variableNode' && ['lives','hints'].includes(String(target.data.variableName))) return edge;
    if (target.type === 'conditionNode' && target.data.variable === 'lives') return edge;
    const effects = edge.data?.effects ?? [];
    const authored = effects.filter(effect => effect.variableName === 'hints');
    const cost = authored.length ? Number(authored[0].value) : 1;
    if (authored.length && (authored.length !== 1 || authored[0].op !== 'subtract' || !Number.isFinite(cost) || cost <= 0)) return edge;
    // Move only the authored hint debit behind the balance check.
    const next = authored.length ? {...edge, data:{...edge.data, effects:effects.filter(e => e.variableName !== 'hints')}} : edge;
    const key = JSON.stringify([source.id, target.id, cost]);
    const previous = routes.get(key);
    if (previous) return {...next, target:previous};
    const offset = y + routes.size * 180;
    const gate = makeNode(result.nodes, 'ai-hint-gate-' + routes.size, 'conditionNode', {x:620, y:offset}, {
      label:'Остались подсказки', variable:'hints', operator:'gte', value:cost,
    });
    const card = makeNode(result.nodes, 'ai-hint-card-' + routes.size, 'feedbackNode', {x:900, y:offset}, {
      title:'Подсказка', message:hintFor(source, topic), buttonText:'Продолжить',
    });
    routes.set(key, gate.id);
    added.push(gate, card);
    links.push(
      makeEdge(gate.id + '-show', gate.id, card.id, 'true', {effects:[{variableName:'hints',op:'subtract',value:cost}]}),
      makeEdge(gate.id + '-skip', gate.id, target.id, 'false'),
      makeEdge(card.id + '-continue', card.id, target.id),
    );
    return {...next, target:gate.id};
  });
  return {nodes:[...result.nodes, ...added], edges:[...updated, ...links]};
}

const ensureLivesSystem = (
  nodes: QuizNode[],
  edges: QuizEdge[],
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  if (nodes.some(n => n.id.startsWith('ai-lives-empty'))) return { nodes, edges };
  const result = ensureVariableInit(nodes, edges, 'lives', 3, 'Жизни');
  const {byId, outcome} = assessmentRoutes(result.nodes, result.edges);
  const spendsLife = (n?: QuizNode) => n?.type === 'variableNode' &&
    n.data.variableName === 'lives' && n.data.operation === 'subtract';
  const y = maxNodeY(result.nodes) + 180;
  const empty = makeNode(result.nodes, 'ai-lives-empty-result', 'resultNode', {x:1120, y}, {
    label: 'Жизни закончились', title: 'Жизни закончились',
    description: 'Посмотри разбор ответов и попробуй пройти квиз ещё раз.', showScore: true,
  });
  const gates = new Map<string, QuizNode>();
  const links: QuizEdge[] = [];
  const updated = result.edges.map(edge => {
    const target = byId.get(edge.target);
    // If the author already subtracts a life in the destination, check the
    // outgoing edge of that block, after the subtraction.
    if (spendsLife(target)) return edge;
    const wrong = outcome(edge) === false;
    const next = wrong ? addEdgeEffect(edge, {variableName:'lives',op:'subtract',value:1}) : edge;
    const debited = spendsLife(byId.get(edge.source)) || next.data?.effects?.some(effect =>
      effect.variableName === 'lives' && (effect.op === 'subtract' || Number(effect.value) <= 0));
    if (!debited || (target?.type === 'conditionNode' && target.data.variable === 'lives')) return next;
    let gate = gates.get(edge.target);
    if (!gate) {
      gate = makeNode(result.nodes, 'ai-lives-gate-' + gates.size, 'conditionNode', {x:940, y:y + gates.size * 150}, {
        label: 'Проверка жизней', variable: 'lives', operator: 'lte', value: 0,
      });
      gates.set(edge.target, gate);
      links.push(
        makeEdge(gate.id + '-empty', gate.id, empty.id, 'true'),
        makeEdge(gate.id + '-continue', gate.id, edge.target, 'false'),
      );
    }
    return {...next, target:gate.id};
  });
  return {
    nodes: gates.size ? [...result.nodes, ...gates.values(), empty] : result.nodes,
    edges: [...updated, ...links],
  };
};

const ensureSecretBranch = (
  nodes: QuizNode[],
  edges: QuizEdge[],
  topic: string,
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  if (nodes.some(n => n.id.startsWith('ai-secret-') || n.data?.variable === 'secretKey')) {
    return { nodes, edges };
  }

  let nextNodes = nodes;
  let nextEdges = edges;
  let source = nextNodes.find(n => n.type === 'questionNode' && Array.isArray(n.data?.answers)) as QuizNode | undefined;

  if (!source) {
    const question = makeNode(nextNodes, 'ai-secret-entry-question', 'questionNode', { x: 400, y: 220 }, {
      label: 'Скрытая развилка',
      question: `Какая деталь в теме "${topic}" может открыть дополнительный путь?`,
      answers: [
        { id: 'main_path', text: 'Идти по основному маршруту' },
        { id: 'secret_answer', text: 'Проверить скрытую закономерность' },
      ],
    });
    ({ nodes: nextNodes, edges: nextEdges } = insertChainAfterStart(nextNodes, nextEdges, [question]));
    source = question;
  }

  const secretAnswerId = source.id === 'ai-secret-entry-question' ? 'secret_answer'
    : reserveId(new Set(readAnswers(source.data).map(answer => answer.id)), 'secret_answer');
  const answers = Array.isArray(source.data.answers) ? source.data.answers : [];
  if (!answers.some((answer) => isRecord(answer) && answer.id === secretAnswerId)) {
    const updated = { ...source, data: { ...source.data, answers: [
      ...answers,
      { id: secretAnswerId, text: 'Заметить скрытую закономерность' },
    ] } };
    nextNodes = nextNodes.map(node => node === source ? updated : node);
    source = updated;
  }

  const normalTarget = nextEdges.find(e => e.source === source!.id && e.sourceHandle !== secretAnswerId)?.target
    ?? nextNodes.find(n => n.type !== 'resultNode' && n.id !== source!.id)?.id
    ?? nextNodes.find(n => n.type === 'resultNode')?.id;
  const y = maxNodeY(nextNodes) + 180;
  const gate = makeNode(nextNodes, 'ai-secret-gate', 'conditionNode', { x: 980, y }, {
    label: 'Проверка секретного ключа',
    variable: 'secretKey',
    operator: 'eq',
    value: 'found',
  });
  const dialogue = makeNode([...nextNodes, gate], 'ai-secret-dialogue', 'dialogueNode', { x: 980, y: y + 150 }, {
    label: 'Секретная сцена',
    characterName: 'Хранитель маршрута',
    characterRole: 'секретная ветка',
    mood: 'mysterious',
    dialogueText: `Ты заметил скрытую связь в теме "${topic}". Теперь доступен путь для тех, кто смотрит глубже обычного теста.`,
    buttonText: 'Войти в секретную ветку',
  });
  const info = makeNode([...nextNodes, gate, dialogue], 'ai-secret-insight', 'infoNode', { x: 980, y: y + 300 }, {
    label: 'Секретное объяснение',
    title: 'Скрытая закономерность',
    description: `Этот блок раскрывает дополнительный контекст по теме "${topic}" и связывает разрозненные факты в одну причинно-следственную цепочку.`,
  });
  const achievement = makeNode([...nextNodes, gate, dialogue, info], 'ai-secret-achievement', 'achievementNode', { x: 980, y: y + 450 }, {
    label: 'Достижение',
    title: 'Секретная ветка найдена',
    description: 'Игрок открыл дополнительный маршрут и получил расширенную интерпретацию материала.',
  });
  const result = makeNode([...nextNodes, gate, dialogue, info, achievement], 'ai-secret-result', 'resultNode', { x: 980, y: y + 620 }, {
    label: 'Секретный финал',
    title: 'Секретный финал',
    description: 'Ты прошел не только проверку знаний, но и нашел скрытую логику сценария. Это премиальный маршрут для внимательных.',
    showScore: true,
  });

  nextNodes = [...nextNodes, gate, dialogue, info, achievement, result];
  nextEdges = [...nextEdges];
  nextEdges.push(
    makeEdge(`edge-${source.id}-${gate.id}`, source.id, gate.id, secretAnswerId, {
      effects: [{ variableName: 'secretKey', op: 'set', value: 'found' }],
    }),
    makeEdge(`edge-${gate.id}-${dialogue.id}`, gate.id, dialogue.id, 'true'),
    makeEdge(`edge-${gate.id}-${normalTarget ?? result.id}`, gate.id, normalTarget ?? result.id, 'false'),
    makeEdge(`edge-${dialogue.id}-${info.id}`, dialogue.id, info.id),
    makeEdge(`edge-${info.id}-${achievement.id}`, info.id, achievement.id),
    makeEdge(`edge-${achievement.id}-${result.id}`, achievement.id, result.id),
  );

  return { nodes: nextNodes, edges: nextEdges };
};

// Redirect every entrance to an ending without replacing the incoming
// answers, IDs, effects, or direct jumps. Inserted paths can rejoin it.
function beforeEnding(nodes: QuizNode[], edges: QuizEdge[], target: string, entry: string) {
  return {
    nodes: nodes.map(n => n.type === 'goToNode' && n.data.targetNodeId === target
      ? {...n, data:{...n.data, targetNodeId:entry}} : n),
    edges: edges.map(e => e.target === target ? {...e, target:entry} : e),
  };
}

function scoreFeatures(nodes: QuizNode[], edges: QuizEdge[], selected: Set<string>, topic: string) {
  let graph = {nodes, edges};
  const scores = endingScores(nodes, edges);
  const main = [...scores].filter(([id]) => !/^ai-(lives-empty|secret)-/.test(id));
  const maximum = Math.max(0, ...main.map(([,points]) => points[points.length - 1]));
  if (!maximum) return graph;

  if (selected.has('bonus_branch') && !nodes.some(n => n.id.startsWith('ai-bonus-'))) {
    const threshold = Math.ceil(maximum * 0.8);
    for (const [target, points] of main) {
      if (points[points.length - 1] < threshold) continue;
      const y = maxNodeY(graph.nodes) + 180;
      const gate = makeNode(graph.nodes, 'ai-bonus-score-gate', 'conditionNode', {x:760, y}, {
        label:'Бонусная проверка', variable:'score', operator:'gte', value:threshold,
      });
      const info = makeNode(graph.nodes, 'ai-bonus-insight', 'infoNode', {x:760, y:y + 160}, {
        title:'Бонусная ветка',
        description:`Ты набрал не менее 80% баллов. Проверь себя ещё раз. Какой пример из жизни поможет объяснить тему «${topic}» другу?`,
      });
      const badge = makeNode(graph.nodes, 'ai-bonus-achievement', 'achievementNode', {x:760, y:y + 320}, {
        title:'Бонус открыт', description:'За высокий результат в квизе.',
      });
      graph = beforeEnding(graph.nodes, graph.edges, target, gate.id);
      graph.nodes.push(gate, info, badge);
      graph.edges.push(
        makeEdge(gate.id + '-true', gate.id, info.id, 'true'),
        makeEdge(gate.id + '-false', gate.id, target, 'false'),
        makeEdge(info.id + '-badge', info.id, badge.id),
        makeEdge(badge.id + '-end', badge.id, target),
      );
    }
  }

  // Split a band only between two attainable totals. Keep authored
  // outcomes available even for very short or unevenly weighted quizzes.
  if (selected.has('multiple_endings') && !nodes.some(n => n.id.startsWith('ai-ending-'))) {
    const tiers = [
      {id:'steady', fraction:0.9, title:'Уверенный финал', description:'Ты хорошо знаешь тему. Разбери спорные ответы, чтобы проверить свои выводы.'},
      {id:'learner', fraction:0.65, title:'Учебный финал', description:'Попробуй объяснить разобранные примеры своими словами и повтори квиз.'},
      {id:'retry', fraction:0.35, title:'Маршрут повторения', description:'Вернись к основным понятиям и пройди вопросы ещё раз.'},
    ];
    const bands = new Map(main);
    const needed = Math.max(0, 4 - scores.size);
    for (let i = 0; i < needed; i++) {
      const candidates = [...bands].filter(([, points]) => points.length > 1);
      if (!candidates.length) break;
      const tier = tiers[i];
      // An existing condition may already split a band at the desired
      // percentage. Prefer the next interior boundary over a tiny sliver.
      const desired = tiers.slice(i).map(item => maximum * item.fraction)
        .find(value => candidates.some(([, points]) => points[0] < value && points[points.length - 1] >= value))
        ?? maximum * tier.fraction;
      const distance = (values: number[]) => Math.max(values[0] + 1 - desired, desired - values[values.length - 1], 0);
      candidates.sort((a,b) => distance(a[1]) - distance(b[1]) || b[1].length - a[1].length);
      const [target, points] = candidates[0];
      const threshold = clamp(Math.ceil(desired), points[0] + 1, points[points.length - 1]);
      const y = maxNodeY(graph.nodes) + 180;
      const gate = makeNode(graph.nodes, 'ai-ending-' + tier.id + '-gate', 'conditionNode', {x:500, y}, {
        label:'Финал по баллам', variable:'score', operator:'gte', value:threshold,
      });
      const extra = makeNode(graph.nodes, 'ai-ending-' + tier.id, 'resultNode', {x:760, y:y + 160}, {
        title:tier.title, description:tier.description, showScore:true,
      });
      const keepHigh = points[points.length - 1] === maximum || target.startsWith('ai-ending-');
      const high = keepHigh ? target : extra.id;
      const low = keepHigh ? extra.id : target;
      graph = beforeEnding(graph.nodes, graph.edges, target, gate.id);
      graph.nodes.push(gate, extra);
      graph.edges.push(makeEdge(gate.id + '-high', gate.id, high, 'true'), makeEdge(gate.id + '-low', gate.id, low, 'false'));
      bands.set(high, points.filter(value => value >= threshold));
      bands.set(low, points.filter(value => value < threshold));
    }
  }
  return graph;
}

const ensureDifficultyChoice = (
  nodes: QuizNode[],
  edges: QuizEdge[],
  topic: string,
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  if (nodes.some(n => n.id.startsWith('ai-difficulty-'))) return { nodes, edges };

  const startNode = findStartNode(nodes);
  if (!startNode) return { nodes, edges };
  const startEdge = edges.find(e => e.source === startNode.id && (e.sourceHandle ?? null) === null);
  const target = startEdge?.target ?? nodes.find(n => n.id !== startNode.id && n.type !== 'resultNode')?.id;
  if (!target) return { nodes, edges };

  const y = 170;
  const choice = makeNode(nodes, 'ai-difficulty-choice', 'questionNode', { x: 420, y }, {
    label: 'Выбор сложности',
    question: `Какой маршрут по теме "${topic}" выбрать?`,
    answers: [
      { id: 'easy', text: 'Базовый: спокойно разобраться' },
      { id: 'medium', text: 'Стандартный: проверить понимание' },
      { id: 'hard', text: 'Сложный: идти через вызовы' },
    ],
  });
  const easy = makeNode([...nodes, choice], 'ai-difficulty-easy', 'infoNode', { x: 120, y: y + 170 }, {
    title: 'Базовый маршрут',
    description: 'Больше объяснений, мягкая обратная связь и фокус на понимании.',
  });
  const medium = makeNode([...nodes, choice, easy], 'ai-difficulty-medium', 'infoNode', { x: 420, y: y + 170 }, {
    title: 'Стандартный маршрут',
    description: 'Баланс проверки, объяснений и самостоятельных решений.',
  });
  const hard = makeNode([...nodes, choice, easy, medium], 'ai-difficulty-hard', 'infoNode', { x: 720, y: y + 170 }, {
    title: 'Сложный маршрут',
    description: 'Меньше подсказок, выше ставки и больше требований к аргументации.',
  });

  const nextEdges = edges.filter(e => e !== startEdge);
  nextEdges.push(
    startEdge ? {...startEdge, target:choice.id}
      : makeEdge(`edge-${startNode.id}-${choice.id}`, startNode.id, choice.id),
    makeEdge(`edge-${choice.id}-${easy.id}`, choice.id, easy.id, 'easy', { effects: [{ variableName: 'difficulty', op: 'set', value: 'easy' }] }),
    makeEdge(`edge-${choice.id}-${medium.id}`, choice.id, medium.id, 'medium', { effects: [{ variableName: 'difficulty', op: 'set', value: 'medium' }] }),
    makeEdge(`edge-${choice.id}-${hard.id}`, choice.id, hard.id, 'hard', { effects: [{ variableName: 'difficulty', op: 'set', value: 'hard' }] }),
    makeEdge(`edge-${easy.id}-${target}`, easy.id, target),
    makeEdge(`edge-${medium.id}-${target}`, medium.id, target),
    makeEdge(`edge-${hard.id}-${target}`, hard.id, target),
  );

  return { nodes: [...nodes, choice, easy, medium, hard], edges: nextEdges };
};

// Only offer recall when the correct option has a short, unambiguous text
// equivalent. On a miss the author’s original choices remain available.
function recallAnswers(node: QuizNode) {
  const answers = readAnswers(node.data);
  const multiple = node.type === 'multipleChoiceNode';
  const correct = answers.filter(answer => multiple
    ? Array.isArray(node.data.correctOptions) && node.data.correctOptions.includes(answer.id)
    : grade(node, answer.id) === true);
  if (!correct.length || correct.length > (multiple ? 2 : 1) ||
      correct.some(answer => answer.imageUrl || !answer.text.trim() || answer.text.length > 80 ||
        /[<>{}*_\r\n]/.test(answer.text) || (correct.length > 1 && answer.text.includes(',')))) return [];
  const texts = answers.map(a => a.text.trim().toLowerCase());
  if (new Set(texts).size !== texts.length) return [];
  const [a,b] = correct.map(answer => answer.text.trim());
  return b ? [a + ', ' + b, b + ', ' + a, a + ',' + b, b + ',' + a] : [a];
}

function ensureAdaptiveDifficulty(nodes: QuizNode[], edges: QuizEdge[]) {
  if (nodes.some(n => n.type === 'progressionNode' ||
    (n.type === 'conditionNode' && n.data.variable === 'streak'))) return {nodes, edges};
  const eligible = new Set<string>();
  if (!endingScores(nodes, edges, eligible).size || !eligible.size) return {nodes, edges};
  const {outcome} = assessmentRoutes(nodes, edges);
  const gates = new Map<string, string>();
  const added: QuizNode[] = [];
  const links: QuizEdge[] = [];
  const y = maxNodeY(nodes) + 180;
  for (const node of nodes) {
    if (!eligible.has(node.id) || !['questionNode','multipleChoiceNode'].includes(node.type) ||
        node.data.timer || node.data.parentId || node.data.isRequiredWatch || node.data.videoUrl) continue;
    const acceptedAnswers = recallAnswers(node);
    const rewards = edges.filter(edge => edge.source === node.id && outcome(edge) === true);
    if (!acceptedAnswers.length || rewards.length !== 1) continue;
    const offset = y + gates.size * 180;
    const gate = makeNode(nodes, 'ai-adaptive-gate-' + node.id, 'conditionNode', {x:480, y:offset}, {
      label:'Три верных ответа подряд', variable:'streak', operator:'gte', value:3,
    });
    const recall = makeNode(nodes, 'ai-adaptive-recall-' + node.id, 'textInputNode', {x:780, y:offset}, {
      label:'Вопрос без вариантов', title:'Попробуйте без вариантов ответа', acceptedAnswers,
      imageUrl:node.data.imageUrl, buttonText:'Проверить',
      question:String(node.data.question) + (acceptedAnswers.length > 1
        ? ' Напишите два ответа через запятую в любом порядке.' : ' Напишите ответ.') +
        ' Если не получится, появятся варианты.',
    });
    gates.set(node.id, gate.id);
    added.push(gate, recall);
    links.push(
      makeEdge(gate.id + '-challenge', gate.id, recall.id, 'true'),
      makeEdge(gate.id + '-original', gate.id, node.id, 'false'),
      makeEdge(recall.id + '-retry', recall.id, node.id, 'incorrect'),
      makeEdge(recall.id + '-correct', recall.id, rewards[0].target, 'correct', rewards[0].data),
    );
  }
  if (!gates.size) return {nodes, edges};
  const result = ensureVariableInit(nodes, edges, 'streak', 0, 'Серия правильных ответов');
  const redirect = (edge: QuizEdge) => gates.has(edge.target) ? {...edge, target:gates.get(edge.target)!} : edge;
  const updated = result.nodes.map(node => {
    const target = node.data.targetNodeId;
    return node.type === 'goToNode' && typeof target === 'string' && gates.has(target)
      ? {...node, data:{...node.data, targetNodeId:gates.get(target)}} : node;
  });
  return {
    nodes:[...updated, ...added],
    edges:[...result.edges.map(redirect), ...links.map(edge => edge.sourceHandle === 'correct' ? redirect(edge) : edge)],
  };
}

export const ensureSelectedOptionFeatures = (
  nodes: QuizNode[],
  edges: QuizEdge[],
  selectedOptions: string[],
  topic: string,
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  let result = { nodes, edges };
  const selected = new Set(selectedOptions);

  if (selected.has('storytelling_mode')) result = ensureStoryIntro(result.nodes, result.edges, topic);
  if (selected.has('difficulty_choice')) result = ensureDifficultyChoice(result.nodes, result.edges, topic);
  if (selected.has('hint_system')) result = ensureHintSystem(result.nodes, result.edges, topic);
  if (selected.has('lives_system')) result = ensureLivesSystem(result.nodes, result.edges);
  if (selected.has('adaptive_difficulty')) result = ensureAdaptiveDifficulty(result.nodes, result.edges);
  if (selected.has('secret_branch')) result = ensureSecretBranch(result.nodes, result.edges, topic);
  if (selected.has('bonus_branch') || selected.has('multiple_endings'))
    result = scoreFeatures(result.nodes, result.edges, selected, topic);

  return result;
};

export const createFallbackQuizData = (
  topic: string,
  goal: string,
  audience: string,
  requestedQuestionCount: number,
): { nodes: QuizNode[]; edges: QuizEdge[] } => {
  const count = clamp(Math.round(requestedQuestionCount || 8), 5, 10);
  const safeTopic = topic.trim() || 'тема квиза';
  const nodes: QuizNode[] = [
    { ...START_NODE },
    {
      id: 'fallback-intro',
      type: 'infoNode',
      position: { x: 400, y: 180 },
      data: {
        label: 'Вступление',
        title: `Маршрут: ${safeTopic}`,
        description: goal
          ? `Цель: ${goal}. Отвечай внимательно: решения будут влиять на очки и финал.`
          : `Проверь понимание темы "${safeTopic}" через короткий интерактивный маршрут.`,
      },
    },
  ];
  const edges: QuizEdge[] = [
    makeEdge('fallback-edge-start-intro', 'start', 'fallback-intro'),
  ];

  let previousId = 'fallback-intro';
  for (let index = 1; index <= count; index += 1) {
    const nodeId = `fallback-q-${index}`;
    const feedbackId = `fallback-feedback-${index}`;
    const isMultiple = index % 4 === 0;
    const isText = index % 5 === 0;
    const type = isText ? 'textInputNode' : isMultiple ? 'multipleChoiceNode' : 'questionNode';

    const questionNode: QuizNode = {
      id: nodeId,
      type,
      position: { x: 400 + (index % 2) * 280, y: 180 + index * 160 },
      data: type === 'textInputNode'
        ? {
            label: `Проверка ${index}`,
            question: `Назови ключевое понятие или факт по теме "${safeTopic}".`,
            keyword: safeTopic.split(/\s+/)[0] || safeTopic,
            acceptedAnswers: [safeTopic.split(/\s+/)[0] || safeTopic],
          }
        : type === 'multipleChoiceNode'
          ? {
              label: `Множественный выбор ${index}`,
              question: `Какие признаки помогают уверенно разобраться в теме "${safeTopic}"?`,
              answers: [
                { id: 'a', text: 'Причины и последствия' },
                { id: 'b', text: 'Случайные детали без связи' },
                { id: 'c', text: 'Ключевые понятия' },
                { id: 'd', text: 'Только запоминание дат' },
              ],
              correctOptions: ['a', 'c'],
              minSelections: 2,
              maxSelections: 2,
            }
          : {
              label: `Вопрос ${index}`,
              question: `Какой вывод лучше всего раскрывает тему "${safeTopic}"?`,
              answers: [
                { id: 'correct', text: 'Связать факт с причиной и последствием', isCorrect: true },
                { id: 'partial', text: 'Запомнить отдельный термин' },
                { id: 'wrong', text: 'Выбрать первое похожее объяснение' },
              ],
            },
    };

    const feedbackNode: QuizNode = {
      id: feedbackId,
      type: 'feedbackNode',
      position: { x: 760, y: 180 + index * 160 },
      data: {
        label: `Разбор ${index}`,
        title: 'Разбор ответа',
        message: `Вернись к логике темы "${safeTopic}": сильный ответ объясняет связь, а не просто называет факт.`,
        explanation: audience ? `Для аудитории "${audience}" важно держать фокус на понимании, а не угадывании.` : undefined,
      },
    };

    nodes.push(questionNode, feedbackNode);
    edges.push(makeEdge(`fallback-edge-${previousId}-${nodeId}`, previousId, nodeId));
    if (type === 'questionNode') {
      edges.push(
        makeEdge(`fallback-edge-${nodeId}-correct`, nodeId, feedbackId, 'correct', {
          effects: [{ variableName: 'score', op: 'add', value: 10 }],
        }),
        makeEdge(`fallback-edge-${nodeId}-partial`, nodeId, feedbackId, 'partial', {
          effects: [{ variableName: 'score', op: 'add', value: 4 }],
        }),
        makeEdge(`fallback-edge-${nodeId}-wrong`, nodeId, feedbackId, 'wrong'),
      );
    } else {
      edges.push(
        makeEdge(`fallback-edge-${nodeId}-correct`, nodeId, feedbackId, 'correct', {
          effects: [{ variableName: 'score', op: 'add', value: 10 }],
        }),
        makeEdge(`fallback-edge-${nodeId}-incorrect`, nodeId, feedbackId, 'incorrect'),
      );
    }
    previousId = feedbackId;
  }

  nodes.push(
    {
      id: 'fallback-result-good',
      type: 'resultNode',
      position: { x: 320, y: 240 + count * 180 },
      data: {
        label: 'Сильный финал',
        title: 'Материал собран в систему',
        description: `Ты уверенно прошел маршрут по теме "${safeTopic}" и показал понимание связей.`,
        showScore: true,
      },
    },
    {
      id: 'fallback-result-review',
      type: 'resultNode',
      position: { x: 660, y: 240 + count * 180 },
      data: {
        label: 'Финал повторения',
        title: 'Нужно закрепить основу',
        description: `Тема "${safeTopic}" уже знакома, но стоит повторить ключевые связи и пройти маршрут снова.`,
        showScore: true,
      },
    },
  );
  const finalCheck = makeNode(nodes, 'fallback-result-check', 'conditionNode', {x:400, y:200 + count * 160}, {
    label:'Оценка по всему квизу', variable:'score', operator:'gte', value:Math.ceil(count * 10 * 0.65),
  });
  nodes.push(finalCheck);
  edges.push(
    makeEdge('fallback-final-score', previousId, finalCheck.id),
    makeEdge('fallback-good', finalCheck.id, 'fallback-result-good', 'true'),
    makeEdge('fallback-review', finalCheck.id, 'fallback-result-review', 'false'),
  );

  return { nodes, edges };
};

export const validateGraph = (nodes: QuizNode[], edges: QuizEdge[]): { isValid: boolean; issues: string[] } => {
  const issues = validateEditorGraph(nodes, edges)
    .filter(issue => issue.severity === 'error' || issue.code === 'unreachable')
    .map(issue => issue.message);
  const isValid = issues.length === 0;
  if (nodes.filter(node => node.type === 'resultNode').length === 1) {
    issues.push('Рекомендуется минимум 2 концовки');
  }
  return { isValid, issues };
};

export function prepareGeneratedGraph(rawNodes: unknown[], rawEdges: unknown[], options: string[], topic: string) {
  const normalized = normalizeNodes(rawNodes);
  const originals = new Set(normalized.map(node => node._originalId));
  if (originals.size !== normalized.length || !normalized.length) {
    throw new Error('Узлы отсутствуют или их идентификаторы повторяются.');
  }
  const base = ensureResultNodes(ensureStartNode(normalized));
  let edges = normalizeEdges(rawEdges, base);
  const nodes = normalizeNodeSemantics(base, edges);
  edges = ensureStartEdge(nodes, edges);
  edges = addMissingAnswerEdges(nodes, edges);
  edges = addMissingOutcomeEdges(nodes, edges);
  edges = connectLinearSteps(nodes, edges);
  edges = addAssessmentEdgeEffects(nodes, edges);
  const enriched = ensureSelectedOptionFeatures(nodes, edges, options, topic);
  const result = {nodes: cleanNodes(enriched.nodes), edges: uniqueEdges(enriched.edges)};
  return { ...result, validation: validateGraph(result.nodes, result.edges) };
}

export const cleanNodes = (nodes: QuizNode[]): QuizNode[] => {
  return nodes.map(n => {
    const { _originalId, ...rest } = n;
    return rest;
  });
};
