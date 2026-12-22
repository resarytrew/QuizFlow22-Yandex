import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion } from 'framer-motion';
import { api } from '../../services/apiClient';
import { rememberNextCursor } from '../../utils/pagination';
import { PublicQuiz } from '../../types.ts';
import PublicQuizCard from './PublicQuizCard.tsx';
import AuthModal from '../modals/AuthModal.tsx';
import { useAuthStore } from '../../store/useAuthStore';
import { useUIStore } from '../../store/useUIStore';
import GalleryHeader from '../ui/GalleryHeader';
import BentoGrid from '../ui/BentoGrid.tsx';
import GalleryCard from '../ui/GalleryCard.tsx';
import ScrollToTop from '../ui/ScrollToTop.tsx';
import AnimatedCounter from '../ui/AnimatedCounter.tsx';
import { useAppNavigation } from '@/src/router/useAppNavigation';
import { Link } from '@tanstack/react-router';


const PAGE_SIZE = 12;

const templateLabels: Record<string, string> = {
  default: 'Классический', ww2: 'ВОВ', economic: 'Экономика', yandex: 'Яндекс',
  army: 'Армия', science: 'Наука', math: 'Математика', history: 'История', newyear: 'Новый год', screenQuiz: 'Экранная',
};

function getTemplateLabel(id?: string) {
  return id && Object.hasOwn(templateLabels, id) ? templateLabels[id] : undefined;
}

function getGroupLabel(dateStr: string): string {
  const d = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffDays === 0) return 'Сегодня';
  if (diffDays === 1) return 'Вчера';
  if (diffDays < 7) return 'На этой неделе';
  if (diffDays < 30) return 'В этом месяце';
  return 'Ранее';
}

