import React, { useLayoutEffect, useRef, useState } from 'react';
import { PublicQuiz } from '../../types.ts';
import { copyShareUrl, playerUrl, shareUrl } from '../../utils/publication';
import toast from 'react-hot-toast';
import GalleryCard from '../ui/GalleryCard.tsx';
import { normalizeQuizKeywords } from '../../utils/quizKeywords';
import { fallbackCover, getFeaturedQuizCover, getFeaturedQuizDescription } from '../landing/featured';

interface Props {
  quiz: PublicQuiz;
  copying: string | null;
  onCopy: (quiz: PublicQuiz) => void;
  templateLabel?: string;
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = ((h << 5) - h) + s.charCodeAt(i); h |= 0; }
  return Math.abs(h);
}

function formatDate(dateStr: string): string {
  if (!Number.isFinite(Date.parse(dateStr))) return '';
  try {
    return new Date(dateStr).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch { return ''; }
}

const PublicQuizCard: React.FC<Props> = ({ quiz, copying, onCopy, templateLabel }) => {
  const [imageLoaded, setImageLoaded] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [manualUrl, setManualUrl] = useState('');

  const openCard = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    const link = event.currentTarget;
    const url = await shareUrl(quiz.id, true);
    if (link.isConnected) window.location.assign(url);
  };

  const copyLink = async () => {
    const url = shareUrl(quiz.id, true);
    try {
      await copyShareUrl(url);
      setManualUrl('');
      toast.success('Ссылка скопирована');
    } catch {
      setManualUrl(await url);
      toast.error('Скопируйте ссылку из поля вручную');
    }
  };

  const description = getFeaturedQuizDescription(quiz);
  const descriptionRef = useRef<HTMLParagraphElement>(null);
  const [clipped, setClipped] = useState(false);
  useLayoutEffect(() => {
    const el = descriptionRef.current;
    if (!el || descExpanded) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [description, descExpanded]);

  const coverIndex = hashStr(quiz.id);
  const coverImageUrl = getFeaturedQuizCover(quiz, coverIndex);

  const nodes = quiz.quiz_data?.nodes || [];
  const questionCount = quiz.question_count ?? nodes.filter((n) =>
    typeof n.type === 'string' &&
    ['questionNode', 'multipleChoiceNode', 'textInputNode', 'matchingNode', 'timelineNode'].includes(n.type)
  ).length;
  const hasTimer = !!quiz.quiz_data?.globalTimer?.enabled;
  const timerMinutes = quiz.quiz_data?.globalTimer?.duration
    ? Math.round(quiz.quiz_data.globalTimer.duration / 60)
    : 0;
  const authors = quiz.quiz_data?.passport?.authors;
  const author = typeof authors === 'string' ? authors.trim() : '';
  const publishedDate = formatDate(quiz.published_at);
  const keywords = normalizeQuizKeywords(quiz.quiz_data?.keywords);
  const visibleKeywords = keywords.slice(0, 3);
  const hiddenKeywordCount = Math.max(0, keywords.length - visibleKeywords.length);

  return (
    <GalleryCard className="flex flex-col h-full [overflow-wrap:anywhere]">
      <a
        href={playerUrl(quiz.id)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        className="relative block overflow-hidden shrink-0"
      >
        <div className="aspect-[4/3] relative bg-gray-50">
          <div className={`absolute inset-0 bg-gradient-to-br from-indigo-100/50 to-violet-100/50 transition-opacity duration-500 pointer-events-none ${imageLoaded ? 'opacity-0' : 'opacity-100'}`} />
          <img
            src={coverImageUrl}
            alt={quiz.name}
            loading="lazy"
            className={`absolute inset-0 w-full h-full object-cover transition-all duration-500 group-hover:scale-[1.02] ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
            onLoad={() => setImageLoaded(true)}
            onError={({ currentTarget }) => {
              const fallback = fallbackCover(coverIndex);
              if (currentTarget.getAttribute('src') !== fallback) currentTarget.src = fallback;
            }}
          />
        </div>

        {/* Floating play button */}
        <div className="absolute bottom-2 right-2">
          <span className="inline-flex items-center gap-1 px-3 py-1.5 bg-gray-900/85 hover:bg-gray-900 text-white text-xs font-semibold rounded-lg backdrop-blur-sm shadow-lg cursor-pointer transition-all duration-200 hover:scale-105">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            Пройти
          </span>
        </div>
      </a>

      <div className="p-4 flex-1 flex flex-col gap-2">
        <div className="flex items-start justify-between gap-1">
          <h3 className="min-w-0 text-base font-semibold text-gray-900 leading-snug">
            <a href={`/quizzes/${quiz.id}.html`} onClick={openCard} className="hover:underline">{quiz.name}</a>
          </h3>
          {publishedDate && (
            <span className="shrink-0 text-xs text-gray-600 mt-0.5 whitespace-nowrap">{publishedDate}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {questionCount > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium text-gray-600">
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
              </svg>
              {questionCount}
            </span>
          )}
          {hasTimer && timerMinutes > 0 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium text-gray-600">
              <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
              {timerMinutes} мин
            </span>
          )}
          {templateLabel && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium text-indigo-700 bg-indigo-50">
              {templateLabel}
            </span>
          )}
        </div>

        <button className="self-start text-xs text-indigo-800 underline" onClick={copyLink}>Скопировать ссылку</button>
        {manualUrl && <input aria-label="Ссылка на квиз" className="w-full min-w-0 text-sm"
          readOnly value={manualUrl} onFocus={event => event.currentTarget.select()} />}
        {visibleKeywords.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {visibleKeywords.map((keyword) => (
              <span
                key={keyword.toLocaleLowerCase('ru-RU')}
                className="inline-flex items-center rounded-[0.7rem_0.25rem_0.7rem_0.25rem] border border-stone-200 bg-[#fffaf0] px-2 py-1 text-xs font-semibold text-stone-600"
              >
                {keyword}
              </span>
            ))}
            {hiddenKeywordCount > 0 && (
              <span className="inline-flex items-center rounded-[0.7rem_0.25rem_0.7rem_0.25rem] border border-stone-200 bg-stone-50 px-2 py-1 text-xs font-semibold text-stone-600">
                +{hiddenKeywordCount}
              </span>
            )}
          </div>
        )}

        {description && (
          <div>
            <p ref={descriptionRef} className={`text-sm text-gray-600 leading-relaxed ${descExpanded ? '' : 'line-clamp-2'}`}>
              {description}
            </p>
            {(clipped || descExpanded) && (
              <button
                aria-expanded={descExpanded}
                onClick={() => setDescExpanded(v => !v)}
                className="text-xs font-medium text-indigo-700 hover:text-indigo-700 transition-colors mt-0.5"
              >
                {descExpanded ? 'Свернуть' : 'Развернуть'}
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-between pt-0.5 mt-auto">
          {author ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="rounded-full bg-gradient-to-br from-indigo-100 to-violet-100 flex items-center justify-center text-xs font-bold text-indigo-700 shrink-0" style={{ width: 18, height: 18 }}>
                {author.charAt(0).toUpperCase()}
              </div>
              <span className="text-xs text-gray-600 truncate">{author}</span>
            </div>
          ) : (
            <div />
          )}
          <button
            disabled={copying !== null}
            onClick={() => onCopy(quiz)}
            className="shrink-0 text-sm font-medium text-indigo-800 hover:underline disabled:opacity-70 py-2"
            title="Копировать в редактор"
          >
            {copying === quiz.id ? 'Копирование…' : 'Копировать'}
          </button>
        </div>
      </div>
    </GalleryCard>
  );
};

export default React.memo(PublicQuizCard);
