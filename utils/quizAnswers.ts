import { choicePort } from '../src/engine/choiceHandle.js';
import type { Answer } from '../types';

export function isAnswer(value: unknown): value is Answer {
  return !!value && typeof value === 'object' && 'id' in value && 'text' in value &&
    typeof value.id === 'string' && typeof value.text === 'string';
}

// Reject malformed input at the file boundary. Empty fields in an otherwise
// editable draft can still be fixed by its author before publication.
export function hasAnswerShape(data: Record<string, unknown>): boolean {
  const { answers, correctOptions } = data;
  return (answers === undefined || (Array.isArray(answers) && answers.every(isAnswer))) &&
    (correctOptions === undefined || (Array.isArray(correctOptions) &&
      correctOptions.every(value => typeof value === 'string')));
}

export function readAnswers(data: Record<string, unknown>): Answer[] {
  return Array.isArray(data.answers) ? data.answers.filter(isAnswer) : [];
}

export function choiceErrors(data: Record<string, unknown>, answers: Answer[]): string[] {
  const ids = new Set(answers.map(answer => answer.id));
  const options = Array.isArray(data.correctOptions) ? data.correctOptions : [];
  const errors: string[] = [];
  if (new Set(options).size !== options.length || options.some(id => !ids.has(id))) {
    errors.push('Проверьте список правильных ответов. В нём есть повторы или удалённые варианты.');
  }
  const min = data.minSelections ?? 0;
  const max = data.maxSelections ?? answers.length;
  if (typeof min !== 'number' || typeof max !== 'number' || !Number.isInteger(min) ||
      !Number.isInteger(max) || min < 0 || max < 1 || min > max || min > answers.length ||
      (options.length && (min > options.length || max < options.length))) {
    errors.push('Проверьте ограничения выбора. Участник должен иметь возможность выбрать все правильные варианты.');
  }
  return errors;
}

// For a given number of hits only two cases can produce different ports:
// selecting exactly that set, or including an extra wrong answer. Avoid
// enumerating all subsets of a potentially large list.
export function choiceOutputs(data: Record<string, unknown>, handles: Array<string | null | undefined>) {
  const answers = readAnswers(data);
  const count = Array.isArray(data.correctOptions) ? new Set(data.correctOptions).size : 0;
  const min = Math.max(0, Number(data.minSelections ?? 0));
  const max = Math.min(answers.length, Number(data.maxSelections ?? answers.length));
  const outputs = new Map<string, string>();
  for (let hits = Math.max(0, min - (answers.length - count)); hits <= Math.min(max, count); hits++) {
    const low = Math.max(hits, min);
    const high = Math.min(hits + answers.length - count, max);
    if (low > high) continue;
    for (const total of [low, high]) {
      const { handle } = choicePort(count, hits, total, handles);
      const label = handle === 'next' ? 'Далее' : handle === 'correct' ? 'Верный ответ'
        : handle === 'incorrect' || handle === 'correct-0' ? 'Неверный ответ' : 'Верных ответов: ' + hits;
      outputs.set(handle, label);
    }
  }
  return Array.from(outputs, ([id, label]) => ({ id, label }));
}
