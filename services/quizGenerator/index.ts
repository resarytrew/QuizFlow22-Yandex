/**
 * @module quizGenerator
 *
 * Публичный API для генерации standalone HTML квизов.
 *
 * Генератор берёт:
 * - Данные квиза (nodes, edges, settings)
 * - HTML-шаблон (по templateId)
 * - JS-движок (quizEngineScript)
 * - CSS (скомпилированный Tailwind)
 * - конфигурацию API приложения
 *
 * И собирает из них один self-contained HTML-файл,
 * который можно открыть в любом браузере без сервера.
 *
 * @example
 * ```ts
 * import { generateQuizHtml } from './services/quizGenerator';
 *
 * const html = generateQuizHtml({
 *   nodes: [...],
 *   edges: [...],
 *   templateId: 'science',
 *   quizId: 'abc-123',
 * });
 *
 * // Скачать как файл
 * const blob = new Blob([html], { type: 'text/html' });
 * ```
 */

import type { GenerateQuizHtmlInput } from "./types";
import { composeHtml } from "./compose";
import { buildFallbackHtml } from "./fallbackHtml";
import { normalizeLegacyArgs } from "./normalizeInput";
import { templateKey } from "../templates/catalog";
import { quizEngineScript } from "../quizEngine";
import { getTemplateById, templates } from "../templates/index";

// ─── Public API ──────────────────────────────────────────────────────

/**
 * Генерирует standalone HTML-квиз из типизированного input.
 *
 * Синхронный интерфейс для совместимости. Приложение загружает шаблоны через ./lazy.
 *
 * @param options.preview — режим live preview (srcdoc iframe).
 *   Внешний скрипт выбирается из собранных Vite файлов по типу шаблона.
 *   Данные хранятся в `<script type="application/json">`.
 *   По умолчанию скрипт для экспорта встроен в HTML.
 *
 * @throws Никогда не бросает — возвращает fallback HTML при любой ошибке.
 */
export function generateQuizHtml(
  input: GenerateQuizHtmlInput,
  options: { preview?: boolean } = {},
): string {
  try {
    const templateId = templateKey(input.templateId);
    const shared = templates[templateId]?.engine === 'shared';
    return composeHtml({ ...input, templateId }, options, getTemplateById(templateId), shared,
      shared && !options.preview ? quizEngineScript : '');
  } catch (error) {
    console.error("[quizGenerator] Generation failed:", error);

    const detail =
      error instanceof Error ? error.message : "Неизвестная ошибка";

    return buildFallbackHtml("Ошибка: не удалось сгенерировать квиз", detail);
  }
}

/**
 * Backward-compatible обёртка для legacy-вызовов.
 *
 * Поддерживает:
 * - Объект `{ nodes, edges, ... }` (рекомендуется)
 * - Позиционные аргументы `(nodes, edges, timer, ...)` (deprecated)
 *
 * Опциональный второй аргумент `options` пробрасывается в `generateQuizHtml`.
 * Для iframe с srcdoc укажите preview, чтобы использовать внешние скрипты.
 *
 * @deprecated Используйте `generateQuizHtml({ nodes, edges, ... }, options)` напрямую.
 */
export function generateQuizHtmlProgrammatically(
  ...args: unknown[]
): string {
  const hasOptions =
    args.length >= 2 && args.at(-1) != null && typeof args.at(-1) === "object" && !Array.isArray(args.at(-1));
  const options = hasOptions
    ? (args[args.length - 1] as { preview?: boolean })
    : {};
  const payloadArgs = hasOptions ? args.slice(0, -1) : args;
  const input = normalizeLegacyArgs(payloadArgs);
  return generateQuizHtml(input, options);
}
