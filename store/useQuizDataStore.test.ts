import {api} from '../services/apiClient';
import {useAuthStore} from './useAuthStore';
import type {PublicQuiz} from '../types';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Quiz } from '../types';
import { buildCurrentQuizData, useQuizDataStore } from './useQuizDataStore';
import { useCanvasStore } from './useCanvasStore';

describe('useQuizDataStore quiz settings compatibility', () => {
  beforeEach(() => {
    useQuizDataStore.getState().reset();
  });

  it('merges partial legacy design settings with current defaults', () => {
    const quiz = {
      id: 'quiz-1',
      user_id: 'user-1',
      name: 'Legacy quiz',
      created_at: '',
      updated_at: '',
      visibility: 'private',
      quiz_data: {
        nodes: [],
        edges: [],
        designSettings: {
          background: { color: '#abcdef' },
        },
        globalTimer: { enabled: true },
        templateId: 'science',
      },
    } as unknown as Quiz;

    useQuizDataStore.getState().loadQuiz(quiz);

    const state = useQuizDataStore.getState();
    expect(state.designSettings.background.color).toBe('#abcdef');
    expect(state.designSettings.background.overlayOpacity).toBe(0);
    expect(state.designSettings.buttons.backgroundColor).toBe('#2f5d50');
    expect(state.designSettings.answerCards.borderRadius).toBe(18);
    expect(state.designSettings.sound.volume).toBe(0.5);
    expect(state.globalTimer).toEqual({
      enabled: true,
      duration: 0,
      onTimeoutNodeId: null,
    });
  });

  it('loads a legacy themed project into the default template and retains its recovery copy through save payload construction', () => {
    const original = {
      templateId: 'importantTalks',
      nodes: [{ id: 'q', type: 'questionNode', position: { x: 5, y: 7 }, data: { question: 'Q', answers: [{ id: 'a', text: 'A' }], importantTalks: { correctText: 'explanation' } } }],
      edges: [{ id: 'e', source: 'q', sourceHandle: 'a', target: 'result' }],
      globalTimer: { enabled: true, duration: 42, onTimeoutNodeId: null },
      designSettings: {},
    };
    useQuizDataStore.getState().loadQuiz({ id: 'legacy', user_id: 'u', name: 'Legacy', created_at: '', updated_at: '', quiz_data: original } as unknown as Quiz);
    expect(useQuizDataStore.getState().templateId).toBe('default');
    expect(useCanvasStore.getState().edges[0].sourceHandle).toBe('a');
    const saved = buildCurrentQuizData();
    expect(saved.legacyThemeMigration?.original).toEqual(original);
    expect(saved.legacyThemeMigration?.unsupportedPaths).toContain('nodes.q.importantTalks.correctText');
    expect(saved.globalTimer.duration).toBe(42);
  });

  it('falls back to the default template for invalid database values', () => {
    const quiz = {
      id: 'quiz-2',
      user_id: 'user-1',
      name: 'Invalid template',
      created_at: '',
      updated_at: '',
      quiz_data: {
        nodes: [],
        edges: [],
        templateId: 'unknown-template',
      },
    } as unknown as Quiz;

    useQuizDataStore.getState().loadQuiz(quiz);
    expect(useQuizDataStore.getState().templateId).toBe('default');
  });
});

it('fetches the full source before copying a gallery summary',async()=>{
 const state=useAuthStore.getState();
 const auth=vi.spyOn(useAuthStore,'getState').mockReturnValue({...state,session:{user:{id:'test-user'}}} as ReturnType<typeof useAuthStore.getState>);
 const full={id:'source',name:'Source',visibility:'public',is_favorite:false,created_at:'',updated_at:'',quiz_data:{nodes:[],edges:[],templateId:'default',description:'Full content',globalTimer:useQuizDataStore.getState().globalTimer,designSettings:useQuizDataStore.getState().designSettings}};
 const get=vi.spyOn(api,'getQuiz').mockResolvedValue(full as Awaited<ReturnType<typeof api.getQuiz>>);
 const create=vi.spyOn(api,'createQuiz').mockResolvedValue({...full,id:'copy'} as Awaited<ReturnType<typeof api.createQuiz>>);
 try{
  await useQuizDataStore.getState().cloneAndEditPublicQuiz({id:'source',name:'Source',is_summary:true,quiz_data:{nodes:[],edges:[]}} as unknown as PublicQuiz);
  expect(get).toHaveBeenCalledOnce();
  expect(get).toHaveBeenCalledWith('source', 'player');
  expect(create).toHaveBeenCalledWith(expect.objectContaining({quiz_data:full.quiz_data,visibility:'private'}));
 }finally{auth.mockRestore();get.mockRestore();create.mockRestore();}
});

it('keeps pending public quizzes unpublished in the user list', async () => {
  const { createQuizSummary } = await import('./useQuizDataStore');
  const row = { id: 'pending', name: 'Pending', created_at: '', updated_at: '', visibility: 'public' };
  expect(createQuizSummary({ ...row, moderation_status: 'unreviewed' }).is_published).toBe(false);
  expect(createQuizSummary({ ...row, moderation_status: 'approved' }).is_published).toBe(true);
  expect(createQuizSummary(row).is_published).toBe(false);
});

it.each(['read', 'write'])('ignores a late gallery %s after leaving the page', async phase => {
  const controller = new AbortController();
  const auth = vi.spyOn(useAuthStore, 'getState').mockReturnValue({
    ...useAuthStore.getState(), session: {user: {id: 'author'}},
  } as ReturnType<typeof useAuthStore.getState>);
  const source = {
    id: 'source', name: 'Original', quiz_data: buildCurrentQuizData(),
    visibility: 'public' as const, is_favorite: false, created_at: '', updated_at: '', published_at: '',
  };
  const read = vi.spyOn(api, 'getQuiz').mockImplementation(async () => {
    if (phase === 'read') controller.abort();
    return source;
  });
  const write = vi.spyOn(api, 'createQuiz').mockImplementation(async () => {
    controller.abort();
    return {...source, id: 'late-copy', visibility: 'private'};
  });
  try {
    const before = useQuizDataStore.getState();
    const id = await before.cloneAndEditPublicQuiz(
      {...source, is_summary: true}, controller.signal,
    );
    expect(id).toBeNull();
    expect(write).toHaveBeenCalledTimes(phase === 'read' ? 0 : 1);
    expect(useQuizDataStore.getState()).toBe(before);
  } finally {
    auth.mockRestore();
    read.mockRestore();
    write.mockRestore();
  }
});
