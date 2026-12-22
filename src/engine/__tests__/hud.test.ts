import { beforeEach, describe, expect, it } from 'vitest';
import { updateHUD } from '../hud';
import { buildIndexes } from '../indexing';
import { pushPath, resetState, setCurrentNode } from '../state';
import type { QuizData } from '../types';

describe('HUD presentation metadata', () => {
  beforeEach(() => {
    resetState();
    buildIndexes({ nodes: [], edges: [] });
    document.body.innerHTML = '';
    delete document.body.dataset.quizNodeType;
  });

  it('updates step and segmented progress metadata', () => {
    const quizData: QuizData = {
      nodes: [
        { id: 'info', type: 'infoNode', data: {} },
        { id: 'question', type: 'questionNode', data: {} },
        { id: 'result', type: 'resultNode', data: {} },
        { id: 'alternative', type: 'resultNode', data: {} },
      ],
      edges: [
        { source:'info', target:'question' },
        { source:'question', sourceHandle:'a', target:'result' },
        { source:'question', sourceHandle:'b', target:'alternative' },
      ],
    };
    buildIndexes(quizData);
    setCurrentNode('question');
    pushPath('info');
    pushPath('question');
    document.body.innerHTML = `
      <strong id="quiz-step-current"></strong>
      <strong id="quiz-step-total"></strong>
      <div class="quiz-step"></div>
      <div class="top-progress"><div class="top-progress-track"></div></div>
      <span id="progress-text"></span>
      <div id="top-progress-fill"></div>
    `;

    updateHUD();

    expect(document.querySelector('#quiz-step-current')?.textContent).toBe('2');
    expect(document.querySelector('#quiz-step-total')?.textContent).toBe('3');
    expect(document.querySelector('.quiz-step')?.getAttribute('aria-label')).toBe('Шаг 2 из 3');
    expect(document.querySelector('.top-progress')?.getAttribute('aria-label')).toContain('шаг 2 из 3');
    expect(document.querySelector('#progress-text')?.textContent).toBe('67');
    setCurrentNode('alternative');
    pushPath('alternative');
    updateHUD();
    expect(document.querySelector('#progress-text')?.textContent).toBe('100');
    expect(document.querySelector('.quiz-step')?.getAttribute('aria-label')).toBe('Шаг 3 из 3');
    expect(document.body.dataset.quizNodeType).toBe('resultNode');
    const track = document.querySelector<HTMLElement>('.top-progress-track');
    expect(track?.style.getPropertyValue('--progress-step')).toBe('33.333333333333336%');
  });

  it('shows only the current step while the remaining branch length is unknown', () => {
    buildIndexes({
      nodes:[{id:'q',type:'questionNode',data:{}},{id:'other',type:'infoNode',data:{}},{id:'r',type:'resultNode',data:{}}],
      edges:[{source:'q',target:'other'},{source:'q',target:'r'},{source:'other',target:'q'}],
    });
    document.body.innerHTML = '<div class="top-progress"><div class="top-progress-track"></div><span id="progress-text"></span><span id="progress-unit">%</span></div>';
    for (const id of ['q','other','q']) {
      setCurrentNode(id);
      pushPath(id);
      updateHUD();
    }
    expect(document.querySelector('#progress-unit')?.hasAttribute('hidden')).toBe(true);
    expect(document.querySelector('#progress-text')?.textContent).toBe('Шаг 3');
    expect(document.querySelector('.top-progress')?.getAttribute('aria-label')).toContain('шаг 3');
    setCurrentNode('r');
    pushPath('r');
    updateHUD();
    expect(document.querySelector('#progress-unit')?.hasAttribute('hidden')).toBe(false);
    expect(document.querySelector('#progress-text')?.textContent).toBe('100');
  });
});
