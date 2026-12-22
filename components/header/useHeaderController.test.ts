import { describe, expect, it, vi } from 'vitest';
import { generateQuizHtml } from '../../services/quizGenerator/lazy';
import { useCanvasStore } from '../../store/useCanvasStore';
import { useQuizDataStore } from '../../store/useQuizDataStore';
import { buildScreenQuizMp4Html } from './useHeaderController';

vi.mock('react-hot-toast', () => ({
  default: {
    error: vi.fn(),
    loading: vi.fn(() => 'toast-id'),
    success: vi.fn(),
  },
}));

vi.mock('../../src/router/useAppNavigation', () => ({
  useAppNavigation: () => ({
    goToBilling: vi.fn(),
    goToEditor: vi.fn(),
  }),
}));

vi.mock('../../services/quizGenerator/lazy', () => ({
  generateQuizHtml: vi.fn(() => '<html>preview</html>'),
}));

vi.mock('../../services/screenQuizVideoExport', () => ({
  estimateScreenQuizVideoDurationMs: vi.fn(() => 1000),
  exportScreenQuizToMp4: vi.fn(),
}));

vi.mock('../../store/useCanvasStore', () => ({
  useCanvasStore: {
    getState: vi.fn(() => ({
      nodes: [{ id: 'q1', type: 'questionNode', data: { question: 'Q' } }],
      edges: [],
    })),
  },
}));

vi.mock('../../store/useQuizDataStore', () => ({
  useQuizDataStore: {
    getState: vi.fn(() => ({
      globalTimer: { enabled: false, duration: 0, onTimeoutNodeId: null },
      designSettings: { screenQuiz: { timerSeconds: 5 } },
      currentQuizId: 'quiz-1',
      templateId: 'screenQuiz',
      currentQuizName: 'Screen quiz',
    })),
  },
}));

describe('buildScreenQuizMp4Html', () => {
  it('uses preview HTML so the captured blob can run through the external template runner', async () => {
    const html = await buildScreenQuizMp4Html();

    expect(html).toBe('<html>preview</html>');
    expect(useCanvasStore.getState).toHaveBeenCalledOnce();
    expect(useQuizDataStore.getState).toHaveBeenCalledOnce();
    expect(generateQuizHtml).toHaveBeenCalledWith({
      nodes: [{ id: 'q1', type: 'questionNode', data: { question: 'Q' } }],
      edges: [],
      globalTimer: { enabled: false, duration: 0, onTimeoutNodeId: null },
      designSettings: { screenQuiz: { timerSeconds: 5 } },
      quizId: null,
      templateId: 'screenQuiz',
      currentQuizName: 'Screen quiz',
    }, { preview: true });
  });
});
