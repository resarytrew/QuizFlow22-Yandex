import type { QuizNode } from "./types";
import {
  edgesFrom,
  edgesFromHandle,
  nodeById,
  nodesByParent,
  normalizeHandle,
} from "./indexing";
import {
  getState,
  markVisited,
  pushPath,
  setCurrentNode,
  applyEdgeEffects,
} from "./state";
import {
  INTERACTIVE_TYPES,
  LOGIC_TYPES,
  MAX_LOGIC_CHAIN,
  MAX_RESOLVE_DEPTH,
} from "./constants";
import { executeLogic } from "./logic";
import { playNodeEntrySound } from "./media";
import { renderError, renderNode } from "./render";
import { updateHUD } from "./hud";
import { stopGlobalTimer } from "./globalTimer";

let logicDepth = 0;

function getNextNodeId(currentId: string, handle: string | null): string | null {
  const handles = edgesFromHandle[currentId];
  const list = handles?.[normalizeHandle(handle)] ?? handles?.default
    ?? (handle == null && !["progressionNode", "conditionNode", "questionNode", "multipleChoiceNode"].includes(nodeById[currentId]?.type)
      ? edgesFrom[currentId] : undefined);
  const edge = list?.[0];
  if (!edge || !nodeById[edge.target]) return null;
  applyEdgeEffects(edge);
  return edge.target;
}

export function resolveNextNode(
  currentId: string,
  handle: string | null,
  depth = 0,
): string | null {
  if (depth > MAX_RESOLVE_DEPTH) return null;
  const direct = getNextNodeId(currentId, handle);
  if (direct) return direct;

  const node = nodeById[currentId];
  const parentId = node?.parentId ?? node?.data?.parentId as string | undefined
    ?? node?.parentNode;
  return parentId ? resolveNextNode(parentId, null, depth + 1) : null;
}

export function processNode(nodeId: string): void {
  try {
    processNodeUnsafe(nodeId);
  } catch (error) {
    console.error("[Quiz] Error at node", nodeId, error);
    logicDepth = 0;
    renderError("Произошла ошибка. Попробуйте перезагрузить страницу.");
  }
}

function processNodeUnsafe(nodeId: string): void {
  const node = nodeById[nodeId] as QuizNode | undefined;
  if (!node) {
    logicDepth = 0;
    renderError(`Узел не найден: ${nodeId}`);
    return;
  }

  const isLogic = (LOGIC_TYPES as readonly string[]).includes(node.type);
  if ((node.type === "groupNode" || isLogic) && ++logicDepth > MAX_LOGIC_CHAIN) {
    logicDepth = 0;
    renderError("Ошибка квиза: обнаружен бесконечный цикл.");
    return;
  }
  if (node.type === "groupNode") {
    const next = nodesByParent[node.id]?.[0]?.id ?? resolveNextNode(node.id, null);
    if (next) processNode(next);
    else {
      logicDepth = 0;
      renderError("У пустой группы нет настроенного перехода. Сообщите автору квиза.");
    }
    return;
  }

  if (node.type === "resultNode") stopGlobalTimer();

  setCurrentNode(nodeId);
  pushPath(nodeId);

  if ((INTERACTIVE_TYPES as readonly string[]).includes(node.type)) {
    markVisited(nodeId);
  }

  if (isLogic) {
    const next = executeLogic(node, resolveNextNode);
    if (next) {
      const state = getState();
      const step = state.path[state.path.length - 1];
      setTimeout(() => {
        if (getState() === state && state.path[state.path.length - 1] === step) processNode(next);
      }, 0);
    }
    else {
      logicDepth = 0;
      renderError("У этого блока нет настроенного перехода. Сообщите автору квиза.");
    }
    return;
  }

  logicDepth = 0;
  renderNode(node, { resolveNextNode, processNode });
  updateHUD();
  playNodeEntrySound(node.data.soundSettings?.onEntry);
}
