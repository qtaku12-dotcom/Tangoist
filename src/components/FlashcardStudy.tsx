import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Rating, State } from 'ts-fsrs';
import confetti from 'canvas-confetti';
import {
  Volume2,
  Sparkles,
  Shuffle,
  Menu,
  RotateCcw,
  Layers,
  Plus,
} from 'lucide-react';
import type { Flashcard, AppSettings, Deck, ReviewRating } from '../types';
import { reviewCard, getNextIntervalPreviews } from '../services/fsrsService';
import { playTTS } from '../services/ttsService';

interface FlashcardStudyProps {
  cards: Flashcard[];
  totalCardCount: number;
  deck?: Deck;
  settings: AppSettings;
  isPracticeMode?: boolean;
  onCardReviewed: (card: Flashcard, rating: ReviewRating) => void;
  onCardUpdated: (card: Flashcard) => void;
  onOpenSidebar: () => void;
  onStartPracticeAll: () => void;
  onReturnToDailyDue: () => void;
  onNavigateToAdd: () => void;
}

export const FlashcardStudy: React.FC<FlashcardStudyProps> = ({
  cards,
  totalCardCount,
  deck,
  settings,
  isPracticeMode = false,
  onCardReviewed,
  onOpenSidebar,
  onStartPracticeAll,
  onReturnToDailyDue,
  onNavigateToAdd,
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

  // 退場アニメーション用
  const [isExiting, setIsExiting] = useState(false);
  const [exitRating, setExitRating] = useState<ReviewRating | null>(null);

  // キューが外部から切り替わったとき（例：ライブラリからフォルダ学習を開始した時）にリセット
  const sessionSignature = `${isPracticeMode ? 'practice' : 'daily'}-${deck?.id || 'all'}-${cards.length}`;
  const prevSignatureRef = useRef(sessionSignature);

  useEffect(() => {
    if (prevSignatureRef.current !== sessionSignature) {
      prevSignatureRef.current = sessionSignature;
      setStudyQueue([...cards]);
      setCurrentIndex(0);
      setIsFlipped(false);
      setDragOffset({ x: 0, y: 0 });
    }
  }, [sessionSignature, cards]);

  const currentCard = studyQueue[currentIndex];

  // 残り枚数の内訳（新規 / 学習・復習）
  const remainingCards = studyQueue.slice(currentIndex);
  const remainingNewCount = remainingCards.filter((c) => c.fsrs.state === State.New).length;
  const remainingReviewCount = remainingCards.length - remainingNewCount;

  // シャッフル処理
  const handleShuffle = useCallback(() => {
    if (studyQueue.length <= 1) return;
    setIsShuffling(true);

    const remaining = studyQueue.slice(currentIndex);
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [remaining[i], remaining[j]] = [remaining[j], remaining[i]];
    }

    setStudyQueue([...studyQueue.slice(0, currentIndex), ...remaining]);
    setIsFlipped(false);
    setDragOffset({ x: 0, y: 0 });

    setShowShuffleToast(true);
    setTimeout(() => setShowShuffleToast(false), 1200);
    setTimeout(() => setIsShuffling(false), 400);
  }, [studyQueue, currentIndex]);

  // 音声再生
  const handlePlayAudio = useCallback(
    async (textToSpeak: string) => {
      if (!textToSpeak) return;
      setIsPlayingAudio(true);
      try {
        await playTTS(textToSpeak, settings);
      } catch (err) {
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
  }, [currentCard?.id, currentIndex, settings.autoPlayTTS, settings.enableFrontTTS, handlePlayAudio]);

  // 裏面反転時の自動再生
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
            confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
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
          confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
        } catch {}
      }
      setCurrentIndex(nextIndex);
    },
    [currentCard, currentIndex, onCardReviewed, settings.requestRetention, studyQueue.length, isPracticeMode]
  );

  // MacBook / PC向けキーボードショートカット
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!currentCard || isExiting) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handlePlayAudio(isFlipped ? currentCard.definition : currentCard.term);
      } else if (e.key === '1') {
        handleRate(Rating.Again);
      } else if (e.key === '2' && !isPracticeMode) {
        handleRate(Rating.Hard);
      } else if (e.key === '3') {
        handleRate(Rating.Good);
      } else if (e.key === '4' && !isPracticeMode) {
        handleRate(Rating.Easy);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [currentCard, isExiting, isFlipped, isPracticeMode, handlePlayAudio, handleRate]);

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

  const handlePointerUp = () => {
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
  const isCompleted = currentIndex >= studyQueue.length || !currentCard;
  const progressPercent =
    studyQueue.length > 0 ? Math.min(100, Math.round((currentIndex / studyQueue.length) * 100)) : 100;

  const cardContainerStyle = ratingConfig
    ? `${ratingConfig.bg} shadow-md`
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  return (
    <div className="h-[100dvh] flex flex-col justify-between bg-slate-50 select-none overflow-hidden">
      {/* シャッフル完了トースト */}
      {showShuffleToast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-slate-900/90 backdrop-blur-sm text-white text-xs font-bold px-3.5 py-1.5 rounded-full shadow-lg flex items-center space-x-1.5 animate-fade-in pointer-events-none">
          <Shuffle className="w-3.5 h-3.5 text-blue-400" />
          <span>カードをシャッフルしました</span>
        </div>
      )}

      {/* 上部ミニマルバー（AIチャット風トップバー） */}
      <div className="px-4 pt-3 pb-2 max-w-2xl mx-auto w-full flex-shrink-0">
        <div className="flex items-center justify-between mb-2.5">
          {/* 左：サイドバー開閉ボタン */}
          <button
            type="button"
            onClick={onOpenSidebar}
            className="md:hidden p-2.5 -ml-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition active:scale-95"
            aria-label="サイドバーを開く"
          >
            <Menu className="w-5 h-5" />
          </button>
          <div className="hidden md:block w-9" />

          {/* 中央：モード＆残り枚数 */}
          <div className="flex flex-col items-center">
            {isPracticeMode ? (
              <div className="flex items-center space-x-2">
                <span className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full truncate max-w-[180px]">
                  {deck ? deck.name : '事前復習モード'}
                </span>
                <button
                  type="button"
                  onClick={onReturnToDailyDue}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center space-x-0.5 bg-white border border-slate-200 px-2 py-0.5 rounded-full shadow-2xs"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>通常へ</span>
                </button>
              </div>
            ) : !isCompleted ? (
              <div className="flex items-center space-x-2 text-xs font-bold text-slate-600 font-mono">
                <span className="text-blue-600">新規 {remainingNewCount}</span>
                <span className="text-slate-300">•</span>
                <span>復習 {remainingReviewCount}</span>
              </div>
            ) : (
              <span className="text-xs font-bold text-slate-500">今日の学習完了</span>
            )}
          </div>

          {/* 右：シャッフルボタン */}
          {!isCompleted && studyQueue.length > 1 ? (
            <button
              type="button"
              onClick={handleShuffle}
              className="p-2.5 -mr-2 rounded-xl text-slate-400 hover:text-slate-800 hover:bg-slate-200/60 transition active:scale-90"
              title="残りカードをシャッフル"
              aria-label="残りカードをシャッフル"
            >
              <Shuffle
                className={`w-4 h-4 transition-transform duration-300 ${
                  isShuffling ? 'rotate-180 text-blue-600' : ''
                }`}
              />
            </button>
          ) : (
            <div className="w-9" />
          )}
        </div>

        {/* プログレスバー */}
        <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
          <div
            className="bg-blue-600 h-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* メインエリア：カード表示 または 完了画面 */}
      <div className="flex-1 flex items-center justify-center px-4 pb-6 pt-2 max-w-xl mx-auto w-full relative touch-none overflow-hidden">
        {isCompleted ? (
          <div className="w-full bg-white border border-slate-200/90 rounded-3xl p-8 text-center shadow-sm flex flex-col items-center justify-center animate-fade-in">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 mb-5">
              <Sparkles className="w-8 h-8" />
            </div>

            <h2 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">
              {totalCardCount === 0
                ? 'まずは単語を追加しましょう'
                : isPracticeMode
                ? '練習セッション完了！'
                : '今日の復習はすべて完了！'}
            </h2>

            <p className="text-slate-500 max-w-xs mb-8 text-xs leading-relaxed">
              {totalCardCount === 0
                ? '新しい学習セットを作成すると、ここにFSRSスケジュールに沿った単語カードが表示されます。'
                : deck
                ? `「${deck.name}」の学習が終わりました。`
                : 'FSRSアルゴリズムにより、次回の最適なタイミングで再び出題されます。'}
            </p>

            <div className="w-full max-w-xs space-y-2.5">
              {totalCardCount === 0 ? (
                <button
                  type="button"
                  onClick={onNavigateToAdd}
                  className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-blue-600/20 flex items-center justify-center space-x-2 transition active:scale-95"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>単語セットを作成する</span>
                </button>
              ) : (
                <>
                  {isPracticeMode && (
                    <button
                      type="button"
                      onClick={onReturnToDailyDue}
                      className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-blue-600/20 transition active:scale-95"
                    >
                      今日のFSRS復習に戻る
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onStartPracticeAll}
                    className="w-full py-3.5 px-6 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-2xl border border-slate-200 flex items-center justify-center space-x-2 transition active:scale-95"
                  >
                    <Layers className="w-4 h-4 text-slate-500" />
                    <span>全カードを事前復習する ({totalCardCount}枚)</span>
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full h-full max-h-[640px] relative">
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
        )}
      </div>
    </div>
  );
};




