import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  buildCaptureHintHtml,
  buildScreenQuizDisplayMediaOptions,
  canEncodeSeekableMp4,
  estimateScreenQuizVideoDurationMs,
  exportScreenQuizToMp4,
  hasScreenQuizPlaybackStarted,
  resolveScreenQuizCaptureAssetUrls,
  sanitizeVideoFileName,
} from './screenQuizVideoExport';

describe('screenQuizVideoExport', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sanitizes MP4 filenames for browser downloads', () => {
    expect(sanitizeVideoFileName('  Урок: <Верно/Неверно>?  ')).toBe('Урок- -Верно-Неверно--');
    expect(sanitizeVideoFileName('...')).toBe('screen-quiz');
  });

  it('treats unavailable WebCodecs AVC encoding as unsupported for indexed MP4 export', async () => {
    vi.stubGlobal('VideoEncoder', undefined);

    await expect(canEncodeSeekableMp4()).resolves.toBe(false);
  });

  it('never tries to capture without a display API', async () => {
    vi.stubGlobal('navigator', { mediaDevices: {} });
    const open = vi.fn();
    vi.stubGlobal('open', open);
    await expect(exportScreenQuizToMp4({ htmlContent: '', fileName: 'test', durationMs: 1000 }))
      .rejects.toThrow('не поддерживает захват окна');
    expect(open).not.toHaveBeenCalled();
  });

  it('opens synchronously and disposes the hint when template loading fails', async () => {
    const close = vi.fn();
    const revokeObjectURL = vi.fn();
    const getDisplayMedia = vi.fn();
    vi.stubGlobal('navigator', { mediaDevices: { getDisplayMedia } });
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:hint', revokeObjectURL });
    const open = vi.fn(() => ({ closed: false, close }));
    vi.stubGlobal('open', open);
    const pending = exportScreenQuizToMp4({
      htmlContent: async () => { throw new Error('template unavailable'); },
      fileName: 'test', durationMs: 1000,
    });
    expect(open).toHaveBeenCalledOnce();
    await expect(pending).rejects.toThrow('template unavailable');
    expect(close).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:hint');
    expect(getDisplayMedia).not.toHaveBeenCalled();
  });

  it('builds a CSP-isolated capture hint without scripts', () => {
    const html = buildCaptureHintHtml(1280, 720);

    expect(html).toContain('Content-Security-Policy');
    expect(html).toContain("default-src 'none'");
    expect(html).toContain("style-src 'unsafe-inline'");
    expect(html).not.toMatch(/<script[\s>]/i);
  });

  it('requests window audio when capturing the screen quiz for MP4 export', () => {
    const options = buildScreenQuizDisplayMediaOptions(1920, 1080);

    expect(options.video).toMatchObject({
      width: { ideal: 1920 },
      height: { ideal: 1080 },
      frameRate: { ideal: 30, max: 30 },
    });
    expect(options.audio).toMatchObject({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    });
  });

  it('uses absolute preview runner urls for blob-backed MP4 capture windows', () => {
    const html = [
      '<html><body>',
      '<script type="module" src="/assets/__quiz_template_runner.js"></script>',
      '<script defer src="/assets/__quiz_template_runner_screenQuiz-abcdef0123456789.js"></script>',
      '<script type="module" src="/assets/__quiz_engine.js"></script>',
      '<script type="module" src="/assets/__quiz_template_runner-0123456789abcdef.js"></script>',
      '</body></html>',
    ].join('');

    expect(resolveScreenQuizCaptureAssetUrls(html, 'https://quiz.example')).toContain(
      'src="https://quiz.example/assets/__quiz_template_runner_screenQuiz-abcdef0123456789.js"',
    );
    expect(resolveScreenQuizCaptureAssetUrls(html, 'https://quiz.example')).toContain(
      'src="https://quiz.example/assets/__quiz_template_runner.js"',
    );
    expect(resolveScreenQuizCaptureAssetUrls(html, 'https://quiz.example')).toContain(
      'src="https://quiz.example/assets/__quiz_engine.js"',
    );
    expect(resolveScreenQuizCaptureAssetUrls(html, 'https://quiz.example')).toContain(
      'src="https://quiz.example/assets/__quiz_template_runner-0123456789abcdef.js"',
    );
  });

  it('detects when the screen quiz scene has actually rendered before recording', () => {
    document.body.innerHTML = '<section id="sq-scene"></section>';
    expect(hasScreenQuizPlaybackStarted(document)).toBe(false);

    document.body.innerHTML = '<section id="sq-scene"><article class="sq-recording-gate"></article></section>';
    expect(hasScreenQuizPlaybackStarted(document)).toBe(false);

    document.body.innerHTML = '<section id="sq-scene"><article class="sq-content"></article></section>';
    expect(hasScreenQuizPlaybackStarted(document)).toBe(true);
  });

  it('estimates full screen quiz playback duration from visible nodes only', () => {
    const duration = estimateScreenQuizVideoDurationMs(
      [
        { id: 'start', type: 'startNode', data: {} },
        { id: 'logic', type: 'scoreNode', data: { value: 10 } },
        {
          id: 'q1',
          type: 'questionNode',
          data: {
            screenQuiz: { timerSeconds: 5, transitionEffect: 'glitch-cut', introEnabled: false },
            answers: [
              { id: 'true', text: 'Верно', isCorrect: true },
              { id: 'false', text: 'Неверно' },
            ],
          },
        },
        {
          id: 'q2',
          type: 'questionNode',
          data: {
            answers: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B', isCorrect: true },
            ],
          },
        },
      ],
      { screenQuiz: { timerSeconds: 7, transitionEffect: 'pixel-dissolve', introEnabled: false } },
    );

    expect(duration).toBe(5_000 + 1_180 + 280 + 7_000 + 1_180 + 380 + 900);
  });

  it('includes screen quiz intro timing in exported video duration', () => {
    const duration = estimateScreenQuizVideoDurationMs(
      [
        {
          id: 'q1',
          type: 'questionNode',
          data: {
            question: 'Read me',
            answers: [
              { id: 'a', text: 'A' },
              { id: 'b', text: 'B', isCorrect: true },
            ],
          },
        },
      ],
      {
        screenQuiz: {
          timerSeconds: 5,
          introEnabled: true,
          introTiming: 'manual',
          introQuestionMs: 800,
          introAnswerMs: 600,
          introGapMs: 0,
        },
      },
    );

    expect(duration).toBe(800 + 600 + 600 + 5_000 + 1_180 + 340 + 900);
  });

  it('uses manual montage timeline segments when estimating MP4 duration', () => {
    const duration = estimateScreenQuizVideoDurationMs(
      [
        {
          id: 'q1',
          type: 'questionNode',
          data: {
            answers: [
              { id: 'a', text: 'A', isCorrect: true },
              { id: 'b', text: 'B' },
            ],
          },
        },
      ],
      {
        screenQuiz: {
          timelineMode: 'timeline',
          timerSeconds: 5,
          holdSeconds: 1.5,
          revealSeconds: 2.2,
          transitionMs: 640,
          introEnabled: false,
        },
      },
    );

    expect(duration).toBe(1_500 + 5_000 + 2_200 + 640 + 900);
  });
});
