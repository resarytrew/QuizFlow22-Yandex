// Keep PostgreSQL's microseconds. Converting through JS Date would skip equal-millisecond rows.
type Cursor = { time: string; id: string };
export function readPage(params: Record<string, unknown>, max: number) {
  const limit = Number(params.limit ?? max);
  if (!Number.isInteger(limit) || limit < 1 || limit > max) return null;
  let cursor: Cursor | undefined;
  if (params.cursor) {
    try {
      const value = String(params.cursor);
      if (value.length > 240) return null;
      const { time, id } = JSON.parse(Buffer.from(value, 'base64url').toString());
      if (typeof time !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time) ||
          !Number.isFinite(Date.parse(time)) || new Date(time).toISOString().slice(0,19) !== time.slice(0,19) ||
          typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return null;
      cursor = { time, id };
    } catch { return null; }
  }
  return { limit, cursor };
}

export function pageRows<T extends { id: string; cursor_time: string }>(rows: T[], limit: number) {
  const last = rows[limit - 1];
  return {
    items: rows.slice(0, limit).map(({cursor_time: _time, ...row}) => row),
    next_cursor: rows.length > limit
      ? Buffer.from(JSON.stringify({ time: last.cursor_time, id: last.id })).toString('base64url')
      : null,
  };
}
