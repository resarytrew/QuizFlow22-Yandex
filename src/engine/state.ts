import { applyBranchEffects, nextScore } from './branchRules.js';
import type { QuizState, QuizEdge } from './types';
import { MAX_PATH_LENGTH } from './constants';
import { stopGlobalTimer } from './globalTimer';

// ===== ЕДИНСТВЕННАЯ ТОЧКА МУТАЦИИ STATE =====

let state: QuizState = createInitialState();

export function createInitialState(): QuizState {
  return {
    currentNodeId: null,
    score: 0,
    variables: Object.create(null),
    startTime: performance.now(),
    path: [],
    visitedInteractiveNodes: new Set(),
    isResultSaved: false,
    isSessionCompleted: false,
    achievements: [],
    globalTimerInterval: null,
    globalTimeRemaining: 0,
  };
}

export function getState(): Readonly<QuizState> {
  return state;
}

export function resetState(): void {
  stopGlobalTimer();
  state = createInitialState();
}

// ===== Score =====

export function updateScore(operation: string, value: number): void {
  state.score = nextScore(state.score, operation, value);
  notifyPreviewState();
}

// ===== Variables =====

export function setVariable(name: string, value: string | number | boolean): void {
  state.variables[name] = value;
  notifyPreviewState();
}

export function getVariable(name: string): string | number | boolean | undefined {
  return state.variables[name];
}

export function updateVariable(
  name: string,
  operation: string,
  value: string | number,
): void {
  notifyPreviewState();
  const numValue = typeof value === 'string' ? parseFloat(value) : value;
  const current = parseFloat(String(state.variables[name] ?? 0));

  switch (operation) {
    case 'set': state.variables[name] = isNaN(numValue) ? value : numValue; break;
    case 'add': state.variables[name] = current + (numValue || 0); break;
    case 'subtract': state.variables[name] = current - (numValue || 0); break;
    case 'multiply': state.variables[name] = current * (numValue || 0); break;
    case 'append': {
      const prev = String(state.variables[name] ?? '');
      state.variables[name] = prev + String(value);
      break;
    }
    default: state.variables[name] = value;
  }
}

// ===== Path =====

export function pushPath(nodeId: string): void {
  state.path.push({
    nodeId,
    timestamp: new Date().toISOString(),
  });

  if (state.path.length > MAX_PATH_LENGTH) {
    state.path = state.path.slice(-MAX_PATH_LENGTH);
  }
}

export function applyEdgeEffects(edge: QuizEdge): void {
  const last = state.path[state.path.length - 1];
  if (last && last.nodeId === edge.source && edge.id) last.edgeId = edge.id;
  applyBranchEffects(edge, state);
  notifyPreviewState();
}

export function markVisited(nodeId: string): void {
  state.visitedInteractiveNodes.add(nodeId);
}

export function setCurrentNode(nodeId: string): void {
  state.currentNodeId = nodeId;
  notifyPreviewState();
}

export function markResultSaved(): void {
  state.isResultSaved = true;
}

export function addAchievement(title: string): boolean {
  if (state.achievements.includes(title)) return false;
  state.achievements.push(title);
  return true;
}

export function getTimeSince(startTime: number): number {
  return Math.floor((performance.now() - startTime) / 1000);
}

let previewQueued = false;
function notifyPreviewState(): void {
 if (typeof window === 'undefined' || !window.quizData?.preview || window.parent === window || previewQueued) return;
 previewQueued = true;
 queueMicrotask(() => {
  previewQueued = false;
  window.parent.postMessage({ type: 'potok-preview-state', nodeId: state.currentNodeId, score: state.score,
    variables: { ...state.variables }, path: state.path.map(step => step.nodeId) }, window.parent.location.origin);
 });
}
