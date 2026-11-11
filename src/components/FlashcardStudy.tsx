import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Rating } from 'ts-fsrs';
import confetti from 'canvas-confetti';
import { Volume2, X, Sparkles, Shuffle } from 'lucide-react';
import type { Flashcard, AppSettings, Deck, ReviewRating } from '../types';
import { reviewCard, getNextIntervalPreviews } from '../services/fsrsService';
import { playTTS } from '../services/ttsService';

interface FlashcardStudyProps {
  cards: Flashcard[];
  deck?: Deck;
  settings: AppSettings;
  isPracticeMode?: boolean;
  onCardReviewed: (card: Flashcard, rating: ReviewRating) => void;
  onClose: () => void;
  onCardUpdated: (card: Flashcard) => void;
}

export const FlashcardStudy: React.FC<FlashcardStudyProps> = ({
  cards,
  deck,
  settings,
  isPracticeMode,
  onCardReviewed,
  onClose,
}) => {
  const [studyQueue, setStudyQueue] = useState<Flashcard[]>([...cards]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);

  // シャッフル演出用ステート
  const [isShuffling, setIsShuffling] = useState(false);
  const [showShuffleToast, setShowShuffleToast] = useState(false);

  // スワイプ・ドラッグの物理動作
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // 退場（フェードアウト）アニメーション用
  const [isExiting, setIsExiting] = useState(false);
  const [exitRating, setExitRating] = useState<ReviewRating | null>(null);

  const currentCard = studyQueue[currentIndex];

  // 全カードの即時シャッフル処理
  const handleShuffle = useCallback(() => {
    setIsShuffling(true);

    const shuffled = [...cards];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }

    setStudyQueue(shuffled);
    setCurrentIndex(0);
    setIsFlipped(false);
    setDragOffset({ x: 0, y: 0 });

    setShowShuffleToast(true);
    setTimeout(() => setShowShuffleToast(false), 1200);
    setTimeout(() => setIsShuffling(false), 400);
  }, [cards]);

  // 音声再生
  const handlePlayAudio = useCallback(
    async (textToSpeak: string) => {
      if (!textToSpeak) return;
      setIsPlayingAudio(true);
      try {
        await playTTS(textToSpeak, settings);
      } catch (err: any) {
        console.error(err);
      } finally {
        setIsPlayingAudio(false);
      }
    },
    [settings]
  );

  // 表面表示時の自動再生
  useEffect(() => {
    if (currentCard && settings.autoPlayTTS && settings.enableFrontTTS) {
      handlePlayAudio(currentCard.term);
    }
  }, [currentCard?.id, settings.autoPlayTTS, settings.enableFrontTTS, handlePlayAudio]);

  // 裏面に反転したときの自動再生
  useEffect(() => {
    if (isFlipped && currentCard && settings.autoPlayTTS && settings.enableBackTTS) {
      handlePlayAudio(currentCard.definition);
    }
  }, [isFlipped, currentCard?.id, settings.autoPlayTTS, settings.enableBackTTS, handlePlayAudio]);

  // 評価処理
  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentCard) return;
      if (isPracticeMode) {
        setIsFlipped(false);
        setDragOffset({ x: 0, y: 0 });
        if (rating === Rating.Again) {
          setStudyQueue((prev) => [...prev, currentCard]);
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
        return;
      }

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
    [currentCard, currentIndex, onCardReviewed, settings.requestRetention, studyQueue.length, isPracticeMode]
  );

  // スワイプ距離による判定
  const getSwipeRating = (dx: number): ReviewRating | null => {
    if (isPracticeMode) {
      if (dx <= -80) return Rating.Again;
      if (dx >= 80) return Rating.Good;
      return null;
    }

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

  const getRatingCardConfig = (rating: ReviewRating | null) => {
    if (isPracticeMode) {
      switch (rating) {
        case Rating.Again:
          return {
            bg: 'bg-rose-50 border-rose-200',
            text: 'text-rose-600',
            subText: 'text-rose-400',
            badge: 'bg-white text-rose-700 border-rose-200',
            label: '分からない',
            subLabel: '',
            interval: '',
          };
        case Rating.Good:
          return {
            bg: 'bg-blue-50 border-blue-200',
            text: 'text-blue-700',
            subText: 'text-blue-500',
            badge: 'bg-white text-blue-800 border-blue-200',
            label: '分かる',
            subLabel: '',
            interval: '',
          };
        default:
          return null;
      }
    }
    switch (rating) {
      case Rating.Again:
        return {
          bg: 'bg-rose-50 border-rose-200',
          text: 'text-rose-600',
          subText: 'text-rose-400',
          badge: 'bg-white text-rose-700 border-rose-200',
          label: 'もう一度',
          subLabel: 'Again',
          interval: intervals ? intervals[Rating.Again].intervalStr : '1分',
        };
      case Rating.Hard:
        return {
          bg: 'bg-amber-50 border-amber-200',
          text: 'text-amber-700',
          subText: 'text-amber-500',
          badge: 'bg-white text-amber-800 border-amber-200',
          label: '難しい',
          subLabel: 'Hard',
          interval: intervals ? intervals[Rating.Hard].intervalStr : '10分',
        };
      case Rating.Good:
        return {
          bg: 'bg-blue-50 border-blue-200',
          text: 'text-blue-700',
          subText: 'text-blue-500',
          badge: 'bg-white text-blue-800 border-blue-200',
          label: '正解',
          subLabel: 'Good',
          interval: intervals ? intervals[Rating.Good].intervalStr : '1日',
        };
      case Rating.Easy:
        return {
          bg: 'bg-emerald-50 border-emerald-200',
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
      {/* シャッフル完了トースト */}
      {showShuffleToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-slate-900/90 backdrop-blur-sm text-white text-xs font-bold px-3.5 py-1.5 rounded-full shadow-lg flex items-center space-x-1.5 animate-fade-in pointer-events-none">
          <Shuffle className="w-3.5 h-3.5 text-blue-400" />
          <span>カードをシャッフルしました</span>
        </div>
      )}

      {/* 上部ヘッダー */}
      <div className="px-4 pt-4 pb-2 max-w-2xl mx-auto w-full">
        <div className="flex items-center justify-between mb-4">
          <button
            onClick={onClose}
            className="p-5 -ml-5 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-all active:scale-95"
            aria-label="学習を終了"
          >
            <X className="w-5 h-5" />
          </button>

          <span className="text-xs font-bold text-slate-600 font-mono tracking-wider">
            {currentIndex + 1} / {studyQueue.length}
          </span>

          {/* 右上部: 事前復習時にシャッフルボタンを表示 */}
          {isPracticeMode ? (
            <button
              type="button"
              onClick={handleShuffle}
              className="p-2 -mr-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition-all active:scale-90"
              title="カードをシャッフル"
              aria-label="カードをシャッフル"
            >
              <Shuffle
                className={`w-5 h-5 transition-transform duration-300 ${
                  isShuffling ? 'rotate-180 text-blue-600' : ''
                }`}
              />
            </button>
          ) : (
            <div className="w-9 h-9" />
          )}
        </div>

        <div className="w-full bg-slate-200 h-4.5 sm:h-3 rounded-full overflow-hidden">
          <div
            className="bg-blue-600 h-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* カードコンテナエリア */}
      <div className="flex-1 flex items-center justify-center px-4 py-6 max-w-xl mx-auto w-full relative touch-none safe-area-bottom overflow-hidden">
        <div className="w-full h-[550px] sm:h-[620px] relative">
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
                    {!isPracticeMode && (
                      <div className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}>
                        次回: {ratingConfig.interval}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                    <h3
                      className={`text-3xl sm:text-5xl font-extrabold tracking-tight break-words text-slate-900 ${
                        settings.enableFrontTTS ? 'mb-8' : ''
                      }`}
                    >
                      {currentCard.term}
                    </h3>
                    {settings.enableFrontTTS && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayAudio(currentCard.term);
                        }}
                        aria-label="表面の発音を再生"
                        className={`p-3.5 rounded-full border transition-all duration-200 ${
                          isPlayingAudio
                            ? 'bg-blue-600 text-white border-blue-600 ring-4 ring-blue-600/20'
                            : 'bg-blue-50 hover:bg-blue-100 text-blue-600 border-blue-200 shadow-sm active:scale-95'
                        }`}
                      >
                        <Volume2 className={`w-5 h-5 ${isPlayingAudio ? 'animate-bounce' : ''}`} />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* 裏面 */}
              <div
                className={`absolute inset-0 backface-hidden rotate-y-180 border rounded-3xl p-6 sm:p-8 flex flex-col justify-center items-center transition-colors duration-150 ${cardContainerStyle}`}
              >
                {ratingConfig ? (
                  <div className="flex flex-col items-center justify-center text-center my-auto w-full select-none">
                    <div className={`text-3xl sm:text-5xl font-black tracking-tight mb-1 ${ratingConfig.text}`}>
                      {ratingConfig.label}
                    </div>
                    <div className={`text-sm font-semibold tracking-widest uppercase mb-4 font-mono ${ratingConfig.subText}`}>
                      {ratingConfig.subLabel}
                    </div>
                    {!isPracticeMode && (
                      <div className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}>
                        次回: {ratingConfig.interval}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                    <h4
                      className={`text-2xl sm:text-4xl font-bold tracking-tight leading-snug break-words text-slate-900 ${
                        settings.enableBackTTS ? 'mb-8' : ''
                      }`}
                    >
                      {currentCard.definition}
                    </h4>
                    {settings.enableBackTTS && (
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        onPointerUp={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayAudio(currentCard.definition);
                        }}
                        aria-label="裏面の発音を再生"
                        className={`p-3.5 rounded-full border transition-all duration-200 ${
                          isPlayingAudio
                            ? 'bg-blue-600 text-white border-blue-600 ring-4 ring-blue-600/20'
                            : 'bg-blue-50 hover:bg-blue-100 text-blue-600 border-blue-200 shadow-sm active:scale-95'
                        }`}
                      >
                        <Volume2 className={`w-5 h-5 ${isPlayingAudio ? 'animate-bounce' : ''}`} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};



