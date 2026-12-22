import { RENDERED_TYPES } from './constants';
import { edgesFrom, nodeById } from './indexing';
import { getState } from './state';

const RING_CIRCUMFERENCE = 125.66;
const NAME_KEYS = ['playerName', 'player_name', 'userName', 'username', 'name', 'Имя', 'имя'];
let lastProgress = -1;
let lastAchievementCount = 0;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function updateHUD(): void {
  const state = getState();

  updateScore(state.score);
  updatePresentationContext();
  updateName();
  updateAchievements();
  updateVariables();
}

// The number of screens in a graph is not the length of a participant's route.
// Count a known suffix without running conditions, mutating scores or visiting loops.
function remainingSteps(start: string): number | null {
  const visited = new Set<string>();
  let id = start;
  let count = 0;
  while (nodeById[id] && !visited.has(id)) {
    const node = nodeById[id];
    if (node.type === 'resultNode') return count;
    if (node.type === 'groupNode') return null;
    visited.add(id);
    const targets = node.type === 'goToNode' && node.data.targetNodeId
      ? [node.data.targetNodeId]
      : [...new Set((edgesFrom[id] ?? []).map(edge => edge.target))];
    if (targets.length !== 1) {
      // Multiple alternative final screens are a single remaining step.
      return targets.length > 1 && targets.every(key => nodeById[key]?.type === 'resultNode')
        ? count + 1 : null;
    }
    id = targets[0];
    if (isRenderedNode(id)) count++;
  }
  return null;
}

function updatePresentationContext(): void {
  const state = getState();
  const id = state.currentNodeId ?? '';
  const currentNode = nodeById[id];
  const currentStep = Math.max(1, state.path.filter(entry => isRenderedNode(entry.nodeId)).length);
  const remaining = remainingSteps(id);
  const totalSteps = remaining === null ? null : currentStep + remaining;
  const label = totalSteps === null ? String(currentStep) : `${currentStep} из ${totalSteps}`;
  updateProgress(currentStep, totalSteps);

  const currentStepEl = document.getElementById('quiz-step-current');
  const totalStepsEl = document.getElementById('quiz-step-total');
  const stepContainer = document.querySelector('.quiz-step');
  const progress = document.querySelector('.top-progress');
  const progressTrack = document.querySelector('.top-progress-track');

  if (currentStepEl) currentStepEl.textContent = String(currentStep);
  if (totalStepsEl) totalStepsEl.textContent = totalSteps === null ? '' : String(totalSteps);

  if (stepContainer instanceof HTMLElement) {
    stepContainer.setAttribute('aria-label', `Шаг ${label}`);
  }
  if (progress instanceof HTMLElement) {
    progress.setAttribute('aria-label', `Прогресс прохождения: шаг ${label}`);
  }
  if (progressTrack instanceof HTMLElement) {
    progressTrack.hidden = totalSteps === null;
    const visibleSegments = Math.min(totalSteps ?? 1, 8);
    progressTrack.style.setProperty('--progress-step', `${100 / visibleSegments}%`);
  }
  if (currentNode) document.body.dataset.quizNodeType = currentNode.type;
}

export function isRenderedNode(nodeId: string): boolean {
  const node = nodeById[nodeId];
  return Boolean(node && (RENDERED_TYPES as readonly string[]).includes(node.type));
}

function updateScore(score: number): void {
  const scoreEl = document.getElementById('hud-score');
  if (!scoreEl) return;

  const current = parseInt(scoreEl.textContent ?? "", 10) || 0;
  if (current !== score) addPulse(scoreEl.closest('.stat-card') ?? scoreEl);
  animateValue(scoreEl, current, score, 500);
}

function updateProgress(step: number, total: number | null): void {
  const progress = total === null ? 0 : step === total ? 100 : Math.min(99, Math.round(step / total * 100));
  const unit = document.getElementById('progress-unit');
  if (unit) unit.hidden = total === null;
  const topText = document.getElementById('progress-text');
  const sideText = document.getElementById('progress-text-sidebar');
  const topFill = document.getElementById('top-progress-fill');
  const ring = document.getElementById('progress-ring') as SVGCircleElement | null;

  if (topText) topText.textContent = total === null ? `Шаг ${step}` : String(progress);
  if (sideText) sideText.textContent = total === null ? `Шаг ${step}` : `${progress}%`;
  if (topFill) topFill.style.width = `${progress}%`;
  if (ring) {
    const offset = RING_CIRCUMFERENCE - (RING_CIRCUMFERENCE * progress) / 100;
    ring.style.strokeDashoffset = String(offset);
  }

  if (lastProgress !== -1 && progress !== lastProgress) {
    const ringContainer = document.querySelector('.progress-ring-container');
    const topProgress = document.querySelector('.top-progress');
    if (ringContainer instanceof HTMLElement) addPulse(ringContainer);
    if (topProgress instanceof HTMLElement) addPulse(topProgress);
  }
  lastProgress = progress;
}

