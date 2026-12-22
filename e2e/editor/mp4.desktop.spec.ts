import { test, expect, type Page } from '@playwright/test';
import { isolateBrowser } from '../isolateBrowser';
import { mockApi, quizId } from './fixture';

type CaptureMode = 'allow' | 'deny' | 'no-avc' | 'popup-blocked' | 'no-display';

async function prepareEditor(page: Page, baseURL?: string, mode: CaptureMode = 'allow') {
  const context = page.context();
  await isolateBrowser(page, baseURL);
  await context.route('**/*', route => new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort());
  await mockApi(page, 'screenQuiz', undefined, { screenQuiz: { timerSeconds: 5, introEnabled: false, motion: 'off' } });
  const downloads: string[] = [];
  const encoders: string[] = [];
  page.on('download', download => downloads.push(download.suggestedFilename()));
  page.on('request', req => {
    if (/\/assets\/videoEncoder-[^/]+\.js$/.test(req.url())) encoders.push(req.url());
  });

  // Keep the test track alive in the opener even when the popup disappears.
  // No browser in these scenarios can request access to the real desktop.
  await context.addInitScript((mode: CaptureMode) => {
    type TestWindow = Window & { provideTestStream: () => Promise<MediaStream> };
    if (mode === 'no-avc') Object.defineProperty(window, 'VideoEncoder', {value: undefined});
    if (mode === 'popup-blocked') window.open = () => null;
    const urls = new Set<string>();
    const createUrl = URL.createObjectURL.bind(URL);
    const revokeUrl = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = blob => {
      const url = createUrl(blob);
      if (blob instanceof Blob && blob.type.startsWith('text/html')) {
        urls.add(url);
        document.documentElement.dataset.htmlUrls = String(urls.size);
      }
      return url;
    };
    URL.revokeObjectURL = url => {
      if (urls.delete(url)) document.documentElement.dataset.htmlUrls = String(urls.size);
      revokeUrl(url);
    };
    Object.defineProperty(window, 'provideTestStream', { value: async () => {
      document.documentElement.dataset.captureCalled = 'true';
      if (mode === 'deny') throw new DOMException('Permission denied', 'NotAllowedError');
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const drawing = canvas.getContext('2d')!;
      const stream = canvas.captureStream(30);
      const track = stream.getVideoTracks()[0];
      const stop = track.stop.bind(track);
      const interval = window.setInterval(() => {
        drawing.fillStyle = '#0646bc';
        drawing.fillRect(0, 0, canvas.width, canvas.height);
        drawing.fillStyle = 'white';
        drawing.fillRect(performance.now() / 8 % 600, 40, 40, 40);
      }, 32);
      track.stop = () => {
        clearInterval(interval);
        stop();
        document.documentElement.dataset.stopped = String(track.readyState === 'ended');
      };
      window.addEventListener('end-test-stream', () => track.stop(), { once: true });
      return stream;
    }});
    const synthesize = () => {
      document.documentElement.dataset.captureGesture = String(navigator.userActivation.isActive);
      return (window.opener as TestWindow).provideTestStream();
    };
    Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {value: mode === 'no-display' ? undefined : synthesize});
  }, mode);
  await page.goto('/#/editor/' + quizId);
  await page.getByRole('button', {name:'Открыть меню файла'}).click();
  expect(encoders).toEqual([]);
  const hasEncoder = await page.evaluate(async () => typeof VideoEncoder === 'function' &&
    (await VideoEncoder.isConfigSupported({codec:'avc1.42001f', width:1280, height:720, bitrate:7500000, framerate:30})).supported);
  const open = async () => {
    await page.getByRole('button', {name:/Видео MP4/}).click();
  };
  const verifyFailure = async (message: RegExp, captured = false) => {
    await expect(page.getByText(message)).toBeVisible({timeout: 6000});
    await expect.poll(() => context.pages().length).toBe(1);
    if (mode !== 'no-display') await expect(page.locator('html')).toHaveAttribute('data-html-urls', '0');
    if (captured) await expect(page.locator('html')).toHaveAttribute('data-stopped','true');
    await expect(page.locator('video')).toHaveCount(0);
    await expect(page.getByText('MP4 экспортирован')).toHaveCount(0);
    expect(downloads).toEqual([]);
  };
  const openReady = async () => {
    if (!hasEncoder) {
      await open();
      await verifyFailure(/не поддерживает совместимую MP4/);
      console.log('AVC unavailable. Verified unsupported browser behavior only.');
      return null;
    }
    const recording = page.waitForEvent('popup', {timeout:15000});
    await open();
    const popup = await recording;
    await expect(popup.getByRole('button', {name:'Выбрать окно'})).toBeEnabled({timeout:15000});
    expect(encoders).toHaveLength(1);
    return popup;
  };
  return {open, openReady, verifyFailure};
}

