import { evaluateCondition } from "./branchRules.js";
import type { NodeData, QuizNode } from "./types";
import {
  addAchievement,
  getState,
  setVariable,
  updateScore,
  updateVariable,
} from "./state";
import { playSound } from "./media";
import { evaluateArithmetic } from "./expression";

declare global {
  interface Window {
    math?: {
      evaluate(expression: string, scope: Record<string, unknown>): unknown;
    };
  }
}

type ResolveNext = (nodeId: string, handle: string | null) => string | null;

interface ProgressionRequirement {
  type: "minVar" | "maxVar" | "minScore" | "maxScore";
  variable?: string;
  value: number;
}

interface ProgressionRule {
  level: number;
  name?: string;
  requireAll?: boolean;
  requirements?: ProgressionRequirement[];
}

interface ProgressionData extends NodeData {
  levelVar?: string;
  nameVar?: string;
  lockDegrade?: boolean;
  onLevelUpHandle?: string;
  rules?: ProgressionRule[];
}

function executeFormula(data: NodeData): void {
  const expression = typeof data.expression === "string" ? data.expression : data.formula;
  const variable = data.variableName ?? (typeof data.resultVariable === "string" ? data.resultVariable : undefined);
  if (!expression || !variable) return;

  try {
    const state = getState();
    const scope = { ...state.variables, score: state.score };
    let result = window.math?.evaluate
      ? window.math.evaluate(expression, scope)
      : evaluateArithmetic(expression, scope);
    if (typeof result === "number" && typeof data.decimalPlaces === "number") {
      result = Number(result.toFixed(data.decimalPlaces));
    }
    setVariable(variable, result as string | number | boolean);
  } catch (error) {
    console.error("[Quiz] Formula error", error);
  }
}

function executeProgression(
  node: QuizNode,
  data: ProgressionData,
  resolveNext: ResolveNext,
): string | null {
  const state = getState();
  const currentLevel = Number(state.variables[data.levelVar ?? ""] ?? 0);
  const rules = [...(data.rules ?? [])].sort((a, b) => b.level - a.level);
  const matched = rules.find((rule) => {
    const checks = (rule.requirements ?? []).map((requirement) => {
      const value = String(requirement.type).includes("Score")
        ? state.score
        : Number(state.variables[requirement.variable ?? ""] ?? 0);
      if (requirement.type === "minVar" || requirement.type === "minScore") {
        return value >= requirement.value;
      }
      if (requirement.type === "maxVar" || requirement.type === "maxScore") {
        return value <= requirement.value;
      }
      return false;
    });
    return rule.requireAll === false ? checks.some(Boolean) : checks.every(Boolean);
  });

  let handle: string | null = null;
  if (matched && (matched.level >= currentLevel || !data.lockDegrade)) {
    if (matched.level > currentLevel) handle = data.onLevelUpHandle ?? "levelUp";
    if (data.levelVar) setVariable(data.levelVar, matched.level);
    if (data.nameVar) setVariable(data.nameVar, matched.name ?? "");
  }
  return resolveNext(node.id, handle);
}

export function executeLogic(node: QuizNode, resolveNext: ResolveNext): string | null {
  const data = node.data;
  switch (node.type) {
    case "startNode":
      return resolveNext(node.id, null);
    case "scoreNode":
      updateScore(data.operation ?? "set", Number(data.value));
      return resolveNext(node.id, null);
    case "variableNode":
      if (data.variableName) {
        updateVariable(data.variableName, data.operation ?? "set", data.value ?? "");
      }
      return resolveNext(node.id, null);
    case "conditionNode":
      return resolveNext(node.id, evaluateCondition(data, getState()) ? "true" : "false");
    case "goToNode":
      return data.targetNodeId ?? resolveNext(node.id, null);
    case "formulaNode":
      executeFormula(data);
      return resolveNext(node.id, null);
    case "achievementNode":
      if (addAchievement(data.title ?? "Достижение")) {
        playSound("achievement", undefined);
      }
      return resolveNext(node.id, null);
    case "progressionNode":
      return executeProgression(node, data as ProgressionData, resolveNext);
    default:
      return resolveNext(node.id, null);
  }
}
