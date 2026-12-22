import { choiceHandle } from '../choiceHandle.js';
import { edgesFrom } from '../indexing';
import type { Answer } from "../types";
import type { NodeRenderer } from "./types";
import { createActionButton } from "./common";
import { parseText } from "../sanitize";
import { getDesignSettings } from "../designState";

interface ChoiceData {
  answers?: Answer[];
  options?: Answer[];
  correctOptions?: string[];
  minSelections?: number;
  maxSelections?: number;
  buttonText?: string;
  timer?: number;
  soundSettings?: {
    onButtonPress?: string;
  };
}

function markerFor(index: number): string {
  const markerStyle = getDesignSettings()?.answerCards?.markerStyle ?? "letters";
  if (markerStyle === "none") return "";
  if (markerStyle === "numbers") return String(index + 1);
  return index < 26 ? String.fromCharCode(65 + index) : String(index + 1);
}

function createAnswerButton(
  answer: Answer,
  index: number,
  selected = false,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  const answerStyle = getDesignSettings()?.answerCards?.style ?? "card";
  const markerStyle = getDesignSettings()?.answerCards?.markerStyle ?? "letters";
  button.className = [
    "option",
    `option-style-${answerStyle}`,
    markerStyle === "none" ? "option-no-marker" : "",
    selected ? "selected" : "",
  ].filter(Boolean).join(" ");
  button.style.setProperty("--control-index", String(index));
  button.setAttribute("aria-pressed", String(selected));

  const markerText = markerFor(index);
  if (markerText) {
    const marker = document.createElement("span");
    marker.className = "option-marker";
    marker.textContent = markerText;
    button.appendChild(marker);
  }

  const copy = document.createElement("span");
  copy.className = "option-copy md-content";
  copy.innerHTML = parseText(answer.text ?? "");

  button.appendChild(copy);
  return button;
}

export const renderQuestion: NodeRenderer = (node, controls, context) => {
  const data = node.data as ChoiceData;
  const buttons: HTMLButtonElement[] = [];

  (data.answers ?? data.options ?? []).forEach((answer, index) => {
    const button = createAnswerButton(answer, index);
    button.addEventListener("click", () => {
      button.classList.add("selected", "confirm-flash");
      button.setAttribute("aria-pressed", "true");
      for (const item of buttons) item.disabled = true;

      context.playSound(
        answer.isCorrect ? "correctAnswer" : "incorrectAnswer",
        data.soundSettings?.onButtonPress,
      );
      setTimeout(() => {
        if (context.continueFrom(node, answer.id ?? String(index))) return;
        button.classList.remove("selected", "confirm-flash");
        button.setAttribute("aria-pressed", "false");
        for (const item of buttons) item.disabled = false;
      }, 260);
    });
    buttons.push(button);
    controls.appendChild(button);
  });

};

export const renderMultipleChoice: NodeRenderer = (node, controls, context) => {
  const data = node.data as ChoiceData;
  const selected = new Set<string>();
  const answers = data.answers ?? [];
  const min = Math.max(0, Number(data.minSelections ?? 0));
  const max = Math.max(min, Number(data.maxSelections ?? answers.length));
  let confirmButton: HTMLButtonElement | null = null;

  const updateConfirm = () => {
    if (!confirmButton) return;
    confirmButton.disabled = selected.size < min || selected.size > max;
  };

  answers.forEach((answer, index) => {
    const answerId = String(answer.id ?? index);
    const button = createAnswerButton(answer, index);
    button.addEventListener("click", () => {
      if (selected.has(answerId)) {
        selected.delete(answerId);
        button.classList.remove("selected");
        button.setAttribute("aria-pressed", "false");
      } else {
        if (selected.size >= max) return;
        selected.add(answerId);
        button.classList.add("selected");
        button.setAttribute("aria-pressed", "true");
      }
      updateConfirm();
    });
    controls.appendChild(button);
  });

  confirmButton = createActionButton(data.buttonText ?? "Подтвердить", () => {
    if (selected.size < min || selected.size > max) return;
    const handles = (edgesFrom[node.id] ?? []).map(edge => edge.sourceHandle);
    const { handle, exact } = choiceHandle(data, selected, handles);
    context.playSound(exact ? "correctAnswer" : "incorrectAnswer");
    context.continueFrom(node, handle);
  });
  updateConfirm();
  controls.appendChild(confirmButton);

};
