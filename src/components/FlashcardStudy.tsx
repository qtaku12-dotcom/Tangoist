import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Rating, State } from 'ts-fsrs';
import confetti from 'canvas-confetti';
import {
  Volume2,
  RotateCw,
  X,
  Undo2,
  CheckCircle2,
  Sparkles,
  HelpCircle,
  VolumeX,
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

      // Record in undo history
      setHistory((prev) => [...prev, { card: updatedCard, previousState: currentCard }]);

      onCardReviewed(updatedCard, rating);

      // Reset card flip and drag offset
      setIsFlipped(false);
      setDragOffset({ x: 0, y: 0 });

      // If Again was chosen, re-queue card at end of session (Quizlet / Anki learning step behavior)
      if (rating === Rating.Again) {
        setStudyQueue((prev) => [...prev, updatedCard]);
      } else {
        setCompletedCount((prev) => prev + 1);
      }

      const nextIndex = currentIndex + 1;
      if (nextIndex >= studyQueue.length && rating !== Rating.Again) {
        setIsComplete(true);
        // Fire confetti celebration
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
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setCurrentIndex((prev) => prev - 1);
    setIsFlipped(false);
    setDragOffset({ x: 0, y: 0 });
    setCompletedCount((prev) => Math.max(0, prev - 1));
  }, [history, currentIndex]);

  // Keyboard navigation shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger if user is typing in an input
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
    setDragOffset({ x: dx, y: dy * 0.3 }); // Dampen vertical movement
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setIsDragging(false);

    const threshold = 120; // pixels to trigger swipe action
    if (dragOffset.x > threshold) {
      // Swiped right -> Good
      handleRate(Rating.Good);
    } else if (dragOffset.x < -threshold) {
      // Swiped left -> Again
      handleRate(Rating.Again);
    } else if (Math.abs(dragOffset.x) < 8 && Math.abs(dragOffset.y) < 8) {
      // Tap without moving -> Flip card
      setIsFlipped((prev) => !prev);
    } else {
      // Reset position
      setDragOffset({ x: 0, y: 0 });
    }

    dragStartRef.current = null;
  };

  const intervals = currentCard
    ? getNextIntervalPreviews(currentCard.fsrs, new Date(), settings.requestRetention)
    : null;

  const cardStateBadge = currentCard ? getStateBadge(currentCard.fsrs.state) : null;

  // Rotation and opacity calculations for drag animation
  const rotationDeg = dragOffset.x * 0.08;
  const swipeGoodOpacity = Math.min(1, Math.max(0, dragOffset.x / 100));
  const swipeAgainOpacity = Math.min(1, Math.max(0, -dragOffset.x / 100));

  if (isComplete || !currentCard) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col items-center justify-center p-6 text-center animate-fade-in">
        <div className="w-20 h-20 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 mb-6 shadow-xl shadow-indigo-500/10">
          <Sparkles className="w-10 h-10 animate-bounce" />
        </div>
        <h2 className="text-2xl font-bold text-white mb-2">セッション完了！</h2>
        <p className="text-slate-400 max-w-sm mb-8 text-sm leading-relaxed">
          {deck ? `「${deck.name}」` : '今日のカード'}の学習がすべて終了しました。FSRSが次回復習日時を最適化しました。
        </p>

        <div className="w-full max-w-xs bg-slate-900 border border-slate-800 rounded-xl p-4 mb-8">
          <div className="flex justify-between items-center text-sm py-1.5 border-b border-slate-800/80">
            <span className="text-slate-400">学習枚数</span>
            <span className="font-bold text-white">{completedCount} 枚</span>
          </div>
          <div className="flex justify-between items-center text-sm py-1.5">
            <span className="text-slate-400">アルゴリズム</span>
            <span className="font-semibold text-indigo-400">Anki FSRS v5/6</span>
          </div>
        </div>

        <button
          onClick={onClose}
          className="w-full max-w-xs py-3 px-6 bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-600 hover:to-violet-700 text-white font-semibold rounded-xl shadow-lg shadow-indigo-500/30 transition-all active:scale-95"
        >
          ホームに戻る
        </button>
      </div>
    );
  }

  const progressPercent = Math.round((currentIndex / studyQueue.length) * 100);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col justify-between select-none">
      {/* Top Header / Progress Bar */}
      <div className="px-4 pt-4 pb-2 max-w-2xl mx-auto w-full">
        <div className="flex items-center justify-between mb-2">
          <button
            onClick={onClose}
            className="p-2 -ml-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center space-x-2">
            <span className="text-xs font-semibold text-slate-400">
              {currentIndex + 1} / {studyQueue.length}
            </span>
            {cardStateBadge && (
              <span
                className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${cardStateBadge.color}`}
              >
                {cardStateBadge.label}
              </span>
            )}
          </div>

          <button
            onClick={handleUndo}
            disabled={history.length === 0}
            className={`p-2 -mr-2 rounded-lg transition ${
              history.length === 0
                ? 'text-slate-600 cursor-not-allowed'
                : 'text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
            title="直前の操作を取り消す (Cmd+Z)"
          >
            <Undo2 className="w-5 h-5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
          <div
            className="bg-gradient-to-r from-indigo-500 to-violet-500 h-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Fallback notification toast if any */}
        {ttsFeedback && (
          <div className="mt-2 text-[11px] text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2.5 py-1 rounded-md text-center">
            {ttsFeedback}
          </div>
        )}
      </div>

      {/* Main 3D Flashcard Container with Swipe Gesture */}
      <div
        ref={cardContainerRef}
        className="flex-1 flex items-center justify-center px-4 py-3 max-w-lg mx-auto w-full relative touch-none"
      >
        {/* Swipe Left Badge (Again) */}
        <div
          className="absolute left-8 top-12 z-20 pointer-events-none transform -rotate-12 bg-rose-500/90 text-white font-extrabold text-lg px-4 py-1.5 rounded-xl border-2 border-white shadow-xl transition-opacity"
          style={{ opacity: swipeAgainOpacity }}
        >
          もう一度 (Again)
        </div>

        {/* Swipe Right Badge (Good) */}
        <div
          className="absolute right-8 top-12 z-20 pointer-events-none transform rotate-12 bg-emerald-500/90 text-white font-extrabold text-lg px-4 py-1.5 rounded-xl border-2 border-white shadow-xl transition-opacity"
          style={{ opacity: swipeGoodOpacity }}
        >
          覚えた (Good)
        </div>

        {/* 3D Perspective Card Wrapper */}
        <div
          className="w-full h-[380px] sm:h-[420px] perspective-1000 cursor-pointer"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          style={{
            transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${rotationDeg}deg)`,
            transition: isDragging ? 'none' : 'transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)',
          }}
        >
          {/* Card inner with 3D flip transform */}
          <div
            className={`w-full h-full relative transform-style-3d transition-transform duration-500 ${
              isFlipped ? 'rotate-y-180' : ''
            }`}
          >
            {/* FRONT SIDE (Term + Phonetic + Audio) */}
            <div className="absolute inset-0 backface-hidden bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-slate-700/80 rounded-3xl p-6 flex flex-col justify-between shadow-2xl shadow-black/50">
              <div className="flex justify-between items-center text-xs text-slate-400">
                <span className="tracking-wide uppercase font-semibold text-indigo-400">用語 (Term)</span>
                <span className="text-slate-500 text-[11px]">タップで反転</span>
              </div>

              {/* Center: Term & Pronunciation */}
              <div className="flex flex-col items-center justify-center text-center my-auto px-2">
                <h3 className="text-3xl sm:text-4xl font-extrabold text-white tracking-tight break-words mb-3">
                  {currentCard.term}
                </h3>

                {currentCard.phonetic && (
                  <p className="text-sm font-mono text-indigo-300/90 mb-4 bg-indigo-950/40 px-3 py-1 rounded-full border border-indigo-800/40">
                    {currentCard.phonetic}
                  </p>
                )}

                {/* Audio button */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayAudio(currentCard.term);
                  }}
                  className={`flex items-center space-x-2 px-4 py-2 rounded-full border transition-all ${
                    isPlayingAudio
                      ? 'bg-indigo-600 text-white border-indigo-400 ring-4 ring-indigo-500/20 animate-pulse'
                      : 'bg-slate-800/80 hover:bg-slate-700 text-slate-200 border-slate-700'
                  }`}
                  aria-label="発音を再生"
                >
                  <Volume2 className={`w-4 h-4 ${isPlayingAudio ? 'animate-bounce' : ''}`} />
                  <span className="text-xs font-medium">発音を聴く</span>
                </button>
              </div>

              {/* Bottom hint */}
              <div className="text-center text-xs text-slate-500 flex items-center justify-center space-x-1">
                <RotateCw className="w-3 h-3" />
                <span>クリックまたはSpaceで答えを表示</span>
              </div>
            </div>

            {/* BACK SIDE (Definition + Term + Audio) */}
            <div className="absolute inset-0 backface-hidden rotate-y-180 bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-indigo-500/40 rounded-3xl p-6 flex flex-col justify-between shadow-2xl shadow-indigo-950/30">
              <div className="flex justify-between items-center text-xs text-slate-400">
                <span className="tracking-wide uppercase font-semibold text-emerald-400">定義 (Definition)</span>
                <span className="text-slate-500 text-[11px]">タップで戻る</span>
              </div>

              {/* Center: Definition & small term reminder */}
              <div className="flex flex-col items-center justify-center text-center my-auto px-2">
                <p className="text-xs text-indigo-400 font-semibold mb-1">
                  {currentCard.term}
                </p>
                <h4 className="text-2xl sm:text-3xl font-bold text-white tracking-tight leading-snug break-words mb-4">
                  {currentCard.definition}
                </h4>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePlayAudio(currentCard.term);
                  }}
                  className="p-2 rounded-full bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                  aria-label="再発音"
                >
                  <Volume2 className="w-4 h-4" />
                </button>
              </div>

              {/* Bottom: Reps & Stability Info */}
              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-800">
                <span>復習回数: {currentCard.fsrs.reps}回</span>
                <span>記憶定着度: {Math.round(currentCard.fsrs.stability * 10) / 10}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Rating Bar (FSRS 4-Grades with Live Intervals) */}
      <div className="px-4 pb-6 pt-2 max-w-lg mx-auto w-full safe-area-bottom">
        <div className="grid grid-cols-4 gap-2 mb-2">
          {/* Again (1) */}
          <button
            onClick={() => handleRate(Rating.Again)}
            className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 active:scale-95 transition-all group"
          >
            <span className="text-xs font-bold">もう一度</span>
            <span className="text-[11px] font-mono text-rose-300/80">
              {intervals ? intervals[Rating.Again].intervalStr : '1分'}
            </span>
            <span className="text-[9px] text-rose-400/50 mt-0.5 hidden sm:inline">[1]</span>
          </button>

          {/* Hard (2) */}
          <button
            onClick={() => handleRate(Rating.Hard)}
            className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 active:scale-95 transition-all group"
          >
            <span className="text-xs font-bold">難しい</span>
            <span className="text-[11px] font-mono text-amber-300/80">
              {intervals ? intervals[Rating.Hard].intervalStr : '10分'}
            </span>
            <span className="text-[9px] text-amber-400/50 mt-0.5 hidden sm:inline">[2]</span>
          </button>

          {/* Good (3) */}
          <button
            onClick={() => handleRate(Rating.Good)}
            className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 text-blue-400 active:scale-95 transition-all group"
          >
            <span className="text-xs font-bold">正解</span>
            <span className="text-[11px] font-mono text-blue-300/80">
              {intervals ? intervals[Rating.Good].intervalStr : '1日'}
            </span>
            <span className="text-[9px] text-blue-400/50 mt-0.5 hidden sm:inline">[3]</span>
          </button>

          {/* Easy (4) */}
          <button
            onClick={() => handleRate(Rating.Easy)}
            className="flex flex-col items-center justify-center py-2.5 px-1 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-400 active:scale-95 transition-all group"
          >
            <span className="text-xs font-bold">簡単</span>
            <span className="text-[11px] font-mono text-emerald-300/80">
              {intervals ? intervals[Rating.Easy].intervalStr : '4日'}
            </span>
            <span className="text-[9px] text-emerald-400/50 mt-0.5 hidden sm:inline">[4]</span>
          </button>
        </div>

        {/* Micro instructions / tips */}
        <div className="flex items-center justify-center space-x-3 text-[10px] text-slate-500 text-center">
          <span>👈 左スワイプ: もう一度</span>
          <span>•</span>
          <span>👉 右スワイプ: 正解</span>
          <span className="hidden sm:inline">•</span>
          <span className="hidden sm:inline">Space: 反転 / 1-4: 評価</span>
        </div>
      </div>
    </div>
  );
};
