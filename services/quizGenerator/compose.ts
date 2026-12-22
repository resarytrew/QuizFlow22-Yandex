import type { GenerateQuizHtmlInput, QuizPayload } from "./types";
import { DEFAULT_GLOBAL_TIMER, DEFAULT_TEMPLATE_ID } from "./types";
import { getApiBaseUrl, getApiOrigin } from "./env";
import { serializeForHtmlScript } from "./serialize";
import { renderTemplate } from "./renderTemplate";
import { injectCsp } from "./csp";
import { inlineTailwind } from "./inlineTailwind";
import { injectDesignCss } from "./designCss";

export function composeHtml(
  input: GenerateQuizHtmlInput,
  options: { preview?: boolean },
  templateHtml: string,
  shared: boolean,
  script: string,
): string {
  validateInput(input);
  if (!templateHtml) throw new Error('Пустой шаблон квиза');
  const templateId = input.templateId ?? DEFAULT_TEMPLATE_ID;
  const payload = { ...buildPayload(input), preview: !!options.preview };
  const quizDataJson = serializeForHtmlScript(payload);
  const engine = script.replace(/%%QUIZ_DATA_JSON%%/g, () => quizDataJson);
  // Only the graphing tool and formula nodes use the external math library.
  // Filter the trusted template before inserting any author content.
  const needsMath = templateId === 'math' || input.nodes.some(node =>
    !!node && typeof node === 'object' && 'type' in node && node.type === 'formulaNode');
  const source = needsMath ? templateHtml : templateHtml.replace(
    /<script defer src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/mathjs\/[^"]+"[^>]*><\/script>/g, '');
  let html = renderTemplate(source, quizDataJson, engine, {
    preview: options.preview,
    injectEngine: shared,
    templateId,
  });

  html = inlineTailwind(html);
  if (templateId === DEFAULT_TEMPLATE_ID) {
    html = injectDesignCss(html, input.designSettings);
  }
  if (!options.preview) {
    html = injectCsp(html, getApiOrigin());
  }

  return html;
}

// ─── Helpers ─────────────────────────────────────────────────────────

function validateInput(input: GenerateQuizHtmlInput): void {
  if (!Array.isArray(input.nodes)) {
    throw new Error(
      `[quizGenerator] "nodes" must be an array, got ${typeof input.nodes}`,
    );
  }
  if (!Array.isArray(input.edges)) {
    throw new Error(
      `[quizGenerator] "edges" must be an array, got ${typeof input.edges}`,
    );
  }
}

// An exported file can be shared directly without going through the API.
function playerNode(node: unknown): unknown {
  if (!node || typeof node !== 'object' || !('data' in node)) return node;
  const data = node.data;
  if (!data || typeof data !== 'object' || !('editorNote' in data)) return node;
  const { editorNote: _note, ...visible } = data;
  return { ...node, data: visible };
}

function buildPayload(input: GenerateQuizHtmlInput): QuizPayload {
  return {
    nodes: input.nodes.map(playerNode),
    edges: input.edges,
    globalTimer: input.globalTimer ?? DEFAULT_GLOBAL_TIMER,
    designSettings: input.designSettings,
    quizId: input.quizId ?? null,
    templateId: input.templateId ?? DEFAULT_TEMPLATE_ID,
    currentQuizName: input.currentQuizName ?? "",
    startNodeId: input.startNodeId,
    apiBaseUrl: getApiBaseUrl(),
  };
}
