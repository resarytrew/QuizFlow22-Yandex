export function createResultSender(): (
  base: string | null,
  payload: { quiz_id: string; session_id: string; [key: string]: unknown },
  onSaved?: () => void,
) => Promise<void> | undefined;

export function sendQuizExit(base: string | null, payload: {
  quiz_id: string;
  session_id: string;
  results_data: object;
  path_data: Array<{nodeId: string; timestamp: string}>;
  [key: string]: unknown;
}): boolean;
