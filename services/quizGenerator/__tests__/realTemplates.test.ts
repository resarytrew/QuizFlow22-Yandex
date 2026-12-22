import { Script } from 'node:vm';
import { generateQuizHtml } from '../index';
import { generateQuizHtml as generateLazy } from '../lazy';
import type { QuizTemplateId } from '../../../types';
import { describe, expect, it } from "vitest";
import { templates } from "../../templates";
import { renderTemplate } from "../renderTemplate";

const QUIZ_DATA = JSON.stringify({
  nodes: [{ id: "start", type: "startNode", data: { title: "Loaded quiz" } }],
  edges: [],
  currentQuizName: "Imported quiz",
});

const executableInlineScript =
  /<script(?![^>]*\bsrc\s*=)(?![^>]*\btype\s*=\s*["']application\/json["'])[^>]*>[\s\S]*?<\/script>/i;

describe("real quiz templates in preview mode", () => {
  it.each(Object.entries(templates))(
    "renders quiz data and CSP-safe scripts for %s",
    (templateId, templateInfo) => {
      const html = renderTemplate(
        templateInfo.template,
        QUIZ_DATA,
        "window.__sharedQuizEngineStarted = true;",
        { preview: true, templateId, injectEngine: templateInfo.engine === 'shared' },
      );

      expect(html).toContain("Imported quiz");
      expect(html).not.toContain("%%QUIZ_DATA_INJECTION%%");
      expect(html).not.toContain("%%QUIZ_SCRIPT%%");
      expect(html).not.toMatch(executableInlineScript);
      expect(html).not.toContain('src="https://cdn.jsdelivr.net');
      expect(html).not.toContain('src="https://cdnjs.cloudflare.com');

      if (templateInfo.template.includes("%%QUIZ_SCRIPT%%")) {
        expect(html).toContain('src="/assets/__quiz_engine.js"');
        expect(html).not.toContain('src="/assets/__quiz_template_runner.js"');
      } else {
        expect(html).not.toContain('data-quiz-inline-script');
        expect(html).toContain('id="quiz-data"');
        expect(html).toContain(`src="/assets/__quiz_template_runner_${templateId}.js"`);
        expect(html).not.toContain('src="/assets/__quiz_engine.js"');
      }
    },
  );
});

describe.each(Object.entries(templates))('compiled runners %s', (templateId, info) => {
  it.each([false, true])('matches the on-demand generator, preview %s', async preview => {
    const input = {templateId: templateId as QuizTemplateId, nodes: [], edges: []};
    expect(await generateLazy(input, {preview})).toBe(generateQuizHtml(input, {preview}));
  });
  it.each([false, true])('compiles the generated scripts, preview %s', preview => {
    const html = generateQuizHtml({templateId: templateId as QuizTemplateId, nodes: [], edges: []}, {preview});
    const doc = new DOMParser().parseFromString(html,'text/html');
    const code = [...Array.from(doc.querySelectorAll('script:not([src])'))].flatMap(s => {
      expect(s.hasAttribute('data-quiz-inline-script')).toBe(false);
      return s.getAttribute('type') === 'application/json' ? [] : [s.textContent || ''];
    });
    for (const source of code) expect(() => new Script(source)).not.toThrow();
    expect(info.template.includes('%%QUIZ_SCRIPT%%')).toBe(info.engine === 'shared');
    if (preview) {
      expect(doc.querySelectorAll('script[src]')).toHaveLength(1);
      expect(doc.querySelectorAll('script#quiz-data')).toHaveLength(1);
      expect(code).toHaveLength(0);
      expect(JSON.parse(doc.getElementById('quiz-data')?.textContent ?? '{}')).toMatchObject({templateId, nodes: [], edges: []});
    } else {
      expect(code.length).toBeGreaterThan(0);
      expect(html.includes('Данные квиза не найдены.')).toBe(info.engine === 'shared');
    }
  });
});
