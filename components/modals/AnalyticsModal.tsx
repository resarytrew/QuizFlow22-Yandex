import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../../services/apiClient';
import type { QuizSession } from '../../types.ts';
import { useQuizDataStore } from '../../store/useQuizDataStore';
import { reportCsv, type AnalyticsStats } from '../../utils/quizAnalytics';
import { type SegmentKey, getSessionLeadFields, hasLeadData, getSessionFinalTitle, getSegmentLabel, sessionMatchesSegment, buildAnalyticsModel } from '../../utils/analyticsModel';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  quizId: string;
  quizName: string;
}

type TabType = 'leaderboard' | 'funnel' | 'map' | 'leads' | 'sessions' | 'segments';

const formatTime = (seconds: number | null): string => {
  if (seconds == null || seconds < 0 || !Number.isFinite(seconds)) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}сек`;
  return `${mins}м ${secs}сек`;
};

const getStatusBadge = (status: string) => {
  const statusConfig = {
    in_progress: { className: 'border-amber-200 bg-amber-50 text-amber-800', label: 'В процессе' },
    completed: { className: 'border-emerald-200 bg-emerald-50 text-emerald-700', label: 'Завершен' },
    abandoned: { className: 'border-red-200 bg-red-50 text-red-700', label: 'Покинут' }
  };
  const config = statusConfig[status as keyof typeof statusConfig] || statusConfig.in_progress;
  return (
    <span className={`inline-flex items-center rounded-md border px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] ${config.className}`}>
      {config.label}
    </span>
  );
};

const getDisplayName = (session: QuizSession): string => {
  const playerName = typeof session.variables?.playerName === 'string' ? session.variables.playerName : undefined;
  // Сначала проверяем переменную playerName
  if (playerName && playerName !== 'Guest' && playerName !== 'Гость') {
    return playerName;
  }
  // Потом participant_name
  if (session.participant_name && session.participant_name !== 'Guest' && session.participant_name !== 'Гость') {
    return session.participant_name;
  }
  return 'Гость';
};

const StatCard = ({
  label,
  value,
  icon
}: {
  label: string;
  value: string | number;
  icon: React.ReactNode;
}) => {
  return (
    <div className="group relative overflow-hidden rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200/90 bg-[#fffaf0] p-5 shadow-[0_12px_36px_rgba(68,64,60,0.07)] transition-all duration-300 hover:-translate-y-0.5 hover:border-amber-300/70 hover:shadow-[0_22px_60px_rgba(68,64,60,0.12)]">
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-400/60 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
      <div className="relative flex items-start justify-between">
        <div className="flex-1">
          <p className="mb-4 text-[10px] font-bold uppercase tracking-[0.22em] text-stone-400">{label}</p>
          <p className="mb-2 font-serif text-4xl font-semibold tracking-[-0.04em] text-stone-950 tabular-nums">{value}</p>
        </div>
        <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-[0.95rem_0.35rem_0.95rem_0.35rem] border border-amber-200 bg-amber-50 text-amber-700">
          <div>
            {icon}
          </div>
        </div>
      </div>
    </div>
  );
};

const AnalyticsModal: React.FC<Props> = ({ isOpen, onClose, quizId, quizName }) => {
  const [sessions, setSessions] = useState<QuizSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabType>('funnel');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSegment, setActiveSegment] = useState<SegmentKey>('all');
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const userQuizzes = useQuizDataStore((s) => s.userQuizzes);
  const ensureQuizLoaded = useQuizDataStore((s) => s.ensureQuizLoaded);
  const currentQuiz = useMemo(
    () => userQuizzes.find((quiz) => quiz.id === quizId),
    [quizId, userQuizzes],
  );
  const quizNodes = useMemo(() => currentQuiz?.quiz_data?.nodes ?? [], [currentQuiz]);
  const quizEdges = useMemo(() => currentQuiz?.quiz_data?.edges ?? [], [currentQuiz]);

  useEffect(() => {
    if (isOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isOpen]);

  const [days, setDays] = useState(0);
  const [stats, setStats] = useState<AnalyticsStats>({
    totalSessions: 0, completed: 0, inProgress: 0, abandoned: 0, avgScore: 0, topScore: 0, avgTime: 0,
  });
  const request = useRef<AbortController | null>(null);
  const fetchResults = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setIsLoading(true);
    setError(null);
    try {
      const from = days ? new Date(Date.now() - days * 86400000).toISOString() : undefined;
      const { plays, summary } = await api.getQuizAnalytics(quizId, from, controller.signal);
      if (!controller.signal.aborted) {
        setSessions(plays);
        setStats(summary);
      }
    } catch (error) {
      if (!controller.signal.aborted) setError(error instanceof Error ? error.message : 'Ошибка загрузки статистики');
    } finally {
      if (!controller.signal.aborted) setIsLoading(false);
      if (request.current === controller) request.current = null;
    }
  }, [quizId, days]);

  useEffect(() => {
    if (!isOpen) return;
    void fetchResults();
    return () => request.current?.abort();
  }, [isOpen, fetchResults]);

  useEffect(() => {
    if (isOpen && (!currentQuiz || currentQuiz.quiz_data_loaded === false)) void ensureQuizLoaded(quizId);
  }, [isOpen, quizId, currentQuiz, ensureQuizLoaded]);

  useEffect(() => {
    if (!isOpen || !autoRefresh) return;
    const timer = setInterval(() => { if (!request.current) void fetchResults(); }, 30000);
    return () => clearInterval(timer);
  }, [isOpen, autoRefresh, fetchResults]);

  const exportToCSV = () => {
    const url = URL.createObjectURL(new Blob([reportCsv(sessions, quizName)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `результаты_${quizName}_${new Date().toISOString().slice(0,10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const filteredSessions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return sessions.filter((session) => {
      if (!sessionMatchesSegment(session, activeSegment)) return false;
      if (!query) return true;

      const leadFields = getSessionLeadFields(session);
      const searchable = [
        getDisplayName(session),
        session.participant_email,
        getSessionFinalTitle(session),
        ...Object.values(leadFields),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return searchable.includes(query);
    });
  }, [activeSegment, sessions, searchQuery]);

  const leaderboard = useMemo(
    () => filteredSessions.filter(session => session.status === 'completed'),
    [filteredSessions],
  );
  const selectedSession = useMemo(
    () => filteredSessions.find((session) => session.id === selectedSessionId) || filteredSessions[0] || null,
    [filteredSessions, selectedSessionId],
  );

  const leadSessions = useMemo(
    () => filteredSessions.filter(hasLeadData),
    [filteredSessions],
  );

  const segmentCards = useMemo(() => {
    const keys: SegmentKey[] = ['all', 'completed', 'abandoned', 'leads', 'longSessions', 'withPath'];
    return keys.map((key) => ({
      key,
      label: getSegmentLabel(key),
      count: sessions.filter((session) => sessionMatchesSegment(session, key)).length,
    }));
  }, [sessions]);

  const analyticsModel = useMemo(
    () => buildAnalyticsModel(filteredSessions, quizNodes, quizEdges),
    [filteredSessions, quizEdges, quizNodes],
  );

  const finalBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    leaderboard.forEach((session) => {
      const finalTitle = getSessionFinalTitle(session);
      counts.set(finalTitle, (counts.get(finalTitle) || 0) + 1);
    });
    return Array.from(counts.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count);
  }, [leaderboard]);

  if (!isOpen) return null;

  const tabs = [
    { key: 'leaderboard', label: 'Результаты', icon: '#' },
    { key: 'funnel', label: 'Воронка', icon: '↘' },
    { key: 'map', label: 'Карта сценария', icon: '◎' },
    { key: 'leads', label: 'Лиды и формы', icon: '◼' },
    { key: 'sessions', label: 'Прохождения', icon: '≡' },
    { key: 'segments', label: 'Сегменты', icon: '◇' },
  ] as const;

  const modalContent = (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-4 animate-fade-in"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-stone-950/45 backdrop-blur-md"></div>

      {/* Modal */}
      <div
        role="dialog" aria-modal="true" aria-label="Аналитика"
        className="relative flex max-h-[90dvh] w-full max-w-7xl flex-col overflow-y-auto rounded-[2rem_0.75rem_2rem_0.75rem] border border-stone-200/90 bg-[#f8f7f2] shadow-[0_36px_120px_rgba(68,64,60,0.22)] animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            backgroundImage: [
              'linear-gradient(rgba(68,64,60,0.045) 1px, transparent 1px)',
              'linear-gradient(90deg, rgba(68,64,60,0.045) 1px, transparent 1px)',
            ].join(', '),
            backgroundSize: '44px 44px',
          }}
        />
        <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-stone-900/10 bg-[#fffaf0]/82 p-3 md:px-8 md:py-6 backdrop-blur shrink-0">
          <div className="flex min-w-0 items-center gap-4">
            <div className="hidden h-12 sm:flex w-12 items-center justify-center rounded-[1rem_0.35rem_1rem_0.35rem] border border-amber-200 bg-amber-50 text-amber-700">
              <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 00-2-2m0 0h2a2 2 0 012-2v-2a2 2 0 012-2h2a2 2 0 012 2v10a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.22em] text-stone-400">метрики сценария</p>
              <h2 className="font-serif text-3xl font-semibold tracking-[-0.035em] text-stone-950">Аналитика</h2>
              <p className="mt-1 max-w-md truncate text-sm font-medium text-stone-500" title={quizName}>{quizName}</p>
            </div>
          </div>
          <div className="flex max-w-full flex-wrap gap-2">
             <select aria-label="Период аналитики" value={days} onChange={e => setDays(Number(e.target.value))}
               className="rounded-lg border bg-white px-3 text-sm text-stone-900">
               <option value="0">Всё время</option>
               <option value="7">За 7 дней</option>
               <option value="30">За 30 дней</option>
               <option value="90">За 90 дней</option>
             </select>
             <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-stone-200 bg-[#fffaf0] px-3 py-2 text-sm font-semibold text-stone-600 transition-colors hover:border-amber-200 hover:text-stone-900">
               <input name="components-modals-analyticsmodal-1035-input"
                 type="checkbox"
                 checked={autoRefresh}
                 onChange={(e) => setAutoRefresh(e.target.checked)}
                  className="h-4 w-4 rounded border-stone-300 text-amber-600"
                />
                <span>Автообновление</span>
              </label>
              <button
                 onClick={exportToCSV}
                 disabled={isLoading || !!error || !sessions.length}
                 title="Выгрузить все прохождения за выбранный период"
                 className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-bold text-emerald-700 transition-colors hover:bg-emerald-100"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                CSV
             </button>
              <button
                 onClick={fetchResults}
                 className="flex items-center gap-2 rounded-xl border border-stone-200 bg-[#fffaf0] px-4 py-2 text-sm font-bold text-stone-600 transition-colors hover:border-amber-200 hover:text-stone-950"
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.5 2v6h-6M2.5 22v-6h6M2 11.5a10 10 0 0 1 18.8-4.3M22 12.5a10 10 0 0 1-18.8 4.2"/></svg>
                Обновить
             </button>
            <button
                aria-label="Закрыть аналитику"
                onClick={onClose}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-stone-400 transition-all duration-200 hover:bg-stone-100 hover:text-stone-700"
            >
                <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="relative px-3 py-4 sm:px-8 sm:py-6">
          {isLoading ? (
            <div className="flex flex-col items-center justify-center h-full gap-4">
              <div className="relative">
                <div className="h-16 w-16 rounded-full border-4 border-stone-200"></div>
                <div className="absolute left-0 top-0 h-16 w-16 animate-spin rounded-full border-4 border-transparent border-t-amber-600"></div>
              </div>
              <p className="font-medium text-stone-600">Загрузка данных аналитики...</p>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 animate-fade-in">
              <div className="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center">
                <svg className="w-8 h-8 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
              </div>
              <div className="text-center">
                <h3 className="text-lg font-bold text-slate-900 mb-2">Ошибка загрузки</h3>
                <p className="text-red-600 bg-red-50 px-4 py-2 rounded-lg border border-red-200">{error}</p>
                <button onClick={fetchResults} className="mt-4 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700">Повторить</button>
              </div>
            </div>
          ) : sessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-6 animate-fade-in">
              <div className="relative">
                <div className="flex h-24 w-24 items-center justify-center rounded-[1.4rem_0.45rem_1.4rem_0.45rem] border border-stone-200 bg-[#fffaf0]">
                  <svg className="w-12 h-12 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 00-2-2m0 0h2a2 2 0 012-2v-2a2 2 0 012-2h2a2 2 0 012 2v10a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                  </svg>
                </div>
                <div className="absolute -right-2 -top-2 flex h-8 w-8 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 text-amber-700">
                  <svg className="w-5 h-5 text-yellow-900" fill="currentColor" viewBox="0 0 20 20">
                    <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                  </svg>
                </div>
              </div>
              <div className="text-center max-w-md">
                <h3 className="mb-2 font-serif text-3xl font-semibold tracking-[-0.035em] text-stone-950">Статистика пока пуста</h3>
                <p className="mb-6 text-stone-600">
                    Поделитесь ссылкой на квиз и пройдите его, чтобы данные появились здесь.
                    <br/><span className="text-sm text-slate-400">Убедитесь, что вы прошли квиз до экрана "Результат".</span>
                </p>
                <div className="flex gap-3 justify-center">
                    <button
                    onClick={onClose}
                    className="rounded-xl border border-stone-200 bg-[#fffaf0] px-6 py-3 font-semibold text-stone-700 transition-all duration-200 hover:bg-stone-50"
                    >
                    Закрыть
                    </button>
                    <button
                    onClick={fetchResults}
                    className="rounded-xl bg-stone-950 px-6 py-3 font-semibold text-amber-50 transition-colors duration-200 hover:bg-stone-800"
                    >
                    Обновить данные
                    </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <p role="note" className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Данные прохождений, баллы и достижения поступают от браузера участника и не проверяются сервером.</p>
              {/* Stats Cards */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                <StatCard
                  label="Всего сессий"
                  value={stats.totalSessions}
                  icon={
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z" />
                    </svg>
                  }
                />
                <StatCard
                  label="Завершено"
                  value={stats.completed}
                  icon={
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  }
                />
                <StatCard
                  label="В процессе"
                  value={stats.inProgress}
                  icon={
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  }
                />
                <StatCard
                  label="Покинуто"
                  value={stats.abandoned}
                  icon={
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                    </svg>
                  }
                />
                <StatCard
                  label="Средний балл (не проверен)"
                  value={stats.avgScore}
                  icon={
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 00-2-2m0 0h2a2 2 0 012-2v-2a2 2 0 012-2h2a2 2 0 012 2v10a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                  }
                />
                <StatCard
                  label="Среднее время"
                  value={formatTime(stats.avgTime)}
                  icon={
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  }
                />
              </div>

              {/* Tabs */}
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex max-w-full flex-wrap gap-1 rounded-xl border border-stone-200 bg-[#fffaf0] p-1">
                  {tabs.map(tab => (
                    <button
                      key={tab.key}
                      aria-pressed={activeTab === tab.key}
                      onClick={() => setActiveTab(tab.key)}
                      className={`rounded-lg px-4 py-2 text-sm font-bold transition-all duration-200 ${
                        activeTab === tab.key
                          ? 'bg-amber-300 text-black shadow-[0_10px_30px_rgba(251,191,36,0.16)]'
                          : 'text-stone-500 hover:bg-stone-100 hover:text-stone-900'
                      }`}
                    >
                      <span className="mr-2">{tab.icon}</span>
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Search */}
                <div className="relative w-full max-w-xs">
                  <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                  </svg>
                  <input aria-label="Поиск по прохождениям" name="analytics-search"
                    type="text"
                    placeholder="Поиск по имени..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full rounded-xl border border-stone-200 bg-[#fffaf0] py-2 pl-10 pr-4 text-sm font-medium text-stone-900 placeholder:text-stone-400 focus:border-amber-300 focus:outline-none focus:ring-2 focus:ring-amber-300/25"
                  />
                </div>
              </div>

              {/* Tab Content */}
              {activeTab === 'leaderboard' && (
                <div className="overflow-hidden rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200/90 bg-[#fffaf0]">
                  <div className="border-b border-stone-200 bg-[#fbf4e8]/70 px-6 py-4">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <h3 className="font-serif text-2xl font-semibold tracking-[-0.035em] text-stone-950">Результаты</h3>
                        <p className="mt-1 text-sm text-stone-500">Прохождения отсортированы по дате. Баллы передаёт браузер. Не используйте их для наград или определения победителей.</p>
                      </div>
                      <div className="rounded-xl border border-stone-200 bg-white/70 px-4 py-2 text-right">
                        <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-400">Завершили</div>
                        <div className="font-serif text-2xl font-semibold text-stone-950">{leaderboard.length}</div>
                      </div>
                    </div>
                  </div>

                  {leaderboard.length === 0 ? (
                    <div className="p-8 text-sm text-stone-500">Пока нет завершённых прохождений с итоговым баллом.</div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead className="border-b border-stone-200 bg-white/55">
                          <tr>
                            <th className="w-20 px-5 py-3 text-left text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">№</th>
                            <th className="px-5 py-3 text-left text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">Участник</th>
                            <th className="px-5 py-3 text-right text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">Баллы</th>
                            <th className="px-5 py-3 text-right text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">Время</th>
                            <th className="px-5 py-3 text-left text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">Финал</th>
                            <th className="px-5 py-3 text-left text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">Дата</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-200/80">
                          {leaderboard.map((session, index) => (
                            <tr key={session.id} className="transition hover:bg-white/65">
                              <td className="px-5 py-4">
                                <span className="text-sm text-stone-500">{index + 1}</span>
                              </td>
                              <td className="px-5 py-4">
                                <div className="font-semibold text-stone-950">{getDisplayName(session)}</div>
                                {session.participant_email && (
                                  <div className="mt-1 text-xs text-stone-500">{session.participant_email}</div>
                                )}
                              </td>
                              <td className="px-5 py-4 text-right">
                                <span className="font-serif text-2xl font-semibold tabular-nums text-stone-950">{session.score || 0}</span>
                              </td>
                              <td className="px-5 py-4 text-right font-medium tabular-nums text-stone-600">
                                {formatTime(session.time_spent_seconds || 0)}
                              </td>
                              <td className="max-w-[260px] px-5 py-4">
                                <span className="line-clamp-2 font-medium text-stone-700">{getSessionFinalTitle(session)}</span>
                              </td>
                              <td className="px-5 py-4 text-stone-500">
                                {new Date(session.created_at).toLocaleString('ru-RU', {
                                  day: '2-digit',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'funnel' && (
                <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
                  <div className="overflow-hidden rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200/90 bg-[#fffaf0]">
                    <div className="border-b border-stone-200 bg-[#fbf4e8]/70 px-6 py-4">
                      <h3 className="font-serif text-2xl font-semibold tracking-[-0.035em] text-stone-950">Воронка прохождения</h3>
                      <p className="mt-1 text-sm text-stone-500">Охват рассчитан по сохранённым маршрутам ({analyticsModel.pathCount} из {filteredSessions.length}). В выходах учтены только покинутые прохождения.</p>
                    </div>
                    <div className="divide-y divide-stone-200/80">
                      {analyticsModel.funnel.length === 0 ? (
                        <div className="p-8 text-sm text-stone-500">Пока нет маршрутов прохождения.</div>
                      ) : analyticsModel.funnel.map((node, index) => (
                        <div key={node.id} className="p-5">
                          <div className="mb-3 flex items-start justify-between gap-4">
                            <div>
                              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-stone-400">Шаг {index + 1} · {node.type}</div>
                              <div className="mt-1 font-serif text-xl font-semibold text-stone-950">{node.label}</div>
                            </div>
                            <div className="text-right">
                              <div className="font-serif text-3xl font-semibold text-stone-950">{node.reachRate}%</div>
                              <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">{node.reached} визитов</div>
                            </div>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-stone-200">
                            <div className="h-full rounded-full bg-gradient-to-r from-stone-800 to-amber-500" style={{ width: Math.min(100, node.reachRate) + '%' }} />
                          </div>
                          <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
                            <div className="rounded-xl border border-stone-200 bg-white/70 p-3"><b>{node.exits}</b><span className="ml-1 text-stone-500">выходов</span></div>
                            <div className="rounded-xl border border-stone-200 bg-white/70 p-3"><b>{node.exitRate}%</b><span className="ml-1 text-stone-500">доля выходов</span></div>
                            <div className="rounded-xl border border-stone-200 bg-white/70 p-3"><b>{formatTime(node.avgSeconds)}</b><span className="ml-1 text-stone-500">среднее время визита</span></div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200 bg-[#fffaf0] p-5">
                      <h4 className="font-serif text-xl font-semibold text-stone-950">Финалы завершённых прохождений</h4>
                      <div className="mt-4 space-y-3">
                        {finalBreakdown.length === 0 ? <p className="text-sm text-stone-500">Нет финалов.</p> : finalBreakdown.map(item => (
                          <div key={item.label}>
                            <div className="mb-1 flex justify-between text-sm"><span className="font-semibold text-stone-800">{item.label}</span><span className="text-stone-500">{item.count}</span></div>
                            <div className="h-2 rounded-full bg-stone-200"><div className="h-full rounded-full bg-amber-500" style={{ width: Math.min(100, Math.round((item.count / Math.max(1, leaderboard.length)) * 100)) + '%' }} /></div>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200 bg-white/70 p-5">
                      <h4 className="font-serif text-xl font-semibold text-stone-950">Сегмент</h4>
                      <p className="mt-2 text-sm text-stone-500">{getSegmentLabel(activeSegment)} · {filteredSessions.length} прохождений</p>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'map' && (
                <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
                  <div className="relative min-h-[520px] overflow-hidden rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200/90 bg-[#fffaf0] p-6">
                    <div className="absolute inset-0 opacity-[0.18]" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(68,64,60,0.28) 1px, transparent 0)', backgroundSize: '26px 26px' }} />
                    <div className="relative grid grid-cols-1 gap-4 md:grid-cols-2">
                      {analyticsModel.nodes.length === 0 ? (
                        <div className="text-sm text-stone-500">Недостаточно данных для карты.</div>
                      ) : analyticsModel.nodes.map((node) => {
                        const intensity = Math.min(100, Math.round((node.reached / Math.max(1, analyticsModel.pathCount)) * 100));
                        return (
                          <div key={node.id} className="rounded-[1.1rem_0.4rem_1.1rem_0.4rem] border border-stone-300/80 bg-white/85 p-4 shadow-[0_16px_38px_rgba(68,64,60,0.08)]">
                            <div className="mb-3 flex items-start justify-between gap-3">
                              <div>
                                <div className="text-[9px] font-bold uppercase tracking-[0.18em] text-stone-400">{node.type}</div>
                                <div className="mt-1 font-serif text-lg font-semibold text-stone-950">{node.label}</div>
                              </div>
                              <span className={'rounded-full px-2 py-1 text-[10px] font-bold ' + (node.exits > 0 ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700')}>{node.exits > 0 ? node.exits + ' выход' : 'OK'}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <div className="h-2 flex-1 rounded-full bg-stone-200"><div className="h-full rounded-full bg-stone-900" style={{ width: intensity + '%' }} /></div>
                              <span className="text-xs font-bold text-stone-700">{node.reached}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  <div className="rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200 bg-[#fffaf0] p-5">
                    <h4 className="font-serif text-xl font-semibold text-stone-950">Переходы</h4>
                    <p className="mt-1 text-sm text-stone-600">До 12 самых частых переходов. Доля от общего числа переходов с учётом повторов.</p>
                    <div className="mt-4 space-y-3">
                      {analyticsModel.edges.length === 0 ? <p className="text-sm text-stone-500">Переходы ещё не зафиксированы.</p> : analyticsModel.edges.slice(0, 12).map(edge => (
                        <div key={edge.id} className="rounded-xl border border-stone-200 bg-white/70 p-3">
                          <div className="text-xs font-semibold text-stone-800">{edge.source} → {edge.target}{edge.label && <> · {edge.label}</>}</div>
                          <div className="mt-2 flex items-center gap-3"><div className="h-2 flex-1 rounded-full bg-stone-200"><div className="h-full rounded-full bg-amber-500" style={{ width: Math.min(100, Math.round((edge.count / Math.max(1, analyticsModel.transitionCount)) * 100)) + '%' }} /></div><span className="text-xs font-bold text-stone-700">{edge.count}</span></div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'leads' && (
                <div className="overflow-hidden rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200/90 bg-[#fffaf0]">
                  <div className="border-b border-stone-200 bg-[#fbf4e8]/70 px-6 py-4">
                    <h3 className="font-serif text-2xl font-semibold tracking-[-0.035em] text-stone-950">Лиды и формы</h3>
                    <p className="mt-1 text-sm text-stone-500">{leadSessions.length} прохождений с контактными или бизнес-данными</p>
                  </div>
                  <div className="divide-y divide-stone-200/80">
                    {leadSessions.length === 0 ? (
                      <div className="p-8 text-sm text-stone-500">Пока нет лидов или заполненных форм.</div>
                    ) : leadSessions.map(session => {
                      const fields = getSessionLeadFields(session);
                      return (
                        <div key={session.id} className="grid gap-4 p-5 lg:grid-cols-[240px_minmax(0,1fr)_180px]">
                          <div><div className="font-semibold text-stone-950">{getDisplayName(session)}</div><div className="mt-1 text-xs text-stone-500">{new Date(session.created_at).toLocaleString('ru-RU')}</div></div>
                          <div className="flex flex-wrap gap-2">{Object.entries(fields).map(([key, value]) => (<span key={key} className="rounded-lg border border-stone-200 bg-white/80 px-3 py-1.5 text-xs"><b>{key}:</b> {value}</span>))}</div>
                          <div className="text-right"><div className="text-xs text-stone-500">Финал</div><div className="font-semibold text-stone-900">{getSessionFinalTitle(session)}</div></div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {activeTab === 'sessions' && (
                <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
                  <div className="overflow-hidden rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200/90 bg-[#fffaf0]">
                    <div className="border-b border-stone-200 bg-[#fbf4e8]/70 px-6 py-4"><h3 className="font-serif text-2xl font-semibold text-stone-950">Индивидуальные прохождения</h3></div>
                    <div className="max-h-[560px] overflow-y-auto divide-y divide-stone-200/80">
                      {filteredSessions.length === 0 ? (
                        <div className="p-8 text-sm text-stone-500">Нет прохождений в выбранном сегменте.</div>
                      ) : filteredSessions.map(session => (
                        <button key={session.id} type="button" onClick={() => setSelectedSessionId(session.id)} className={'block w-full p-4 text-left transition ' + (selectedSession?.id === session.id ? 'bg-amber-50' : 'hover:bg-white/70')}>
                          <div className="flex items-center justify-between gap-4">
                            <div><div className="font-semibold text-stone-950">{getDisplayName(session)}</div><div className="mt-1 text-xs text-stone-500">{new Date(session.created_at).toLocaleString('ru-RU')}</div></div>
                            <div className="flex items-center gap-3">{getStatusBadge(session.status)}<span className="font-bold text-stone-900">{session.score || 0}</span></div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border border-stone-200 bg-[#fffaf0] p-5">
                    {selectedSession ? (
                      <div>
                        <div className="flex items-start justify-between gap-4"><div><h4 className="font-serif text-2xl font-semibold text-stone-950">{getDisplayName(selectedSession)}</h4><p className="mt-1 text-sm text-stone-500">{getSessionFinalTitle(selectedSession)}</p></div>{getStatusBadge(selectedSession.status)}</div>
                        <div className="mt-5 grid grid-cols-3 gap-2 text-center text-xs"><div className="rounded-xl border border-stone-200 bg-white/70 p-3"><b className="block text-lg text-stone-950">{selectedSession.score || 0}</b>баллы</div><div className="rounded-xl border border-stone-200 bg-white/70 p-3"><b className="block text-lg text-stone-950">{formatTime(selectedSession.time_spent_seconds || 0)}</b>время</div><div className="rounded-xl border border-stone-200 bg-white/70 p-3"><b className="block text-lg text-stone-950">{selectedSession.path_data?.length || 0}</b>шаги</div></div>
                        <div className="mt-5 space-y-3">
                          {!selectedSession.path_data.length && <p className="text-sm text-stone-600">Маршрут не сохранён.</p>}
                          {selectedSession.path_data.map((event, index) => {
                            const step = analyticsModel.nodes.find(node => node.id === event.nodeId);
                            const answer = event.details?.selectedAnswer;
                            return (
                              <div key={event.nodeId + '-' + index} className="break-words rounded-xl border border-stone-200 bg-white/70 p-3">
                                <div className="text-[10px] font-bold uppercase tracking-[0.16em] text-stone-600">
                                  {event.nodeType || step?.type}
                                </div>
                                <div className="mt-1 font-semibold text-stone-900">{event.nodeLabel || step?.label || event.nodeId}</div>
                                {answer != null && answer !== '' && (
                                  <div className="mt-2 text-xs text-stone-600">
                                    Ответ участника {Array.isArray(answer) ? answer.map(String).join(', ') : String(answer)}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : <p className="text-sm text-stone-500">Выберите прохождение.</p>}
                  </div>
                </div>
              )}

              {activeTab === 'segments' && (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {segmentCards.map(segment => (
                    <button key={segment.key} type="button" onClick={() => setActiveSegment(segment.key)} className={'rounded-[1.35rem_0.45rem_1.35rem_0.45rem] border p-5 text-left transition ' + (activeSegment === segment.key ? 'border-stone-900 bg-stone-950 text-amber-50' : 'border-stone-200 bg-[#fffaf0] text-stone-950 hover:border-amber-300')}>
                      <div className="text-[10px] font-bold uppercase tracking-[0.18em] opacity-60">сегмент</div>
                      <div className="mt-2 font-serif text-xl font-semibold">{segment.label}</div>
                      <div className="mt-4 text-3xl font-semibold">{segment.count}</div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <style>{`
        @keyframes fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        @keyframes scale-in {
          from {
            opacity: 0;
            transform: scale(0.95);
          }
          to {
            opacity: 1;
            transform: scale(1);
          }
        }

        @keyframes fade-in-up {
          from {
            opacity: 0;
            transform: translateY(10px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        @keyframes slide-down {
          from {
            opacity: 0;
            max-height: 0;
          }
          to {
            opacity: 1;
            max-height: 2000px;
          }
        }

        .animate-fade-in {
          animation: fade-in 0.2s ease-out;
        }

        .animate-scale-in {
          animation: scale-in 0.3s ease-out;
        }

        .animate-fade-in-up {
          animation: fade-in-up 0.4s ease-out forwards;
          opacity: 0;
        }

        .animate-slide-down {
          animation: slide-down 0.3s ease-out;
        }
      `}</style>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default AnalyticsModal;
