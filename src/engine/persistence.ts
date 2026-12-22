import { createResultSender, sendQuizExit } from './resultSender.js';
import { getState, markResultSaved, getTimeSince } from './state';

// ===== SESSION =====

interface QuizConfig {
  quizId?: string;
  apiBaseUrl?: string;
}

let completed = false;
let sendResult: ReturnType<typeof createResultSender>;
let quizConfig: QuizConfig = {};
let sessionId: string | null = null;

export function setQuizConfig(config: QuizConfig): void {
  quizConfig = config;
  sessionId = null;
  completed = false;
  sendResult = createResultSender();
}

function getApiBase(): string | null {
  return quizConfig.apiBaseUrl?.replace(/\/$/, '') ?? null;
}

function getSessionId(): string {
  if (sessionId) return sessionId;

  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2);

  sessionId = `anon_${Date.now()}_${random}`;
  return sessionId;
}

// ===== SAVE =====

export function saveResults(finalNodeTitle: string): void {
  const state = getState();
  if (!quizConfig.quizId || state.isResultSaved) return;

  completed = true;

  const payload = {
    quiz_id: quizConfig.quizId,
    session_id: getSessionId(),
    score: state.score,
    participant_name: state.variables.playerName ?? 'Guest',
    final_node_title: finalNodeTitle,
    results_data: {
      variables: state.variables,
      achievements: state.achievements,
    },
    path_data: state.path,
    time_spent_seconds: getTimeSince(state.startTime),
  };

  void sendResult(getApiBase(), payload, () => {
    if (sessionId === payload.session_id) markResultSaved();
  });
}

// ===== BEACON (pagehide) =====

export function sendAbandonmentBeacon(): void {
  const state = getState();
  if (state.isResultSaved || completed || location.protocol === 'file:') return;

  const base = getApiBase();
  if (!base || !quizConfig.quizId) return;

  const payload = {
    quiz_id: quizConfig.quizId,
    session_id: getSessionId(),
    score: state.score,
    participant_name: state.variables.playerName ?? 'Guest',
    results_data: {
      variables: state.variables,
      abandoned: true,
      lastNodeId: state.currentNodeId,
    },
    path_data: state.path,
    time_spent_seconds: getTimeSince(state.startTime),
  };

  sendQuizExit(base, payload);
}
