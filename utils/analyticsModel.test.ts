import { expect, it } from 'vitest';
import { buildAnalyticsModel, getSessionFinalTitle, sessionMatchesSegment } from './analyticsModel';
import { mergeReports } from './quizAnalytics';
import type { QuizSession, QuizResult } from '../types';

function session(status: QuizSession['status']): QuizSession {
  const start = '2026-12-01T00:00:00Z';
  return {
    id: status, quiz_id: 'q', created_at: start, updated_at: start, started_at: start,
    status, variables: {}, achievements: [], score: 0,
    path_data: [{ nodeId: 'a', nodeType: 'questionNode', nodeLabel: 'Вопрос', timestamp: start, details: {} }],
  };
}

it('preserves the reported ending when a completed route has expired', () => {
  const result = { id: 'a', quiz_id: 'q', session_id: 's', created_at: '2026-01-01',
    final_node_title: 'Редкий финал', results_data: {}, path_data: [], score: 7 } as QuizResult;
  const [play] = mergeReports({ sessions: [], results: [result] });
  expect(getSessionFinalTitle(play)).toBe('Редкий финал');
  expect(sessionMatchesSegment(play, 'withPath')).toBe(false);
  expect(buildAnalyticsModel([play], [], []).funnel).toEqual([]);
});

it('counts actual exits separately from active sessions and missing paths', () => {
  const active = session('in_progress');
  const abandoned = session('abandoned');
  expect(sessionMatchesSegment(active, 'abandoned')).toBe(false);
  expect(sessionMatchesSegment(abandoned, 'abandoned')).toBe(true);
  const model = buildAnalyticsModel([active, abandoned, {...session('completed'), path_data: []}], [], []);
  expect(model.pathCount).toBe(2);
  expect(model.funnel[0]).toMatchObject({ reached: 2, exits: 1, reachRate: 100, exitRate: 50 });
});

it('counts a revisited node once per session and keeps the actual transition count', () => {
  const play = session('completed');
  const first = play.path_data[0];
  const second = { ...first, nodeId: 'b', nodeType: 'resultNode', nodeLabel: 'Второй' };
  play.path_data = [first, second, first, second];
  const model = buildAnalyticsModel([play], [], [{id:'edge',source:'a',target:'b'}]);
  expect(model.funnel.map(node => node.reached)).toEqual([1,1]);
  expect(model.edges[0]).toMatchObject({id:'edge',count:2});
  expect(getSessionFinalTitle(play)).toBe('Второй');
});

it('averages measured visits rather than sessions with missing or reversed timestamps', () => {
  const play = session('completed');
  const first = play.path_data[0];
  const at = (nodeId: string, second: number) => ({
    ...first, nodeId, timestamp: new Date(Date.parse(first.timestamp) + second * 1000).toISOString(),
  });
  play.path_data = [first, at('b', 3), at('a', 5), at('b', 12), at('a', 14), at('c', 9), { ...first, timestamp: 'invalid' }];
  const stats = buildAnalyticsModel([play, session('in_progress')], [], []);
  expect(stats.funnel[0]).toMatchObject({reached: 2, avgSeconds: 5, timedVisits: 2});
  expect(stats.funnel[2].avgSeconds).toBeNull();
});

it('uses the reported edge for parallel answers and records ambiguous historical steps separately', () => {
  const completed = session('completed');
  const first = completed.path_data[0];
  completed.path_data = [{...first, edgeId:'yes'}, {...first, nodeId:'b'}, first, {...first, nodeId:'b'}];
  const graph = buildAnalyticsModel([completed], [], [
    {id:'no',source:'a',target:'b'}, {id:'yes',source:'a',target:'b'},
  ]);
  expect(graph.transitionCount).toBe(3);
  expect(graph.edges.find(edge => edge.id === 'yes')?.count).toBe(1);
  expect(graph.edges.find(edge => edge.id === 'no')).toBeUndefined();
  expect(graph.edges.filter(edge => edge.source === 'a')).toHaveLength(2);
});

it('treats unfinished sessions and default guest labels as neither leads nor endings', () => {
  const active = session('in_progress');
  active.path_data[0].nodeType = 'resultNode';
  active.variables = {playerName:'Guest', contact: {}, age: 7};
  expect(getSessionFinalTitle(active)).toBe('Без финала');
  expect(sessionMatchesSegment(active, 'leads')).toBe(false);
  active.variables.email = 'user@example.invalid';
  expect(sessionMatchesSegment(active, 'leads')).toBe(true);
});
