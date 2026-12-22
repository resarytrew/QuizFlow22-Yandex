import { afterEach, describe, expect, it, vi } from 'vitest';
import { createQuizSummary, useQuizDataStore } from './useQuizDataStore';
import { useAuthStore } from './useAuthStore';
import { api } from '../services/apiClient';

const login = (id: string) => useAuthStore.getState().setUser({
  id, email: id + '@example.invalid', authLevel:'normal', role:'user', emailVerified:true,
});
const row = (id: string) => ({
  id:'quiz-' + id, user_id:id, name:'Quiz', is_favorite:false, revision:1,
  visibility:'private', created_at:'2026-01-01', updated_at:'2026-01-01',
  quiz_data: createQuizSummary({id:'q',name:'Quiz',created_at:'',updated_at:''}).quiz_data,
});
afterEach(() => {
  useAuthStore.getState().setUser(null);
  useQuizDataStore.getState().reset();
  vi.restoreAllMocks();
});

describe('quiz list progressive loading', () => {
  it('creates a lightweight placeholder without pretending data is loaded', () => {
    const summary = createQuizSummary({
      id: 'quiz-1',
      user_id: 'user-1',
      name: 'Fast list item',
      created_at: '2026-06-09T00:00:00.000Z',
      updated_at: '2026-06-09T00:00:00.000Z',
    });

    expect(summary.quiz_data_loaded).toBe(false);
    expect(summary.quiz_data.nodes).toEqual([]);
    expect(summary.quiz_data.currentQuizName).toBe('Fast list item');
  });

  it('ignores a late response after an account switch even if the transport ignores abort', async () => {
    login('alice');
    let release!: (data: ReturnType<typeof row>[]) => void;
    const slow = new Promise<ReturnType<typeof row>[]>(resolve => { release = resolve; });
    const list = vi.spyOn(api, 'listQuizzes').mockReturnValueOnce(slow).mockResolvedValueOnce([row('bob')]);
    const original = useQuizDataStore.getState().fetchUserQuizzes();
    login('bob');
    await useQuizDataStore.getState().fetchUserQuizzes();
    expect(list.mock.calls[0][1]?.aborted).toBe(true);
    release([row('alice')]);
    await original;
    expect(useQuizDataStore.getState().userQuizzes.map(q => q.user_id)).toEqual(['bob']);
    expect(useQuizDataStore.getState().isQuizzesLoading).toBe(false);
  });

  it('only loads a graph when opened and invalidates the cache on sign out', async () => {
    login('alice');
    vi.spyOn(api, 'listQuizzes').mockResolvedValue([row('alice'), {...row('alice'),id:'other'}]);
    const load = vi.spyOn(api,'getQuiz').mockResolvedValue(row('alice'));
    const store = useQuizDataStore.getState();
    await store.fetchUserQuizzes();
    expect(load).not.toHaveBeenCalled();
    await store.ensureQuizLoaded('quiz-alice');
    await store.ensureQuizLoaded('quiz-alice');
    expect(load).toHaveBeenCalledTimes(1);
    expect(useQuizDataStore.getState().userQuizzes.map(q=>q.quiz_data_loaded)).toEqual([true,false]);
    useAuthStore.getState().setUser(null);
    expect(useQuizDataStore.getState().userQuizzes).toEqual([]);
    expect(await store.ensureQuizLoaded('quiz-alice')).toBeNull();
  });

  it('keeps an edited graph out of metadata-only updates and reports conflicts', async () => {
    login('alice');
    const quiz = row('alice');
    vi.spyOn(api, 'listQuizzes').mockResolvedValue([quiz]);
    vi.spyOn(api,'getQuiz').mockResolvedValue(quiz);
    const update = vi.spyOn(api,'updateQuiz').mockResolvedValueOnce({...quiz,revision:2})
      .mockRejectedValueOnce(new Error('revision_conflict'));
    const store = useQuizDataStore.getState();
    await store.fetchUserQuizzes();
    const change = {visibility:'private' as const, keywords:['#Тема','тема']};
    expect(await store.updateQuizVisibility(quiz.id, change)).toBe(true);
    expect(update).toHaveBeenCalledWith(quiz.id,{visibility:'private',expected_revision:1,quiz_data:{keywords:['Тема']}});
    expect(await store.updateQuizVisibility(quiz.id, change)).toBe(false);
    expect(update.mock.calls[1][1].expected_revision).toBe(2);
  });
});
