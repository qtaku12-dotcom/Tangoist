import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Rating, State } from 'ts-fsrs';
import confetti from 'canvas-confetti';
import {
  Volume2,
  X,
  Undo2,
  Sparkles,
} from 'lucide-react';
import type { Flashcard, AppSettings, Deck, ReviewRating } from '../types';
import { reviewCard, getNextIntervalPreviews, getStateBadge } from '../services/fsrsService';
import { playTTS } from '../services/ttsService';

interface FlashcardStudyProps {
  cards: Flashcard[];
  deck?: Deck;
  settings: AppSettings;
  onCardReviewed: (card: Flashcard, rating: ReviewRating) => void;
  onClose: () => void;
  onCardUpdated: (card: Flashcard) => void;
}

export const FlashcardStudy: React.FC<FlashcardStudyProps> = ({
  cards,
  deck,
  settings,
  onCardReviewed,
  onClose,
}) => {
  const [studyQueue, setStudyQueue] = useState<Flashcard[]>([...cards]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [completedCount, setCompletedCount] = useState(0);
  const [isComplete, setIsComplete] = useState(false);
  const [history, setHistory] = useState<{ card: Flashcard; previousState: Flashcard }[]>([]);
  const [ttsFeedback, setTtsFeedback] = useState<string | null>(null);

  // Swipe / Drag gesture state
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const cardContainerRef = useRef<HTMLDivElement>(null);

  const currentCard = studyQueue[currentIndex];

  // Play audio for current term
  const handlePlayAudio = useCallback(
    async (textToSpeak?: string) => {
      const text = textToSpeak || currentCard?.term;
      if (!text) return;
      setIsPlayingAudio(true);
      setTtsFeedback(null);
      try {
        const res = await playTTS(text, settings);
        if (res.usedFallback && res.errorMessage) {
          setTtsFeedback(res.errorMessage);
        }
      } catch (err: any) {
        console.error(err);
      } finally {
        setIsPlayingAudio(false);
      }
    },
    [currentCard?.term, settings]
  );

  // Auto-play audio when a new card is shown
  useEffect(() => {
    if (currentCard && settings.autoPlayTTS && !isComplete) {
      handlePlayAudio(currentCard.term);
    }
  }, [currentCard?.id, settings.autoPlayTTS, isComplete, handlePlayAudio]);

  // Handle rating with FSRS
  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentCard) return;

      const { card: updatedFSRSCard } = reviewCard(
        currentCard.fsrs,
        rating,
        new Date(),
        settings.requestRetention
      );

      const updatedCard: Flashcard = {
        ...currentCard,
        fsrs: updatedFSRSCard,
      };

      setHistory((prev) => [...prev, { card: updatedCard, previousState: currentCard }]);
      onCardReviewed(updatedCard, rating);

      setIsFlipped(false);
      setDragOffset({ x: 0, y: 0 });

      if (rating === Rating.Again) {
        setStudyQueue((prev) => [...prev, updatedCard]);
      } else {
        setCompletedCount((prev) => prev + 1);
      }

      const nextIndex = currentIndex + 1;
      if (nextIndex >= studyQueue.length && rating !== Rating.Again) {
        setIsComplete(true);
        try {
          confetti({
            particleCount: 80,
            spread: 70,
            origin: { y: 0.6 },
          });
        } catch {}
      } else {
        setCurrentIndex(nextIndex);
      }
    },
    [currentCard, currentIndex, onCardReviewed, settings.requestRetention, studyQueue.length]
  );

  // Handle Undo
  const handleUndo = useCallback(() => {
    if (history.length === 0 || currentIndex === 0) return;
    setHistory((prev) => prev.slice(0, -1));
    setCurrentIndex((prev) => prev - 1);
    setIsFlipped(false);
    setDragOffset({ x: 0, y: 0 });
    setCompletedCount((prev) => Math.max(0, prev - 1));
  }, [history, currentIndex]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;

      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === '1') {
        e.preventDefault();
        handleRate(Rating.Again);
      } else if (e.key === '2') {
        e.preventDefault();
        handleRate(Rating.Hard);
      } else if (e.key === '3') {
        e.preventDefault();
        handleRate(Rating.Good);
      } else if (e.key === '4') {
        e.preventDefault();
        handleRate(Rating.Easy);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handlePlayAudio();
      } else if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handlePlayAudio, handleRate, handleUndo, onClose]);

  // 4択スワイプターゲット判定
  const getSwipeRating = (dx: number): ReviewRating | null => {
    if (dx <= -130) return Rating.Again;
    if (dx < -40) return Rating.Hard;
    if (dx >= 130) return Rating.Easy;
    if (dx > 40) return Rating.Good;
    return null;
  };

  const activeSwipeRating = isDragging ? getSwipeRating(dragOffset.x) : null;

  // Pointer / Touch gestures
  const handlePointerDown = (e: React.PointerEvent) => {
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setDragOffset({ x: dx, y: dy * 0.35 });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);

    const dx = dragOffset.x;
    const dy = dragOffset.y;
    const rating = getSwipeRating(dx);

    if (rating !== null) {
      handleRate(rating);
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      // タップ判定: カード反転
      setIsFlipped((prev) => !prev);
    } else {
      setDragOffset({ x: 0, y: 0 });
    }

    dragStartRef.current = null;
  };

  const intervals = currentCard
    ? getNextIntervalPreviews(currentCard.fsrs, new Date(), settings.requestRetention)
    : null;

  // 4択に合わせたカード色とスタイルの動的クラス
  const getCardStyle = () => {
    switch (activeSwipeRating) {
      case Rating.Again: return { bg: 'bg-rose-500 border-rose-600', label: 'もう一度 (Again)', interval: intervals ? intervals[Rating.Again].intervalStr : '' };
      case Rating.Hard: return { bg: 'bg-amber-500 border-amber-600', label: '難しい (Hard)', interval: intervals ? intervals[Rating.Hard].intervalStr : '' };
      case Rating.Good: return { bg: 'bg-blue-500 border-blue-600', label: '正解 (Good)', interval: intervals ? intervals[Rating.Good].intervalStr : '' };
      case Rating.Easy: return { bg: 'bg-emerald-500 border-emerald-600', label: '簡単 (Easy)', interval: intervals ? intervals[Rating.Easy].intervalStr : '' };
      default: return { bg: 'bg-white border-slate-200', label: null, interval: null };
    }
  };
  const currentStyle = getCardStyle();

  if (isComplete || !currentCard) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-50 flex flex-col items-center justify-center p-6 text-center animate-fade-in">
        <div className="w-20 h-20 rounded-2xl bg-blue-100 border border-blue-200 flex items-center justify-center text-blue-600 mb-6 shadow-xl shadow-blue-500/10">
          <Sparkles className="w-10 h-10 animate-bounce" />
        </div>
        <h2 className="text-2xl font-bold text-slate-900 mb-2">セッション完了！</h2>
        <p className="text-slate-500 max-w-sm mb-8 text-sm leading-relaxed">
          {deck ? `「${deck.name}」` : '今日のカード'}の学習がすべて終了しました。
        </p>
        <button onClick={onClose} className="w-full max-w-xs py-3 px-6 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-lg shadow-blue-500/30 transition-all active:scale-95">
          ホームに戻る
        </button>
      </div>
    );
  }

  const progressPercent = Math.round((currentIndex / studyQueue.length) * 100);

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 flex flex-col justify-between select-none">
      <div className="px-4 pt-4 pb-2 max-w-2xl mx-auto w-full">
        <div className="flex items-center justify-between mb-2">
          <button onClick={onClose} className="p-2 -ml-2 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition">
            <X className="w-5 h-5" />
          </button>
          <div className="flex items-center space-x-2">
            <span className="text-xs font-semibold text-slate-500">{currentIndex + 1} / {studyQueue.length}</span>
          </div>
          <button onClick={handleUndo} disabled={history.length === 0} className={`p-2 -mr-2 rounded-lg transition ${history.length === 0 ? 'text-slate-300' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-200'}`}>
            <Undo2 className="w-5 h-5" />
          </button>
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
          <div className="bg-blue-500 h-full transition-all duration-300" style={{ width: `${progressPercent}%` }} />
        </div>
      </div>

      <div ref={cardContainerRef} className="flex-1 flex items-center justify-center px-4 py-2 max-w-xl mx-auto w-full relative touch-none">
        <div
          className="w-full h-[450px] sm:h-[510px] perspective-1000 cursor-pointer"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${dragOffset.x * 0.07}deg)`,
            transition: isDragging ? 'none' : 'transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)',
          }}
        >
          <div className={`w-full h-full relative transform-style-3d transition-transform duration-500 ${isFlipped ? 'rotate-y-180' : ''}`}>
            
            {/* スワイプ時の判定オーバーレイ */}
            {currentStyle.label && (
              <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-white/40 backdrop-blur-[2px] rounded-3xl pointer-events-none transition-all">
                <div className={`text-center px-6 py-4 rounded-2xl shadow-2xl border ${currentStyle.bg} border-white/30 scale-110`}>
                  <div className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white drop-shadow-md">
                    {currentStyle.label}
                  </div>
                  {currentStyle.interval && (
                    <div className="text-sm sm:text-base font-bold mt-1 text-white/90 font-mono">
                      次回: {currentStyle.interval}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 表面 */}
            <div className={`absolute inset-0 backface-hidden border rounded-3xl p-6 sm:p-8 flex flex-col justify-center items-center shadow-xl transition-colors duration-150 ${currentStyle.bg}`}>
              <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                <h3 className={`text-3xl sm:text-5xl font-extrabold tracking-tight break-words mb-8 transition-colors ${activeSwipeRating !== null ? 'text-white' : 'text-slate-900'}`}>
                  {currentCard.term}
                </h3>
                {/* 文字なし・アイコンのみの発音ボタン (反転を防止) */}
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayAudio(currentCard.term);
                  }}
                  aria-label="発音を再生"
                  className={`p-3.5 rounded-full border transition-all ${
                    activeSwipeRating !== null
                      ? 'bg-white/20 text-white border-white/40'
                      : isPlayingAudio
                      ? 'bg-blue-600 text-white border-blue-400 ring-4 ring-blue-500/20 animate-pulse'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-300 shadow-sm active:scale-95'
                  }`}
                >
                  <Volume2 className={`w-6 h-6 ${isPlayingAudio ? 'animate-bounce' : ''}`} />
                </button>
              </div>
            </div>

            {/* 裏面 */}
            <div className={`absolute inset-0 backface-hidden rotate-y-180 border rounded-3xl p-6 sm:p-8 flex flex-col justify-between shadow-xl transition-colors duration-150 ${currentStyle.bg}`}>
              <div className="flex justify-between items-center text-xs opacity-75">
                <span className="font-bold uppercase tracking-wider text-xs">答え</span>
              </div>
              <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                {/* 意味の上の単語表示を削除し、定義のみを中央配置 */}
                <h4 className={`text-2xl sm:text-4xl font-bold tracking-tight leading-snug break-words mb-8 transition-colors ${activeSwipeRating !== null ? 'text-white' : 'text-slate-900'}`}>
                  {currentCard.definition}
                </h4>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayAudio(currentCard.term);
                  }}
                  aria-label="発音を再生"
                  className={`p-3.5 rounded-full border transition-all ${
                    activeSwipeRating !== null
                      ? 'bg-white/20 text-white border-white/40'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-300 active:scale-95'
                  }`}
                >
                  <Volume2 className="w-5 h-5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4つの評価ボタン */}
      <div className="px-4 pb-6 pt-2 max-w-lg mx-auto w-full safe-area-bottom">
        <div className="grid grid-cols-4 gap-2 mb-2">
          <button onClick={() => handleRate(Rating.Again)} className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-600 active:scale-95 transition-all">
            <span className="text-xs font-bold">もう一度</span>
            <span className="text-[11px] font-mono text-rose-500">{intervals ? intervals[Rating.Again].intervalStr : '1分'}</span>
          </button>
          <button onClick={() => handleRate(Rating.Hard)} className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-600 active:scale-95 transition-all">
            <span className="text-xs font-bold">難しい</span>
            <span className="text-[11px] font-mono text-amber-500">{intervals ? intervals[Rating.Hard].intervalStr : '10分'}</span>
          </button>
          <button onClick={() => handleRate(Rating.Good)} className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-600 active:scale-95 transition-all">
            <span className="text-xs font-bold">正解</span>
            <span className="text-[11px] font-mono text-blue-500">{intervals ? intervals[Rating.Good].intervalStr : '1日'}</span>
          </button>
          <button onClick={() => handleRate(Rating.Easy)} className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-600 active:scale-95 transition-all">
            <span className="text-xs font-bold">簡単</span>
            <span className="text-[11px] font-mono text-emerald-500">{intervals ? intervals[Rating.Easy].intervalStr : '4日'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