function updateName(): void {
  const state = getState();
  const nameEl = document.getElementById('hud-name');
  const avatarFallback = document.getElementById('hud-avatar-fallback');

  const key = NAME_KEYS.find((candidate) => state.variables[candidate] !== undefined);
  const value = key ? state.variables[key] : undefined;
  const next = value === undefined || value === '' ? 'Гость' : String(value);
  if (nameEl && nameEl.textContent !== next) {
    nameEl.textContent = next;
    addPulse(nameEl.closest('.stat-card') ?? nameEl);
  }
  if (avatarFallback) {
    avatarFallback.textContent = next.trim().charAt(0).toUpperCase() || 'Г';
  }
}

function updateAchievements(): void {
  const state = getState();
  const count = document.getElementById('ach-count');
  const list = document.getElementById('achievements-list');
  if (count) count.textContent = String(state.achievements.length);

  if (state.achievements.length < lastAchievementCount) {
    lastAchievementCount = state.achievements.length;
  } else if (state.achievements.length > lastAchievementCount) {
    const newest = state.achievements[state.achievements.length - 1];
    if (newest) showAchievementToast(newest);
    addPulse(count ?? list);
    lastAchievementCount = state.achievements.length;
  }

  if (!list) return;

  const slotCount = Math.max(4, state.achievements.length);
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < slotCount; index += 1) {
    const title = state.achievements[index];
    const slot = document.createElement('div');
    slot.className = `ach-slot${title ? ' unlocked' : ''}`;
    slot.textContent = title ? String(index + 1) : '';

    const tooltip = document.createElement('span');
    tooltip.className = 'tooltip';
    tooltip.textContent = title ?? 'Пока закрыто';
    slot.appendChild(tooltip);
    fragment.appendChild(slot);
  }

  list.replaceChildren(fragment);
}

function updateVariables(): void {
  const state = getState();
  const container = document.getElementById('hud-variables-container');
  const list = document.getElementById('hud-variables-list');
  if (!container || !list) return;

  const hiddenKeys = new Set(NAME_KEYS.map((key) => key.toLowerCase()));
  hiddenKeys.add('score');

  const entries = Object.entries(state.variables)
    .filter(([key]) => !hiddenKeys.has(key.toLowerCase()))
    .slice(0, 8);

  container.classList.toggle('hidden', entries.length === 0);
  if (entries.length === 0) {
    list.replaceChildren();
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const [key, value] of entries) {
    const row = document.createElement('div');
    row.className = 'var-card';

    const name = document.createElement('span');
    name.className = 'var-name';
    name.textContent = key;

    const renderedValue = document.createElement('span');
    renderedValue.className = 'var-value';
    renderedValue.textContent = formatValue(value);

    row.append(name, renderedValue);
    fragment.appendChild(row);
  }

  list.replaceChildren(fragment);
}

function addPulse(target: Element | null): void {
  if (!(target instanceof HTMLElement)) return;
  target.classList.remove('hud-pulse');
  void target.offsetWidth;
  target.classList.add('hud-pulse');
}

function showAchievementToast(title: string): void {
  let toast = document.getElementById('achievement-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'achievement-toast';
    toast.className = 'achievement-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');

    const label = document.createElement('div');
    label.className = 'achievement-toast-title';
    label.textContent = 'Достижение открыто';

    const copy = document.createElement('div');
    copy.className = 'achievement-toast-copy';

    toast.append(label, copy);
    document.body.appendChild(toast);
  }

  const copy = toast.querySelector('.achievement-toast-copy');
  if (copy) copy.textContent = title;

  if (toastTimer) clearTimeout(toastTimer);
  requestAnimationFrame(() => toast?.classList.add('show'));
  toastTimer = setTimeout(() => {
    toast?.classList.remove('show');
  }, 2800);
}

function formatValue(value: string | number | boolean): string {
  if (typeof value === 'boolean') return value ? 'да' : 'нет';
  return String(value);
}

function animateValue(
  el: HTMLElement,
  start: number,
  end: number,
  duration: number,
): void {
  if (start === end) {
    el.textContent = String(end);
    return;
  }

  const startTime = performance.now();

  function step(now: number): void {
    const progress = Math.min((now - startTime) / duration, 1);
    el.textContent = String(Math.round(start + (end - start) * progress));
    if (progress < 1) requestAnimationFrame(step);
  }

  requestAnimationFrame(step);
}
