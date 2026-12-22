/**
 * @module quizGenerator/htmlInject
 *
 * Утилиты для безопасной вставки контента в HTML-строку.
 *
 * Все функции:
 * - case-insensitive (работают с `<HEAD>`, `<Head>`, `<head lang="ru">`)
 * - вставляют содержимое дословно, включая спецсимволы замены JS
 * - fail-safe (при отсутствии тега — вставляют в начало/конец)
 */

/**
 * Вставляет контент сразу после открывающего `<head>`.
 * Если `<head>` отсутствует — вставляет в начало документа.
 */
export function injectAfterHeadOpen(html: string, content: string): string {
  const headOpenRe = /<head\b[^>]*>/i;

  if (headOpenRe.test(html)) {
    return html.replace(headOpenRe, tag => `${tag}\n${content}`);
  }

  // Fallback: в самое начало
  return `${content}\n${html}`;
}

/**
 * Вставляет контент непосредственно перед `</head>`.
 * Полезно для стилей — они должны быть последними в каскаде.
 */
export function injectBeforeHeadClose(html: string, content: string): string {
  const headCloseRe = /<\/head>/i;

  if (headCloseRe.test(html)) {
    return html.replace(headCloseRe, tag => `${content}\n${tag}`);
  }

  return injectAfterHeadOpen(html, content);
}

/**
 * Вставляет контент непосредственно перед `</body>`.
 * Стандартное место для скриптов.
 */
export function injectBeforeBodyClose(html: string, content: string): string {
  // A bundled library may contain "</body></html>" in a JavaScript string.
  // Insert at the actual closing tags at the end of the template.
  for (const closingTag of [/<\/body\s*>/gi, /<\/html\s*>/gi]) {
    let at = -1;
    for (const match of html.matchAll(closingTag)) at = match.index;
    if (at !== -1) return `${html.slice(0, at)}${content}\n${html.slice(at)}`;
  }

  return `${html}\n${content}`;
}