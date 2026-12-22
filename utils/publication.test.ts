import { afterEach, describe, it, expect, vi } from 'vitest';
import { canShareQuiz, isInGallery, publicationMessage, shareUrl } from './publication';

afterEach(() => vi.unstubAllGlobals());

const approved = { visibility:'public' as const, moderation_status:'approved', has_published_version:true };
describe('participant access follows the reviewed snapshot', () => {
  it('separates the status of an edit from the published version', () => {
    for (const moderation_status of ['approved','unreviewed','reviewing','rejected']) {
      const quiz = { ...approved, moderation_status };
      expect(isInGallery(quiz)).toBe(true);
      expect(publicationMessage(quiz)).toContain('одобренная версия');
      expect(canShareQuiz({...quiz,has_published_version:false})).toBe(false);
    }
    expect(canShareQuiz({...approved,visibility:'private'})).toBe(false);
    expect(publicationMessage({...approved,visibility:'private'})).toContain('автору');
    expect(canShareQuiz({...approved,visibility:'unlisted'})).toBe(true);
    expect(publicationMessage({...approved,visibility:'unlisted'})).toContain('прямой ссылке');
    expect(isInGallery({...approved,visibility:'unlisted'})).toBe(false);
  });
  it.each(['blocked','hidden','deleted'])('honors %s for public and unlisted links', moderation_status => {
    for (const visibility of ['public','unlisted'] as const) {
      const quiz = { ...approved, moderation_status, visibility };
      expect(canShareQuiz(quiz)).toBe(false);
      expect(publicationMessage(quiz)).toContain('приостановлен');
    }
  });
  it('shares a live HTML card, falling back to the player for an outage or SPA rewrite', async () => {
    const head = vi.fn()
      .mockResolvedValueOnce(new Response(null,{headers:{'X-Potok-Page':'quiz','Content-Type':'text/html','Cache-Control':'no-store'}}))
      .mockResolvedValueOnce(new Response(null,{headers:{'Content-Type':'text/html','Cache-Control':'no-store'}}))
      .mockResolvedValueOnce(new Response(null,{headers:{'Content-Type':'text/html'}}))
      .mockResolvedValueOnce(new Response(null,{status:503}))
      .mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('fetch', head);
    expect(await shareUrl('quiz',false)).toBe(location.origin + '/play.html?play=quiz');
    expect(head).not.toHaveBeenCalled();
    expect(await shareUrl('quiz',true)).toBe(location.origin + '/quizzes/quiz.html');
    expect(head.mock.calls[0][1].method).toBe('HEAD');
    for (let i = 0; i < 4; i++) expect(await shareUrl('quiz',true)).toBe(location.origin + '/play.html?play=quiz');
  });
});