const PublicQuizzesPage: React.FC = () => {
  const [quizzes, setQuizzes] = useState<PublicQuiz[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [allTags, setTags] = useState<string[]>([]);
  const [allKeywords, setKeywords] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [selectedKeyword, setSelectedKeyword] = useState<string | null>(null);
  const signedIn = useAuthStore(s => s.isAuthenticated);
  const createLink = signedIn ? { to: '/editor' as const }
    : { to: '/' as const, search: { authModal: 'open' as const } };
  const isAuthModalOpen = useUIStore(s => s.isAuthModalOpen);
  const setAuthModalOpen = useUIStore(s => s.setAuthModalOpen);

  const nav = useAppNavigation();
  const [pendingCopy, setPendingCopy] = useState<PublicQuiz | null>(null);
  const [copying, setCopying] = useState<string | null>(null);
  const copyRequest = useRef<AbortController | null>(null);
  useEffect(() => () => copyRequest.current?.abort(), []);

  const copyQuiz = async (quiz: PublicQuiz) => {
    if (copyRequest.current) return;
    const controller = new AbortController();
    copyRequest.current = controller;
    setCopying(quiz.id);
    try {
      await nav.clonePublicQuizAndEdit(quiz, controller.signal);
    } finally {
      copyRequest.current = null;
      setCopying(null);
    }
  };

  const requestCopy = (quiz: PublicQuiz) => {
    if (signedIn) return void copyQuiz(quiz);
    setPendingCopy(quiz);
    setAuthModalOpen(true);
  };

  const request = useRef<AbortController | null>(null);
  const seenCursors = useRef(new Set<string>());
  const fetchQuizzes = useCallback(async (next?: string) => {
    request.current?.abort();
    if (!next) seenCursors.current.clear();
    const controller = new AbortController();
    request.current = controller;
    setIsLoading(!next);
    setLoadingMore(!!next);
    setLoadMoreError(false);
    setError(null);
    try {
      const page = await api.publicQuizPage({
        q: searchTerm.trim(), template: selectedTag ?? undefined, keyword: selectedKeyword ?? undefined,
        cursor: next, limit: PAGE_SIZE, facets: !next,
      }, controller.signal);
      if (controller.signal.aborted) return;
      rememberNextCursor(seenCursors.current, page.next_cursor, 'галереи');
      if (!next) {
        setTotal(page.total ?? page.items.length);
        setTags((page.facets?.templates ?? []).filter(tag => Object.hasOwn(templateLabels, tag)));
        setKeywords(page.facets?.keywords ?? []);
      }
      setQuizzes(previous => next
        ? [...new Map([...previous, ...page.items].map(quiz => [quiz.id, quiz])).values()]
        : page.items);
      setCursor(page.next_cursor);
    } catch {
      if (controller.signal.aborted) return;
      if (next) setLoadMoreError(true);
      else setError('Не удалось загрузить галерею квизов.');
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
        setLoadingMore(false);
      }
    }
  }, [searchTerm, selectedTag, selectedKeyword]);

  useEffect(() => {
    setIsLoading(true);
    setCursor(null);
    const timer = setTimeout(() => void fetchQuizzes(), searchTerm ? 250 : 0);
    return () => { clearTimeout(timer); request.current?.abort(); };
  }, [fetchQuizzes, searchTerm]);

  const groupedQuizzes = useMemo(() => {
    const groups: Record<string, PublicQuiz[]> = {};
    quizzes.forEach(q => {
      const label = getGroupLabel(q.published_at);
      if (!groups[label]) groups[label] = [];
      groups[label].push(q);
    });
    const order = ['Сегодня', 'Вчера', 'На этой неделе', 'В этом месяце', 'Ранее'];
    return order.filter(g => groups[g]).map(g => ({ label: g, items: groups[g] }));
  }, [quizzes]);

  const noun = new Intl.PluralRules('ru').select(total);

  return (
    <div className="min-h-[100dvh] text-gray-900 font-sans overflow-x-hidden relative"
      style={{
        backgroundColor: '#f8f9fa',
        backgroundImage: `url("data:image/svg+xml,%3Csvg width='80' height='80' viewBox='0 0 80 80' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' stroke='%23dce0e9' stroke-width='0.7'%3E%3Cpath d='M40 4L76 40 40 76 4 40z'/%3E%3Cpath d='M40 20L56 40 40 60 24 40z' stroke-width='0.4' opacity='0.5'/%3E%3C/g%3E%3C/svg%3E"), radial-gradient(ellipse at 50% 0%, rgba(99,102,241,0.06) 0%, transparent 60%)`,
        backgroundSize: '80px 80px, 100% 100%',
        backgroundPosition: '0 0, 0 0',
      }}>
      <GalleryHeader
        name="quiz-search"
        label="Найти квиз"
        placeholder="Поиск по названию или описанию"
        value={searchTerm}
        onChange={setSearchTerm}
        actions={
          <Link {...createLink} className="px-3 py-2 text-sm font-medium bg-gray-900 text-white rounded-xl hover:bg-gray-800 transition-colors">
            Создать свой квиз
          </Link>
        }
      >
        {/* Tags bar */}
        {allTags.length > 0 && (
          <div className="max-w-[1400px] mx-auto px-6 pb-4 flex items-center gap-2 overflow-x-auto scrollbar-hide [mask-image:linear-gradient(to_right,transparent,black_24px,black_calc(100%-24px),transparent)]">
            <button
              aria-pressed={!selectedTag}
              onClick={() => setSelectedTag(null)}
              className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 ${
                !selectedTag
                  ? 'bg-gray-900 text-white shadow-sm'
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-700'
              }`}
            >
              Все
            </button>
            {allTags.map(tag => (
              <button
                key={tag}
                aria-pressed={tag === selectedTag}
                onClick={() => setSelectedTag(tag === selectedTag ? null : tag)}
                className={`shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 ${
                  tag === selectedTag
                    ? 'bg-indigo-100 text-indigo-700 border border-indigo-200 shadow-sm'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-700 border border-transparent'
                }`}
              >
                {templateLabels[tag] || tag}
              </button>
            ))}
          </div>
        )}
        {allKeywords.length > 0 && (
          <div className="max-w-[1400px] mx-auto px-6 pb-4 flex items-center gap-2 overflow-x-auto scrollbar-hide [mask-image:linear-gradient(to_right,transparent,black_24px,black_calc(100%-24px),transparent)]">
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.22em] text-stone-600">Ключи</span>
            <button
              aria-pressed={!selectedKeyword}
              onClick={() => setSelectedKeyword(null)}
              className={`shrink-0 px-3 py-1.5 rounded-[0.8rem_0.25rem_0.8rem_0.25rem] border text-xs font-semibold transition-all duration-200 ${
                !selectedKeyword
                  ? 'border-stone-900 bg-stone-950 text-amber-50 shadow-sm'
                  : 'border-stone-200 bg-[#fffaf0] text-stone-600 hover:border-amber-200 hover:text-stone-800'
              }`}
            >
              Все ключевые слова
            </button>
            {allKeywords.map(keyword => (
              <button
                key={keyword.toLocaleLowerCase('ru-RU')}
                aria-pressed={keyword === selectedKeyword}
                onClick={() => setSelectedKeyword(keyword === selectedKeyword ? null : keyword)}
                className={`shrink-0 px-3 py-1.5 rounded-[0.8rem_0.25rem_0.8rem_0.25rem] border text-xs font-semibold transition-all duration-200 ${
                  keyword === selectedKeyword
                    ? 'border-amber-300 bg-amber-50 text-amber-900 shadow-sm'
                    : 'border-stone-200 bg-[#fffaf0] text-stone-600 hover:border-amber-200 hover:text-stone-800'
                }`}
              >
                {keyword}
              </button>
            ))}
          </div>
        )}
      </GalleryHeader>

      <main className="max-w-[1400px] mx-auto px-6 py-12">
        {/* Header info */}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          className="mb-10"
        >
          <h1 className="text-3xl md:text-4xl font-semibold tracking-tight text-slate-900">
            Галерея квизов
          </h1>
          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.15, duration: 0.5 }}
            className="text-gray-600 text-sm mt-2"
          >
            {isLoading
              ? 'Загрузка...'
              : error
                ? 'Ошибка загрузки'
                : <><AnimatedCounter value={total} /> {noun === 'one' ? 'квиз' : noun === 'few' ? 'квиза' : 'квизов'}</>
            }
          </motion.p>
        </motion.div>

        {/* Content states */}
        {isLoading ? (
          <BentoGrid>
            {Array.from({ length: 6 }).map((_, i) => (
              <GalleryCard key={i} skeleton />
            ))}
          </BentoGrid>
        ) : error ? (
          <div className="text-center py-24">
            <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-gray-100 border border-gray-200 flex items-center justify-center">
              <svg className="w-6 h-6 text-red-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L4.082 16.5c-.77.833.192 2.5 1.732 2.5z" />
              </svg>
            </div>
            <p className="text-lg text-gray-600 font-medium">{error}</p>
            <button
              onClick={() => void fetchQuizzes()}
              className="mt-6 px-5 py-2.5 text-sm font-medium bg-gray-100 text-gray-600 hover:text-gray-900 hover:bg-gray-200 rounded-xl transition-all border border-gray-200"
            >
              Повторить
            </button>
          </div>
        ) : quizzes.length > 0 ? (
          <>
            {groupedQuizzes.map(group => (
              <div key={group.label} className="mb-10">
                <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wider mb-4">{group.label}</h2>
                <BentoGrid key={group.label}>
                  {group.items.map(quiz => (
                    <PublicQuizCard key={quiz.id} quiz={quiz} copying={copying} onCopy={requestCopy}
                      templateLabel={getTemplateLabel(quiz.quiz_data?.templateId)} />
                  ))}
                </BentoGrid>
              </div>
            ))}

            {loadMoreError && <p role="alert" className="text-center text-red-800">Не удалось загрузить следующую страницу. Попробуйте ещё раз.</p>}
            {cursor && (
              <div className="flex justify-center mt-8">
                <button
                  onClick={() => void fetchQuizzes(cursor)}
                  disabled={isLoadingMore}
                  className="group relative px-8 py-3 text-sm font-medium bg-gray-100 text-gray-600 hover:text-gray-900 hover:bg-gray-200 rounded-xl transition-all border border-gray-200 disabled:opacity-60 disabled:cursor-not-allowed overflow-hidden"
                >
                  <span className={isLoadingMore ? 'opacity-0' : 'opacity-100'}>
                    Загрузить ещё
                  </span>
                  {isLoadingMore && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <svg className="animate-spin h-4 w-4 text-gray-600" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                      </svg>
                    </span>
                  )}
                </button>
              </div>
            )}
          </>
        ) : (
          <div className="text-center py-24">
            <div className="w-16 h-16 mx-auto mb-6 rounded-2xl bg-gray-100 border border-gray-200 flex items-center justify-center">
              <svg className="w-6 h-6 text-gray-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <p className="text-lg text-gray-600 font-medium">Ничего не найдено</p>
            <p className="text-sm text-gray-600 mt-2 mb-6">Попробуйте изменить параметры поиска</p>
            <button
              onClick={() => { setSearchTerm(''); setSelectedTag(null); setSelectedKeyword(null); }}
              className="px-5 py-2.5 text-sm font-medium bg-gray-100 text-gray-600 hover:text-gray-900 hover:bg-gray-200 rounded-xl transition-all border border-gray-200"
            >
              Сбросить фильтры
            </button>
          </div>
        )}
        {/* FAB */}
        <Link
          {...createLink}
          aria-label="Создать свой квиз"
          className="fixed bottom-6 right-6 z-30 w-14 h-14 rounded-full bg-gradient-to-br from-indigo-700 to-violet-700 text-white shadow-xl shadow-indigo-500/30 hover:shadow-2xl hover:shadow-indigo-500/40 hover:scale-105 transition-all duration-200 flex items-center justify-center"
        >
          <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
        </Link>

      </main>

      <footer className="border-t border-gray-200/50">
        <div className="max-w-[1400px] mx-auto px-6 py-8 text-center text-gray-600 text-xs">
          <p>© {new Date().getFullYear()} Поток. Квизы сообщества.</p>
        </div>
      </footer>

      <AuthModal
        id="public-auth-modal"
        isOpen={isAuthModalOpen}
        onSuccess={() => { if (pendingCopy) void copyQuiz(pendingCopy); }}
        onClose={() => {
          setPendingCopy(null);
          setAuthModalOpen(false);
        }}
      />
      <ScrollToTop aboveAction />
    </div>
  );
};

export default PublicQuizzesPage;
