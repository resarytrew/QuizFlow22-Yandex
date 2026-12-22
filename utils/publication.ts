import { publicShareOrigin } from './siteOrigins';
import type { Quiz } from '../types';

export function isInGallery(quiz: Partial<Quiz> | undefined): boolean {
  return quiz?.visibility === 'public' && !!quiz.moderation_status &&
    !['blocked', 'hidden', 'deleted'].includes(quiz.moderation_status) &&
    (quiz.has_published_version ?? (quiz.moderation_status === 'approved'));
}

export function canShareQuiz(quiz: Partial<Quiz>): boolean {
  return isInGallery(quiz) || (quiz.visibility === 'unlisted' &&
    !['blocked','hidden','deleted'].includes(quiz.moderation_status ?? ''));
}

export function publicationMessage(quiz?: Partial<Quiz>): string {
  if (isInGallery(quiz)) return 'Участникам доступна одобренная версия.';
  if (quiz?.moderation_status && ['blocked','hidden','deleted'].includes(quiz.moderation_status))
    return 'Доступ участников приостановлен модератором.';
  if (quiz?.visibility === 'unlisted') return 'Текущая версия доступна по прямой ссылке вне галереи.';
  if (quiz?.visibility === 'private') return 'Квиз доступен только автору.';
  return 'Квиз сейчас недоступен в галерее.';
}

export function playerUrl(id: string) {
  const play = new URL('/play.html', window.location.origin);
  play.searchParams.set('play', id);
  return play.href;
}

export async function shareUrl(id: string, published: boolean) {
  if (!published) return playerUrl(id);
  const card = new URL(`/quizzes/${encodeURIComponent(id)}.html`, publicShareOrigin());
  // Keep sharing functional during a renderer outage or a staged rollout.
  try {
    const response = await fetch(card, {method: 'HEAD', redirect: 'error', signal: AbortSignal.timeout(3500)});
    if (response.status === 200 && response.headers.get('x-potok-page') === 'quiz' &&
        response.headers.get('content-type')?.includes('text/html') &&
        response.headers.get('cache-control')?.includes('no-store')) return card.href;
  } catch { /* Fall back to the interactive link. */ }
  return playerUrl(id);
}

export async function copyShareUrl(url: Promise<string>): Promise<void> {
  // Start writing during the click. WebKit can lose the user gesture while
  // waiting for the renderer, so let the ClipboardItem await the text.
  if (typeof ClipboardItem === 'function' && navigator.clipboard?.write) {
    const text = url.then(value => new Blob([value], { type: 'text/plain' }));
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]);
    return;
  }
  await navigator.clipboard.writeText(await url);
}
