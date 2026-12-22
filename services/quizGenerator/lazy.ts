import { catalog, templateKey } from '../templates/catalog';
import type { GenerateQuizHtmlInput } from './types';
import { composeHtml } from './compose';

export async function generateQuizHtml(input: GenerateQuizHtmlInput, options: { preview?: boolean } = {}) {
  const templateId = templateKey(input.templateId);
  const template = catalog[templateId];
  const shared = template.engine === 'shared';
  const [html, script] = await Promise.all([
    template.load(),
    shared && !options.preview ? import('../quizEngine').then(module => module.quizEngineScript) : '',
  ]);
  return composeHtml({ ...input, templateId }, options, html.default, shared, script);
}
