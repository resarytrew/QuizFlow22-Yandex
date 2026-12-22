import branchSource from '../../src/engine/branchRules.js?raw';
import choiceSource from '../../src/engine/choiceHandle.js?raw';
import resultSender from '../../src/engine/resultSender.js?raw';

// Shared by the legacy runners as well as their offline, single-file exports.
export const templateRuntime = `
${resultSender.replaceAll('export function ', 'function ')}
${choiceSource.replaceAll('export function ', 'function ')}
${branchSource.replaceAll('export function ', 'function ')}
function advanceQuizEdge(edge) {
  if (!edge || !quizData.nodes.some(n => n.id === edge.target)) {
    quizWarning('Для ответа не задан переход. Выберите другой вариант или сообщите автору.');
    return null;
  }
  const state = game.state || game;
  const last = state.pathData?.[state.pathData.length - 1];
  if (last && last.nodeId === edge.source && edge.id) last.edgeId = edge.id;
  applyBranchEffects(edge, state);
  return edge.target;
}
function quizMultiBranch(node, selected, playFeedback) {
  const data = node.data;
  const min = Math.max(0, Number(data.minSelections ?? 0));
  const max = Math.max(min, Number(data.maxSelections ?? data.answers?.length ?? 0));
  const values = [...selected];
  if (values.length < min || values.length > max) {
    quizWarning('Выберите от ' + min + ' до ' + max + ' вариантов.');
    return null;
  }
  const handles = quizData.edges.filter(e => e.source === node.id).map(e => e.sourceHandle);
  const { handle, exact } = choiceHandle(data, values, handles);
  const edge = quizBranch(node.id, handle);
  if (edge) playFeedback?.(exact);
  return edge;
}
const submitQuizResult = createResultSender();
const quizStartedAt = Date.now();
let templateFinished = false;
function templateElapsedMs(state) {
  const previous = Number.isFinite(state.previousTimeMs) ? state.previousTimeMs : 0;
  return previous + Math.max(0, Date.now() - quizStartedAt);
}
function templatePayload(state, title) {
  const variables = state.variables || {};
  state.sessionId ||= globalThis.crypto?.randomUUID?.() || 'sess-' + Date.now() + '-' + Math.random().toString(36).slice(2);
  state.submissionId ||= globalThis.crypto?.randomUUID?.();
  return {
    quiz_id: quizData.quizId,
    session_id: state.sessionId,
    submission_id: state.submissionId,
    score: Math.max(0, Math.round(Number(state.score) || 0)),
    participant_name: variables.playerName || variables.username || variables.name || 'Гость',
    final_node_title: title,
    results_data: {
      variables, achievements: state.unlockedAchievements || state.achievements || [],
      finalRank: state.currentRank
    },
    path_data: state.pathData || [],
    time_spent_seconds: Math.floor(templateElapsedMs(state) / 1000)
  };
}
function saveTemplateResult(state, title) {
  templateFinished = true;
  if (!quizData.quizId || state.isResultSaved) return;
  const payload = templatePayload(state, title || 'Завершено');
  return submitQuizResult(quizData.apiBaseUrl, payload, () => { state.isResultSaved = true; });
}
window.addEventListener('pagehide', event => {
  if (event.persisted || templateFinished || !quizData.quizId) return;
  const state = game.state || game;
  if (!state.currentNodeId || state.isResultSaved) return;
  // A resumable run must be able to replace its own exit with a finish.
  if (quizData.templateId === 'army' && !state.submissionId) return;
  const payload = templatePayload(state, 'Выход из квиза');
  payload.results_data.lastNodeId = state.currentNodeId;
  if (quizData.templateId === 'army') {
    payload.exit_revision = state.exitRevision;
    game.saveState();
  }
  sendQuizExit(quizData.apiBaseUrl, payload);
});

function quizBranch(source, handle) {
  const edge = quizData.edges.find(e => e.source === source && e.sourceHandle === handle)
    || quizData.edges.find(e => e.source === source && (!e.sourceHandle || e.sourceHandle === 'default'));
  const warning = document.getElementById('missing-branch');
  if (edge && quizData.nodes.some(n => n.id === edge.target)) {
    warning?.remove();
    return edge;
  }
  quizWarning('Для ответа не задан переход. Выберите другой вариант или сообщите автору.');
  return null;
}

function quizWarning(message) {
  const warning = document.getElementById('missing-branch');
  if (warning) warning.textContent = message;
  else {
    const label = document.createElement('p');
    label.id = 'missing-branch';
    label.setAttribute('role', 'alert');
    label.style.cssText = 'position:fixed;inset:auto 5% 1rem;z-index:2147483647;background:white;color:#732514;padding:12px;pointer-events:none;text-align:center';
    label.textContent = message;
    document.body.appendChild(label);
  }
}
`;
