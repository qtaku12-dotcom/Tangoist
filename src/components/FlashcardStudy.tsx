import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Rating } from 'ts-fsrs';
import confetti from 'canvas-confetti';
import {
  Volume2,
  X,
  Undo2,
  Sparkles,
} from 'lucide-react';
import type { Flashcard, AppSettings, Deck, ReviewRating } from '../types';
import { reviewCard, getNextIntervalPreviews } from '../services/fsrsService';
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
  const [history, setHistory] = useState<{ card: Flashcard; previousState: Flashcard }[]>([]);

  // スワイプ・ドラッグの物理動作
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // 退場（フェードアウト）アニメーション用
  const [isExiting, setIsExiting] = useState(false);
  const [exitRating, setExitRating] = useState<ReviewRating | null>(null);

  const currentCard = studyQueue[currentIndex];
  const nextCard = studyQueue[currentIndex + 1];

  // 音声再生
  const handlePlayAudio = useCallback(
    async (textToSpeak?: string) => {
      const text = textToSpeak || currentCard?.term;
      if (!text) return;
      setIsPlayingAudio(true);
      try {
        await playTTS(text, settings);
      } catch (err: any) {
        console.error(err);
      } finally {
        setIsPlayingAudio(false);
      }
    },
    [currentCard?.term, settings]
  );

  // カード表示時の自動再生
  useEffect(() => {
    if (currentCard && settings.autoPlayTTS) {
      handlePlayAudio(currentCard.term);
    }
  }, [currentCard?.id, settings.autoPlayTTS, handlePlayAudio]);

  // FSRS評価処理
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
      }

      const nextIndex = currentIndex + 1;
      if (nextIndex >= studyQueue.length && rating !== Rating.Again) {
        try {
          confetti({
            particleCount: 70,
            spread: 60,
            origin: { y: 0.6 },
          });
        } catch {}
      }
      setCurrentIndex(nextIndex);
    },
    [currentCard, currentIndex, onCardReviewed, settings.requestRetention, studyQueue.length]
  );

  // 取り消し (Undo)
  const handleUndo = useCallback(() => {
    if (history.length === 0 || currentIndex === 0 || isExiting) return;
    setHistory((prev) => prev.slice(0, -1));
    setCurrentIndex((prev) => prev - 1);
    setIsFlipped(false);
    setDragOffset({ x: 0, y: 0 });
  }, [history, currentIndex, isExiting]);

  // キーボードショートカット
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
      if (isExiting) return;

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
  }, [handlePlayAudio, handleRate, handleUndo, onClose, isExiting]);

  // スワイプ距離による4択判定
  const getSwipeRating = (dx: number): ReviewRating | null => {
    if (dx <= -130) return Rating.Again;
    if (dx < -40) return Rating.Hard;
    if (dx >= 130) return Rating.Easy;
    if (dx > 40) return Rating.Good;
    return null;
  };

  const activeSwipeRating = isExiting
    ? exitRating
    : isDragging
    ? getSwipeRating(dragOffset.x)
    : null;

  // ポインター操作
  const handlePointerDown = (e: React.PointerEvent) => {
    if (isExiting) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current || isExiting) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setDragOffset({ x: dx, y: dy * 0.35 });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging || isExiting) return;
    setIsDragging(false);

    const dx = dragOffset.x;
    const dy = dragOffset.y;
    const rating = getSwipeRating(dx);

    if (rating !== null) {
      setIsExiting(true);
      setExitRating(rating);

      const exitDistance = typeof window !== 'undefined' ? window.innerWidth * 1.2 : 600;
      const targetX = dx > 0 ? exitDistance : -exitDistance;
      const targetY = dy * 1.8;
      setDragOffset({ x: targetX, y: targetY });

      // 飛んでフェードアウトした後に次のカードに切り替え
      setTimeout(() => {
        handleRate(rating);
        setIsExiting(false);
        setExitRating(null);
        setDragOffset({ x: 0, y: 0 });
      }, 220);
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      setIsFlipped((prev) => !prev);
      setDragOffset({ x: 0, y: 0 });
    } else {
      setDragOffset({ x: 0, y: 0 });
    }

    dragStartRef.current = null;
  };

  const intervals = currentCard
    ? getNextIntervalPreviews(currentCard.fsrs, new Date(), settings.requestRetention)
    : null;

  // 4択専用カードの設定
  const getRatingCardConfig = (rating: ReviewRating | null) => {
    switch (rating) {
      case Rating.Again:
        return {
          bg: 'bg-rose-50/95 border-rose-200',
          text: 'text-rose-600',
          subText: 'text-rose-400',
          badge: 'bg-white text-rose-700 border-rose-200',
          label: 'もう一度',
          subLabel: 'Again',
          interval: intervals ? intervals[Rating.Again].intervalStr : '1分',
        };
      case Rating.Hard:
        return {
          bg: 'bg-amber-50/95 border-amber-200',
          text: 'text-amber-700',
          subText: 'text-amber-500',
          badge: 'bg-white text-amber-800 border-amber-200',
          label: '難しい',
          subLabel: 'Hard',
          interval: intervals ? intervals[Rating.Hard].intervalStr : '10分',
        };
      case Rating.Good:
        return {
          bg: 'bg-blue-50/95 border-blue-200',
          text: 'text-blue-700',
          subText: 'text-blue-500',
          badge: 'bg-white text-blue-800 border-blue-200',
          label: '正解',
          subLabel: 'Good',
          interval: intervals ? intervals[Rating.Good].intervalStr : '1日',
        };
      case Rating.Easy:
        return {
          bg: 'bg-emerald-50/95 border-emerald-200',
          text: 'text-emerald-700',
          subText: 'text-emerald-500',
          badge: 'bg-white text-emerald-800 border-emerald-200',
          label: '簡単',
          subLabel: 'Easy',
          interval: intervals ? intervals[Rating.Easy].intervalStr : '4日',
        };
      default:
        return null;
    }
  };

  const ratingConfig = getRatingCardConfig(activeSwipeRating);

  // 学習完了画面
  if (currentIndex >= studyQueue.length || !currentCard) {
    return (
      <div className="fixed inset-0 z-50 bg-slate-50 flex flex-col items-center justify-center p-6 text-center animate-fade-in">
        <div className="w-16 h-16 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-800 mb-5 shadow-sm">
          <Sparkles className="w-8 h-8" />
        </div>
        <h2 className="text-2xl font-bold text-slate-900 mb-2">セッション完了！</h2>
        <p className="text-slate-500 max-w-sm mb-8 text-sm leading-relaxed">
          {deck ? `「${deck.name}」` : '今日のカード'}の学習がすべて終了しました。
        </p>
        <button
          onClick={onClose}
          className="w-full max-w-xs py-3.5 px-6 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-2xl shadow-lg shadow-slate-900/20 transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 active:scale-95"
        >
          ホームに戻る
        </button>
      </div>
    );
  }

  const progressPercent = Math.round((currentIndex / studyQueue.length) * 100);

  const cardContainerStyle = ratingConfig
    ? `${ratingConfig.bg} shadow-md`
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 flex flex-col justify-between select-none">
      {/* 上部ヘッダー */}
      <div className="px-4 pt-4 pb-2 max-w-2xl mx-auto w-full">
        <div className="flex items-center justify-between mb-2">
          <button
            onClick={onClose}
            className="p-2 -ml-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-all active:scale-95"
          >
            <X className="w-5 h-5" />
          </button>
          <span className="text-xs font-bold text-slate-600 font-mono tracking-wider">
            {currentIndex + 1} / {studyQueue.length}
          </span>
          <button
            onClick={handleUndo}
            disabled={history.length === 0 || isExiting}
            className={`p-2 -mr-2 rounded-xl transition-all ${
              history.length === 0 || isExiting
                ? 'text-slate-300'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/60 active:scale-95'
            }`}
          >
            <Undo2 className="w-5 h-5" />
          </button>
        </div>
        <div className="w-full bg-slate-200 h-1.5 rounded-full overflow-hidden">
          <div
            className="bg-slate-900 h-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* カードコンテナエリア */}
      <div className="flex-1 flex items-center justify-center px-4 py-6 max-w-xl mx-auto w-full relative touch-none safe-area-bottom overflow-hidden">
        <div className="w-full h-[470px] sm:h-[530px] relative">
          {/* 背面のカード（次のカードをスタンバイ表示） */}
          {nextCard && (
            <div
              className="w-full h-full absolute inset-0 pointer-events-none transition-all duration-200 ease-out"
              style={{
                transform: isDragging || isExiting ? 'scale(1)' : 'scale(0.96) translateY(6px)',
                opacity: isDragging || isExiting ? 0.95 : 0.6,
              }}
            >
              <div className="w-full h-full bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 flex flex-col justify-center items-center shadow-xs">
                <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                  <h3 className="text-3xl sm:text-5xl font-extrabold tracking-tight break-words mb-8 text-slate-900">
                    {nextCard.term}
                  </h3>
                  <div className="p-3.5 rounded-full border bg-slate-100 text-slate-400 border-slate-200 shadow-sm">
                    <Volume2 className="w-5 h-5" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 前面のカード（現在操作中のカード） */}
          <div
            key={`${currentCard.id}-${currentIndex}`}
            className="w-full h-full perspective-1000 cursor-pointer relative z-10"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${dragOffset.x * 0.07}deg)`,
              opacity: isExiting ? 0 : 1,
              transition: isDragging
                ? 'none'
                : isExiting
                ? 'transform 0.22s cubic-bezier(0.2, 0.8, 0.4, 1), opacity 0.2s ease-out'
                : 'transform 0.25s cubic-bezier(0.2, 0.9, 0.3, 1)',
            }}
          >
            <div
              className={`w-full h-full relative transform-style-3d transition-transform duration-500 ${
                isFlipped ? 'rotate-y-180' : ''
              }`}
            >
              {/* 表面 */}
              <div
                className={`absolute inset-0 backface-hidden border rounded-3xl p-6 sm:p-8 flex flex-col justify-center items-center transition-colors duration-150 ${cardContainerStyle}`}
              >
                {ratingConfig ? (
                  <div className="flex flex-col items-center justify-center text-center my-auto w-full select-none">
                    <div className={`text-3xl sm:text-5xl font-black tracking-tight mb-1 ${ratingConfig.text}`}>
                      {ratingConfig.label}
                    </div>
                    <div className={`text-sm font-semibold tracking-widest uppercase mb-4 font-mono ${ratingConfig.subText}`}>
                      {ratingConfig.subLabel}
                    </div>
                    <div className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}>
                      次回: {ratingConfig.interval}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                    <h3 className="text-3xl sm:text-5xl font-extrabold tracking-tight break-words mb-8 text-slate-900">
                      {currentCard.term}
                    </h3>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onPointerUp={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        handlePlayAudio(currentCard.term);
                      }}
                      aria-label="発音を再生"
                      className={`p-3.5 rounded-full border transition-all duration-200 ${
                        isPlayingAudio
                          ? 'bg-slate-900 text-white border-slate-900 ring-4 ring-slate-900/10'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200 shadow-sm active:scale-95'
                      }`}
                    >
                      <Volume2 className={`w-5 h-5 ${isPlayingAudio ? 'animate-bounce' : ''}`} />
                    </button>
                  </div>
                )}
              </div>

              {/* 裏面 */}
              <div
                className={`absolute inset-0 backface-hidden rotate-y-180 border rounded-3xl p-6 sm:p-8 flex flex-col justify-between transition-colors duration-150 ${cardContainerStyle}`}
              >
                {ratingConfig ? (
                  <div className="flex flex-col items-center justify-center text-center my-auto w-full select-none">
                    <div className={`text-3xl sm:text-5xl font-black tracking-tight mb-1 ${ratingConfig.text}`}>
                      {ratingConfig.label}
                    </div>
                    <div className={`text-sm font-semibold tracking-widest uppercase mb-4 font-mono ${ratingConfig.subText}`}>
                      {ratingConfig.subLabel}
                    </div>
                    <div className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}>
                      次回: {ratingConfig.interval}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between items-center text-xs">
                      <span className="font-bold uppercase tracking-wider text-slate-400">定義</span>
                    </div>
                    <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                      <h4 className="text-2xl sm:text-4xl font-bold tracking-tight leading-snug break-words mb-8 text-slate-900">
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
                        className="p-3.5 rounded-full border bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-200 shadow-sm transition-all active:scale-95"
                      >
                        <Volume2 className="w-5 h-5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};


