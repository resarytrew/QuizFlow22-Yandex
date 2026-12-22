import type { NodeRenderer } from "./types";
import { createActionButton } from "./common";
import { isRenderedNode } from "../hud";
import { getState } from "../state";
import { parseText, sanitizeAssetUrl } from "../sanitize";
import { saveResults } from "../persistence";
import { getDesignSettings } from "../designState";

interface BasicNodeData {
  buttonText?: string;
  characterAvatar?: string;
  characterName?: string;
  characterRole?: string;
  dialogueText?: string;
  duration?: number;
  action?: string;
  onTimeoutNodeId?: string;
  explanation?: string;
}

export const renderDialogue: NodeRenderer = (node, controls, context) => {
  const data = node.data as BasicNodeData;
  const card = document.createElement("div");
  card.className = "dialogue-card";

  const avatarUrl = sanitizeAssetUrl(data.characterAvatar);
  if (avatarUrl) {
    const avatar = document.createElement("img");
    avatar.src = avatarUrl;
    avatar.alt = data.characterName ?? "";
    avatar.className = "dialogue-avatar";
    avatar.loading = "lazy";
    card.appendChild(avatar);
  } else {
    const fallback = document.createElement("div");
    fallback.className = "dialogue-avatar-fallback";
    fallback.textContent = String(data.characterName ?? "П").trim().charAt(0).toUpperCase() || "П";
    card.appendChild(fallback);
  }

  const body = document.createElement("div");
  const meta = document.createElement("div");
  const name = document.createElement("div");
  meta.className = "dialogue-meta";
  name.className = "dialogue-name";
  name.textContent = data.characterName ?? "Персонаж";
  meta.appendChild(name);

  if (data.characterRole) {
    const role = document.createElement("div");
    role.className = "dialogue-role";
    role.textContent = data.characterRole;
    meta.appendChild(role);
  }

  const text = document.createElement("div");
  text.className = "dialogue-text md-content";
  text.innerHTML = parseText(data.dialogueText ?? "");
  body.append(meta, text);
  card.appendChild(body);

  controls.appendChild(card);
  controls.appendChild(createActionButton(data.buttonText ?? "Далее", () => {
    context.continueFrom(node, null);
  }));
};

export const renderTimer: NodeRenderer = (node, controls, context) => {
  const data = node.data as BasicNodeData;
  let seconds = Math.max(0, Number(data.duration ?? 0));
  let finished = false;

  const display = document.createElement("div");
  display.className = "timer-display";
  const value = document.createElement("div");
  value.className = "timer-value";
  value.textContent = String(seconds);
  const label = document.createElement("div");
  label.className = "timer-label";
  label.textContent = "секунд осталось";
  display.append(value, label);
  controls.appendChild(display);

  const timer = setInterval(() => {
    if (!display.isConnected) { clearInterval(timer); return; }
    seconds -= 1;
    value.textContent = String(Math.max(0, seconds));
    if (seconds > 0) return;
    clearInterval(timer);
    if (finished) return;
    finished = true;
    if (data.onTimeoutNodeId) {
      context.navigateTo(data.onTimeoutNodeId);
    } else if (!context.continueFrom(node, "timeout")) {
      context.continueFrom(node, null);
    }
  }, 1000);

  if (data.action !== "wait") {
    controls.appendChild(createActionButton(data.buttonText ?? "Продолжить", () => {
      if (finished) return;
      finished = true;
      clearInterval(timer);
      context.continueFrom(node, null);
    }));
  }
};

export const renderResult: NodeRenderer = (node, controls) => {
  const data = node.data as BasicNodeData;
  const state = getState();
  const resultDesign = getDesignSettings()?.result;
  saveResults((node.data.title as string | undefined) ?? "Финиш");

  const summary = document.createElement("div");
  summary.className = [
    "result-summary",
    `result-preset-${resultDesign?.preset ?? "card"}`,
    `result-score-${resultDesign?.scoreStyle ?? "badge"}`,
  ].join(" ");

  if (resultDesign?.showScore !== false) {
    const score = createResultStat("Очки", String(state.score));
    summary.appendChild(score);
  }
  const steps = createResultStat("Экранов", String(state.path.filter(entry => isRenderedNode(entry.nodeId)).length));
  summary.appendChild(steps);

  controls.appendChild(summary);
  if (resultDesign?.showShare !== false && navigator.share) {
    controls.appendChild(createActionButton("Поделиться", () => {
      void navigator.share({
        title: document.title || "Результат квиза",
        text: `Мой результат: ${state.score}`,
        url: location.href,
      }).catch(() => undefined);
    }));
  }
  const restartButton = createActionButton(
    data.buttonText ?? "Начать заново",
    () => location.reload(),
  );
  controls.appendChild(restartButton);

};

export const renderInfo: NodeRenderer = (node, controls, context) => {
  const data = node.data as BasicNodeData;
  const button = createActionButton(data.buttonText ?? "Далее", () => {
    context.continueFrom(node, null);
  });
  controls.appendChild(button);

};

export const renderFeedback: NodeRenderer = (node, controls, context) => {
  const data = node.data as BasicNodeData;
  if (data.explanation) {
    const bubble = document.createElement("div");
    bubble.className = "feedback-bubble md-content";
    bubble.innerHTML = parseText(data.explanation);
    controls.appendChild(bubble);
  }

  controls.appendChild(createActionButton(data.buttonText ?? "Далее", () => {
    context.continueFrom(node, null);
  }));
};

export const renderDefault: NodeRenderer = (node, controls, context) => {
  const data = node.data as BasicNodeData;
  controls.appendChild(createActionButton(data.buttonText ?? "Далее", () => {
    context.continueFrom(node, null);
  }));
};

function createResultStat(label: string, value: string): HTMLElement {
  const card = document.createElement("div");
  card.className = "result-stat";

  const labelEl = document.createElement("div");
  labelEl.className = "result-stat-label";
  labelEl.textContent = label;

  const valueEl = document.createElement("div");
  valueEl.className = "result-stat-value";
  valueEl.textContent = value;

  card.append(labelEl, valueEl);
  return card;
}
