export function choicePort(
  count: number,
  hits: number,
  total: number,
  available: Array<string | null | undefined>,
): { handle: string; exact: boolean };

export function choiceHandle(
  data: { correctOptions?: string[] },
  selection: Iterable<string>,
  available: Array<string | null | undefined>,
): { handle: string; exact: boolean };
