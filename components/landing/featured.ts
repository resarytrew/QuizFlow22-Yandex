import type { PublicQuiz } from "../../types";

export const LANDING_NAV_ITEMS = [
  { label: "Лучшие квизы", target: "templates" },
  { label: "Возможности", target: "features" },
  { label: "Лаборатория", target: "scenario-lab" },
  { label: "Об авторе", target: "author" },
  { label: "Тарифы", target: "pricing" },
] as const;

export function getFeaturedQuizDescription(quiz: PublicQuiz): string {
  const directDescription = quiz.quiz_data?.description;
  if (typeof directDescription === "string" && directDescription.trim()) return directDescription.trim();

  const passportDescription =
    quiz.quiz_data?.passport?.scenarioDescription;
  if (typeof passportDescription === "string" && passportDescription.trim()) return passportDescription.trim();

  const nodes = Array.isArray(quiz.quiz_data?.nodes) ? quiz.quiz_data.nodes : [];
  for (const node of nodes) {
    const data = node?.data;
    const fields = (data ?? {}) as Record<string, unknown>;
    for (const value of [fields.description, fields.question, fields.message]) {
      if (typeof value === "string" && value.trim().length > 0) {
        return value.trim();
      }
    }
  }

  return "";
}

const covers = ["coast", "mountains", "workshop"];

export function fallbackCover(index: number): string {
  return `/assets/landing/${covers[index % covers.length]}.webp`;
}

function imageUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const url = value.trim();
  return /^(?:https?:\/\/|\/(?!\/)|data:image\/(?:png|jpeg|gif|webp|avif);base64,)/i.test(url) ? url : "";
}

export function getFeaturedQuizCover(quiz: PublicQuiz, index = 0): string {
  const customCover = imageUrl(quiz.quiz_data?.cover_image_url);
  if (customCover) return customCover;

  for (const node of Array.isArray(quiz.quiz_data?.nodes) ? quiz.quiz_data.nodes : []) {
    const image = imageUrl(node?.data?.imageUrl) || imageUrl(node?.data?.backgroundImageUrl);
    if (image) return image;
  }
  return fallbackCover(index);
}

export function formatFeaturedQuizDate(date: string): string {
  if (!date || !Number.isFinite(Date.parse(date))) return "";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
  }).format(new Date(date));
}

const FEATURED_NODE_TYPE_LABELS: Record<string, string> = {
  startNode: "Старт",
  questionNode: "Вопрос",
  multipleChoiceNode: "Множественный выбор",
  resultNode: "Финал",
  infoNode: "История",
  conditionNode: "Условие",
  scoreNode: "Очки",
  variableNode: "Переменная",
  formulaNode: "Формула",
  goToNode: "Переход",
  timerNode: "Таймер",
  collectInfoNode: "Сбор данных",
  feedbackNode: "Обратная связь",
  timelineNode: "Хронология",
  matchingNode: "Сопоставление",
  textInputNode: "Ввод текста",
  achievementNode: "Достижение",
  allocatorNode: "Распределение",
  progressionNode: "Прогресс",
  dialogueNode: "Диалог",
};

interface FeaturedPreviewNode {
  id: string;
  type: string;
  typeLabel: string;
  title: string;
  excerpt: string;
}

export function getFeaturedPlayablePreview(quiz: PublicQuiz, limit = 10) {
  const allNodes = quiz.quiz_data?.nodes ?? [];
  const allEdges = quiz.quiz_data?.edges ?? [];
  if (allNodes.length <= limit) {
    return { nodes: allNodes, edges: allEdges };
  }

  const nodeById = new Map(allNodes.map((node) => [String(node.id), node]));
  const outgoing = new Map<string, typeof allEdges>();
  for (const edge of allEdges) {
    const source = String(edge.source);
    outgoing.set(source, [...(outgoing.get(source) ?? []), edge]);
  }

  const startNode =
    allNodes.find((node) => node.type === "startNode") ?? allNodes[0];
  const queue = startNode ? [String(startNode.id)] : [];
  const selectedIds: string[] = [];
  const visited = new Set<string>();

  while (queue.length > 0 && selectedIds.length < limit) {
    const id = queue.shift()!;
    if (visited.has(id) || !nodeById.has(id)) continue;
    visited.add(id);
    selectedIds.push(id);
    for (const edge of outgoing.get(id) ?? []) {
      queue.push(String(edge.target));
    }
  }

  for (const node of allNodes) {
    if (selectedIds.length >= limit) break;
    const id = String(node.id);
    if (!visited.has(id)) {
      visited.add(id);
      selectedIds.push(id);
    }
  }

  const selectedSet = new Set(selectedIds);
  return {
    nodes: selectedIds.map((id) => nodeById.get(id)),
    edges: allEdges.filter(
      (edge) =>
        selectedSet.has(String(edge.source)) &&
        selectedSet.has(String(edge.target)),
    ),
  };
}

function cleanPreviewText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[*_#>`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function getFeaturedPreviewNodes(
  quiz: PublicQuiz,
  limit = 10,
): FeaturedPreviewNode[] {
  return (quiz.quiz_data?.nodes ?? []).slice(0, limit).map((node, index) => {
    const data = (node?.data ?? {}) as Record<string, unknown>;
    const title =
      cleanPreviewText(
        data.title || data.label || data.question || data.characterName,
      ) || `Этап ${index + 1}`;
    const excerpt = cleanPreviewText(
      data.description ||
        data.question ||
        data.dialogueText ||
        data.message ||
        data.buttonText,
    );

    const type = String(node?.type ?? "infoNode");
    return {
      id: String(node?.id ?? index),
      type,
      typeLabel: FEATURED_NODE_TYPE_LABELS[type] || "Этап",
      title,
      excerpt: excerpt === title ? "" : excerpt,
    };
  });
}

export function requiresAuthForFullQuiz(isAuthenticated: boolean): boolean {
  return !isAuthenticated;
}
