import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../services/apiClient';
import { mergeReports, reportCsv } from './quizAnalytics';
import type { QuizSession, QuizResult } from '../types';

afterEach(() => vi.unstubAllGlobals());

const start = '2026-12-01T00:00:00.000Z';
const until = '2026-12-31T00:00:00.000Z';
const result = (n:number) => ({
  id: 'r-' + n, final_node_title: 'Финал', session_id: 's-' + n, quiz_id:'q',
  created_at: new Date(Date.parse(start) + n*1000).toISOString(),
  participant_name: n === 501 ? 'Петров; "Первый"' : 'Участник ' + n,
  results_data: {variables:{},achievements:[]}, time_spent_seconds: n, score:n,
});

it('exports every row of a 501-entry period and sends the original upper bound on each page', async () => {
  const rows = Array.from({length:501}, (_,i) => result(i+1));
  const request = vi.fn((input:string) => {
    const params = new URL(input, 'https://example.invalid').searchParams;
    expect(params.get('from')).toBe(start);
    const offset = Number(params.get('cursor'));
    expect(params.get('until')).toBe(offset ? until : null);
    return Promise.resolve(Response.json({
      summary:{totalSessions:501,completed:501}, until, sessions:[],
      results:rows.slice(offset,offset+200), next_cursor:offset<400 ? String(offset+200) : null,
    }));
  });
  vi.stubGlobal('fetch', request);
  const {plays,summary} = await api.getQuizAnalytics('q', start);
  expect(request).toHaveBeenCalledTimes(3);
  expect(plays).toHaveLength(summary.totalSessions);
  const lines = reportCsv(plays, '=1+2').split('\r\n');
  expect(lines).toHaveLength(502);
  expect(lines[1]).toContain('"Петров; ""Первый"""');
  expect(lines[1]).toContain("'=1+2");
  expect(lines.at(-1)).toContain('"s-1"');
  expect(new Set(lines.slice(1).map(line => line.split(';').at(-1))).size).toBe(501);
});

it('refuses a partial export and stops on a repeating cursor', async () => {
  const fetchPage = vi.fn().mockResolvedValueOnce(Response.json({
    sessions:[],results:[],summary:{totalSessions:501},
  })).mockImplementation(async () => Response.json({sessions:[],results:[],next_cursor:'same'}));
  vi.stubGlobal('fetch', fetchPage);
  await expect(api.getQuizAnalytics('q')).rejects.toThrow(/неполная статистика/);
  await expect(api.getQuizAnalytics('q')).rejects.toThrow(/Повтор страницы/);
  expect(fetchPage).toHaveBeenCalledTimes(3);
});

it('maps a result onto the session key once, keeping its path and status', () => {
  const sessions = [{id:'s-1',created_at:start,started_at:start,path_data:[{nodeId:'start'}]}] as QuizSession[];
  const results = [{...result(1), results_data:{abandoned:true}}] as QuizResult[];
  const plays = mergeReports({sessions,results});
  expect(plays).toHaveLength(1);
  expect(plays[0]).toMatchObject({id:'s-1', status:'abandoned', path_data:[{nodeId:'start'}],started_at:start});
  expect(reportCsv(plays, 'Тест')).toContain('Покинут');
});

it('does not export a false completion timestamp or malformed steps for an interrupted session', () => {
  const interrupted = {
    ...result(5), results_data: {abandoned:true}, completed_at: start,
    path_data: [null, 'x', {nodeId:[]}, {nodeId:'q', nodeLabel:{}, timestamp: 42}, {nodeId:'r',edgeId:'end'}],
  } as unknown as QuizResult;
  const [play] = mergeReports({sessions:[],results:[interrupted]});
  expect(play.completed_at).toBeUndefined();
  expect(play.path_data.map(item => item.nodeId)).toEqual(['q','r']);
  expect(play.path_data[0]).toMatchObject({nodeLabel:'', timestamp:'', details:{}});
  expect(reportCsv([play], 'Тест')).toContain('"";"Покинут"');
});

it.each(['analytics', 'personal', 'gallery'])('stops a multi-page cursor loop in %s before fetching duplicates', async (section) => {
  const cursors = ['one','two','one'];
  const request = vi.fn(async () => Response.json({items:[],results:[],sessions:[],next_cursor:cursors.shift()}));
  vi.stubGlobal('fetch', request);
  const read = section === 'analytics' ? api.getQuizAnalytics('q')
    : section === 'personal' ? api.listQuizzes() : api.listPublicQuizzes();
  await expect(read).rejects.toThrow(/Повтор страницы/);
  expect(request).toHaveBeenCalledTimes(3);
});

it.each([42, [], ''])('rejects an invalid response cursor %j instead of requesting a truncated list', async cursor => {
  const request = vi.fn(async () => Response.json({items:[],next_cursor:cursor}));
  vi.stubGlobal('fetch', request);
  await expect(api.listQuizzes()).rejects.toThrow(/Некорректный курсор/);
  expect(request).toHaveBeenCalledTimes(1);
});