for (const [mode, message] of [
  ['no-display', /не поддерживает захват окна/],
  ['popup-blocked', /заблокировал окно экспорта/],
  ['no-avc', /не поддерживает совместимую MP4/],
] as const) {
  test('screen quiz MP4 avoids capture when ' + mode, async ({page, baseURL}) => {
    const {open, verifyFailure} = await prepareEditor(page, baseURL, mode);
    await open();
    await verifyFailure(message);
    await expect(page.locator('html')).not.toHaveAttribute('data-capture-called', 'true');
  });
}

test('screen quiz MP4 handles permission rejection', async ({page, baseURL}) => {
  const {openReady, verifyFailure} = await prepareEditor(page, baseURL, 'deny');
  const popup = await openReady();
  if (!popup) return;
  await popup.getByRole('button', {name:'Выбрать окно'}).click();
  await verifyFailure(/Не удалось начать захват/);
  await expect(page.locator('html')).toHaveAttribute('data-capture-called', 'true');
});

for (const scenario of ['close before capture', 'stop before playback', 'stop during recording', 'close during recording'] as const) {
  test('screen quiz MP4 cancels on ' + scenario, async ({page, baseURL}) => {
    const {openReady, verifyFailure} = await prepareEditor(page, baseURL);
    const popup = await openReady();
    if (!popup) return;
    const captured = scenario !== 'close before capture';
    if (captured) {
      await popup.getByRole('button', {name:'Выбрать окно'}).click();
      const start = popup.getByRole('button', {name:'Начать запись'});
      await expect(start).toBeEnabled();
      if (scenario.includes('during recording')) {
        await start.click();
        await expect(page.locator('video')).toHaveCount(1);
        await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
      }
    }
    if (scenario.startsWith('close')) await popup.close();
    else await page.evaluate(() => window.dispatchEvent(new Event('end-test-stream')));
    await verifyFailure(scenario.startsWith('close') ? /Окно экспорта .*закрыто/ : /Захват окна остановлен/, captured);
  });
}

test('screen quiz MP4 uses a versioned runner and produces a seekable movie', async ({ page, baseURL }, info) => {
  const {openReady} = await prepareEditor(page, baseURL);
  const popup = await openReady();
  if (!popup) return;
  await popup.getByRole('button', {name:'Выбрать окно'}).click();
  await expect(popup.getByRole('button', {name:'Начать запись'})).toBeVisible();
  expect(await popup.locator('html').getAttribute('data-capture-gesture')).toBe('true');
  const script = popup.locator('script[src]');
  await expect(script).toHaveCount(1);
  await expect(script).toHaveAttribute('src', /\/assets\/__quiz_template_runner_screenQuiz-[a-f0-9]{16}\.js$/);
  const download = page.waitForEvent('download', {timeout:32000});
  await popup.getByRole('button', {name:'Начать запись'}).click();
  await expect(popup.locator('#sq-scene')).toContainText('Какая планета красная?');
  const movie = await download;
  expect(movie.suggestedFilename()).toMatch(/\.mp4$/);
  const path = info.outputPath('screen.mp4');
  await movie.saveAs(path);
  await expect(page.locator('html')).toHaveAttribute('data-stopped','true');
  await expect(page.locator('html')).toHaveAttribute('data-html-urls','0');
  await expect(page.locator('video')).toHaveCount(0);
  expect(popup.isClosed()).toBe(true);
  const input = await page.evaluateHandle(() => document.createElement('input'));
  await input.evaluate(el => { el.type = 'file'; });
  await input.setInputFiles(path);
  const metadata = await input.evaluate(async el => {
    const file = el.files![0];
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => { video.currentTime = video.duration / 2; };
        video.onseeked = () => resolve();
        video.onerror = () => reject(new Error('Cannot decode MP4'));
        video.src = url;
      });
      const frame = document.createElement('canvas').getContext('2d')!;
      frame.drawImage(video, 0, 0);
      const blue = frame.getImageData(10,10,1,1).data[2];
      return {duration:video.duration,width:video.videoWidth,height:video.videoHeight,position:video.currentTime,bytes:file.size,blue};
    } finally { URL.revokeObjectURL(url); }
  });
  console.log('Decoded and seeked MP4', metadata);
  expect(metadata).toMatchObject({width:1280,height:720});
  expect(metadata.duration).toBeGreaterThan(11);
  expect(metadata.position).toBeCloseTo(metadata.duration / 2, 1);
  expect(metadata.blue).toBeGreaterThan(130);
});
