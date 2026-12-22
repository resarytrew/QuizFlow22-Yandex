/** Check the response cursor, so failed requests can be retried with the same input. */
export function rememberNextCursor(seen: Set<string>, cursor: string | null | undefined, section: string) {
  if (cursor == null) return;
  if (!cursor || typeof cursor !== 'string') throw new Error(`Некорректный курсор ${section}`);
  if (seen.has(cursor)) throw new Error(`Повтор страницы ${section}`);
  seen.add(cursor);
}
