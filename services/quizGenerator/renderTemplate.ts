/**
 * Подставляет данные квиза и скрипт движка в HTML-шаблон.
 *
 * ВАЖНО: все .replace() используют callback-форму (() => value),
 * а не строку напрямую. String.prototype.replace(pattern, string)
 * интерпретирует $1, $&, $`, $' как спецсимволы, что ломает
 * движок квиза содержащий такие последовательности.
 */

import { splitTemplateScripts } from "./templateScripts";
import { templateKey } from "../templates/catalog";
import { injectBeforeBodyClose } from "./htmlInject";

const DATA_PLACEHOLDER = "%%QUIZ_DATA_INJECTION%%";
const SCRIPT_PLACEHOLDER = "%%QUIZ_SCRIPT%%";
const PLACEHOLDER_RE = /%%QUIZ_(?:DATA_INJECTION|SCRIPT)%%/g;

/**
 * Regex-форма, соответствующая обёртке `<script>%%QUIZ_SCRIPT%%</script>`
 * в шаблонах (default/ww2/economic/yandex). Capturing group — содержимое
 * между тегами (только плейсхолдер). В preview-режиме нам нужно
 * заменить ВСЁ это выражение на `<script type="module" src="..."></script>`,
 * иначе останется пустой inline `<script>`, блокируемый строгим CSP.
 */
const PREVIEW_PLACEHOLDER_RE = /<script>\s*%%QUIZ_SCRIPT%%\s*<\/script>|%%QUIZ_(?:SCRIPT|DATA_INJECTION)%%/g;

/**
 * URL движка, отдаваемого Vite-middleware (см. vite-plugin-quiz-engine.ts).
 * Используется ТОЛЬКО для live preview (srcdoc iframe в редакторе): родительский
 * CSP запрещает inline-скрипты, поэтому движок грузится как external same-origin
 * module. Для standalone-экспорта (скачиваемый HTML) inline-движок остаётся
 * рабочим вариантом — его собственный CSP разрешает unsafe-inline.
 */
const PREVIEW_ENGINE_URL = typeof __QUIZ_ENGINE_URL__ === "string" ? __QUIZ_ENGINE_URL__ : "/assets/__quiz_engine.js";
function previewRunnerUrl(id: string) {
  const name = templateKey(id);
  if (typeof __QUIZ_RUNNER_URLS__ === "undefined") return `/assets/__quiz_template_runner_${name}.js`;
  const url = __QUIZ_RUNNER_URLS__[name];
  if (!url) throw new Error("Missing preview runner for " + name);
  return url;
}

interface RenderOptions {
  /**
   * В режиме preview подключается один внешний скрипт для выбранного шаблона.
   * Данные в application/json обрабатываются отдельно.
   *
   * Standalone export (default): движок встраивается inline (как `<script>`),
   * данные — как `var quizData = ...` или `<script type="application/json">`.
   * Self-contained файл, который открывается в браузере без сервера.
   */
  readonly preview?: boolean;
  readonly templateId?: string;
  /**
   * Some templates, such as screenQuiz, provide their own playback runner and
   * must not boot the generic quiz engine on top of it.
   */
  readonly injectEngine?: boolean;
}

export function renderTemplate(
  templateHtml: string,
  quizDataJson: string,
  engineScript: string,
  options: RenderOptions = {},
): string {
  // Keep executable code separate from the JSON document. Script elements
  // from custom templates have already been compiled by the Vite plugin.
  const hasRunner = options.preview && options.injectEngine === false;
  if (options.preview) {
    if (hasRunner) templateHtml = splitTemplateScripts(templateHtml).html;
    else templateHtml = templateHtml.replace(/<script\b[^>]*\bsrc=["']https?:\/\/[^"']+["'][^>]*>\s*<\/script>/gi, "");
  }
  const hasData = templateHtml.includes(DATA_PLACEHOLDER);
  const hasScript = templateHtml.includes(SCRIPT_PLACEHOLDER);
  const moduleTag = `<script type="module" src="${PREVIEW_ENGINE_URL}"></script>`;

  // Match only the template. Neither user data nor embedded JS is a template.
  let html = templateHtml.replace(
    options.preview ? PREVIEW_PLACEHOLDER_RE : PLACEHOLDER_RE,
    token => token === DATA_PLACEHOLDER ? quizDataJson : options.preview ? moduleTag : engineScript,
  );
  if (!hasData) {
    html = injectBeforeBodyClose(html, [
      `    <script id="quiz-data" type="application/json">`,
      `      ${quizDataJson}`,
      `    </script>`,
    ].join("\n"));
  }

  if (hasRunner) {
    if (!options.templateId) throw Error("Missing template ID for preview");
    const url = previewRunnerUrl(options.templateId);
    html = injectBeforeBodyClose(html, `    <script defer src="${url}"></script>`);
  } else if (options.preview) {
    if (!hasScript) html = injectBeforeBodyClose(html, `    ${moduleTag}`);
  } else if (!hasScript && options.injectEngine !== false) {
    html = injectBeforeBodyClose(html, `    <script>\n      ${engineScript}\n    </script>`);
  }

  return html;
}
