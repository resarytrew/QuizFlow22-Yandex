import type { QuizResult, QuizSession, PathEvent } from '../types';
import { reportedResultStatus, sortReportedResults } from './reportedResults';

export type AnalyticsStats = {
  totalSessions: number; completed: number; inProgress: number; abandoned: number;
  avgTime: number; avgScore: number; topScore: number;
};

export interface AnalyticsPage {
  sessions: QuizSession[];
  results: QuizResult[];
  summary?: AnalyticsStats;
  next_cursor?: string | null;
  until?: string;
}

// Old exports may contain just nodeId and timestamp. Never render raw
// JSON objects as labels or assume that every path element is a valid step.
function readPath(path: unknown): PathEvent[] {
  if (!Array.isArray(path)) return [];
  return path.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const event = item as Partial<PathEvent>;
    if (typeof event.nodeId !== 'string' || !event.nodeId) return [];
    return [{
      nodeId: event.nodeId,
      edgeId: typeof event.edgeId === 'string' ? event.edgeId : undefined,
      nodeType: typeof event.nodeType === 'string' ? event.nodeType : '',
      nodeLabel: typeof event.nodeLabel === 'string' ? event.nodeLabel : '',
      timestamp: typeof event.timestamp === 'string' ? event.timestamp : '',
      details: event.details && typeof event.details === 'object' ? event.details : {},
    }];
  });
}

export function mergeReports({ sessions, results }: AnalyticsPage) {
  const plays = new Map(sessions.map(item => [item.id, { ...item, path_data: readPath(item.path_data) }]));
  for (const result of results) {
    const id = result.session_id || result.id;
    const session = plays.get(id);
    const details = result.results_data;
    const variables = details?.variables;
    const status = reportedResultStatus(details);
    const path = readPath(result.path_data);
    plays.set(id, {
      id, created_at: result.created_at, updated_at: result.created_at,
      quiz_id: result.quiz_id, user_id: result.user_id ?? session?.user_id,
      participant_name: result.participant_name, participant_email: result.participant_email,
      final_node_title: result.final_node_title,
      status, score: result.score || 0,
      variables: variables && typeof variables === 'object' ? variables : {},
      achievements: Array.isArray(details?.achievements) ? details.achievements : [],
      path_data: path.length ? path : session?.path_data ?? [],
      started_at: result.started_at || session?.started_at || result.created_at,
      completed_at: status === 'completed' ? result.completed_at || result.created_at : undefined,
      time_spent_seconds: result.time_spent_seconds ?? session?.time_spent_seconds ?? 0,
    });
  }
  return sortReportedResults([...plays.values()]);
}

function csvCell(value: unknown) {
  const text = String(value ?? '');
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function reportCsv(plays: QuizSession[], name: string) {
  const headers = ['№','Участник','Название квиза','Баллы (не проверены сервером)','Время (секунды)',
    'Дата начала','Дата завершения','Статус','Достижений','ID сессии'];
  const labels = {completed: 'Завершено', in_progress: 'В процессе', abandoned: 'Покинут'};
  const rows = plays.map((s,i) => [i + 1, s.variables?.playerName || s.participant_name || 'Гость',
    name, s.score, s.time_spent_seconds, s.started_at, s.completed_at, labels[s.status], s.achievements?.length ?? 0, s.id]);
  return '\ufeff' + [headers, ...rows].map(row => row.map(csvCell).join(';')).join('\r\n');
}
