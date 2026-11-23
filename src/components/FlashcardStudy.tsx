import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Rating } from 'ts-fsrs';
import confetti from 'canvas-confetti';
import {
  Volume2,
  Sparkles,
  Shuffle,
  Menu,
  Layers,
  Plus,
  ChevronDown,
  Check,
  BookOpen,
  RotateCcw,
  ArrowRight,
  ArrowLeft,
} from 'lucide-react';
import type {
  Flashcard,
  AppSettings,
  Deck,
  ReviewRating,
  StudyModeType,
  CustomStudySession,
} from '../types';
import {
  reviewCard,
  getNextIntervalPreviews,
  getFSRSDueCards,
} from '../services/fsrsService';
import { getTodayNewCardsCount } from '../services/storageService';
import { playTTS } from '../services/ttsService';

export type { StudyModeType };

interface FlashcardStudyProps {
  cards: Flashcard[];
  allCards: Flashcard[];
  decks: Deck[];
  deck?: Deck;
  studyMode: StudyModeType;
  selectedDeckId: string | null;
  customSession?: CustomStudySession | null;
  settings: AppSettings;
  onCardReviewed: (card: Flashcard, rating: ReviewRating) => void;
  onCardUpdated: (card: Flashcard) => void;
  onOpenSidebar: () => void;
  onSelectTarget: (mode: StudyModeType, deckId: string | null) => void;
  onExitCustomSession?: () => void;
  onNavigateToAdd: () => void;
}

const SHUFFLE_PREF_KEY = 'tangoist_shuffle_enabled';

function shuffleCards(list: Flashcard[]): Flashcard[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sortByAddedOrder(list: Flashcard[]): Flashcard[] {
  return [...list].sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );
}

export const FlashcardStudy: React.FC<FlashcardStudyProps> = ({
  cards,
  allCards,
  decks,
  deck,
  studyMode,
  selectedDeckId,
  customSession,
  settings,
  onCardReviewed,
  onOpenSidebar,
  onSelectTarget,
  onExitCustomSession,
  onNavigateToAdd,
}) => {
  const isLoopMode = studyMode === 'loop' || Boolean(customSession);
  const isReverse = Boolean(customSession?.reverseCard);

  // 2段階シャッフル状態（OFF: 追加順 / ON: シャッフル）
  const [isShuffleEnabled, setIsShuffleEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(SHUFFLE_PREF_KEY) === 'true';
  });

  const [studyQueue, setStudyQueue] = useState<Flashcard[]>(() =>
    isShuffleEnabled ? shuffleCards(cards) : sortByAddedOrder(cards)
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);

  // ラウンド制周回モード用ステート
  const [roundNumber, setRoundNumber] = useState(1);
  const [missedCards, setMissedCards] = useState<Flashcard[]>([]);
  const [isRoundSummary, setIsRoundSummary] = useState(false);
  const [restartKey, setRestartKey] = useState(0);

  // ドロップダウン＆フォルダアコーディオンの開閉
  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const [isFolderListOpen, setIsFolderListOpen] = useState(false);

  // スワイプ・ドラッグの物理動作
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  // 退場アニメーション用
  const [isExiting, setIsExiting] = useState(false);
  const [exitRating, setExitRating] = useState<ReviewRating | null>(null);

  const closeMenu = useCallback(() => {
    setIsModeMenuOpen(false);
    setIsFolderListOpen(false);
  }, []);

  // モードや対象デッキ、カスタムセッションが切り替わったときにセッション全体をリセット
  const sessionSignature = `${
    customSession
      ? `custom-${customSession.title}`
      : `${studyMode}-${selectedDeckId || 'all'}`
  }-${cards.length === 0 ? 'empty' : 'active'}-${restartKey}`;
  const prevSignatureRef = useRef(sessionSignature);

  useEffect(() => {
    if (prevSignatureRef.current !== sessionSignature) {
      prevSignatureRef.current = sessionSignature;
      const nextQueue = isShuffleEnabled
        ? shuffleCards(cards)
        : sortByAddedOrder(cards);
      setStudyQueue(nextQueue);
      setCurrentIndex(0);
      setRoundNumber(1);
      setMissedCards([]);
      setIsRoundSummary(false);
      setIsFlipped(false);
      setDragOffset({ x: 0, y: 0 });
    }
  }, [sessionSignature, cards, isShuffleEnabled]);

  // 次の周を開始する（現在のシャッフル状態を維持）
  const handleStartNextRound = useCallback(() => {
    if (missedCards.length === 0) return;
    const nextQueue = isShuffleEnabled
      ? shuffleCards(missedCards)
      : sortByAddedOrder(missedCards);
    setStudyQueue(nextQueue);
    setRoundNumber((prev) => prev + 1);
    setMissedCards([]);
    setCurrentIndex(0);
    setIsFlipped(false);
    setDragOffset({ x: 0, y: 0 });
    setIsRoundSummary(false);
  }, [missedCards, isShuffleEnabled]);

  // 第1周からやり直す
  const handleRestartLoop = useCallback(() => {
    setRestartKey((prev) => prev + 1);
  }, []);

  // ドロップダウン内の枚数表示用データ
  const todayNewCount = useMemo(() => getTodayNewCardsCount(allCards), [allCards]);

  const allFsrsDueCount = useMemo(() => {
    return getFSRSDueCards(allCards, settings.newCardsPerDay, todayNewCount)
      .dueCards.length;
  }, [allCards, settings.newCardsPerDay, todayNewCount]);

  const deckCountsMap = useMemo(() => {
    const map: Record<string, { total: number; fsrsDue: number }> = {};
    for (const d of decks) {
      const dCards = allCards.filter((c) => c.deckId === d.id);
      const fsrsDue = getFSRSDueCards(
        dCards,
        settings.newCardsPerDay,
        todayNewCount
      ).dueCards.length;
      map[d.id] = { total: dCards.length, fsrsDue };
    }
    return map;
  }, [decks, allCards, settings.newCardsPerDay, todayNewCount]);

  const currentCard = studyQueue[currentIndex];

  // シャッフル2段階トグル処理（OFF: 追加順 ⇄ ON: シャッフル）
  const handleToggleShuffle = useCallback(() => {
    const nextEnabled = !isShuffleEnabled;
    setIsShuffleEnabled(nextEnabled);
    localStorage.setItem(SHUFFLE_PREF_KEY, String(nextEnabled));

    if (studyQueue.length > 0 && currentIndex < studyQueue.length) {
      const done = studyQueue.slice(0, currentIndex);
      const remaining = studyQueue.slice(currentIndex);
      const reordered = nextEnabled
        ? shuffleCards(remaining)
        : sortByAddedOrder(remaining);

      setStudyQueue([...done, ...reordered]);
      setIsFlipped(false);
      setDragOffset({ x: 0, y: 0 });
    }
  }, [isShuffleEnabled, studyQueue, currentIndex]);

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

  // 表面表示時の自動再生（通常モードのみ）
  useEffect(() => {
    if (
      !isReverse &&
      currentCard &&
      !isRoundSummary &&
      settings.autoPlayTTS &&
      settings.enableFrontTTS
    ) {
      handlePlayAudio(currentCard.term);
    }
  }, [
    isReverse,
    currentCard?.id,
    currentIndex,
    roundNumber,
    isRoundSummary,
    settings.autoPlayTTS,
    settings.enableFrontTTS,
    handlePlayAudio,
  ]);

  // 裏面反転時の自動再生（逆引きモード時は英単語を自動再生）
  useEffect(() => {
    if (isFlipped && currentCard && !isRoundSummary) {
      if (isReverse) {
        handlePlayAudio(currentCard.term);
      } else if (settings.autoPlayTTS && settings.enableBackTTS) {
        handlePlayAudio(currentCard.definition);
      }
    }
  }, [
    isFlipped,
    isReverse,
    currentCard?.id,
    isRoundSummary,
    settings.autoPlayTTS,
    settings.enableBackTTS,
    handlePlayAudio,
  ]);

  // 評価処理
  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentCard) return;

      if (isLoopMode) {
        setIsFlipped(false);
        setDragOffset({ x: 0, y: 0 });

        const nextMissed =
          rating === Rating.Again ? [...missedCards, currentCard] : missedCards;
        if (rating === Rating.Again) {
          setMissedCards(nextMissed);
        }

        const nextIndex = currentIndex + 1;
        if (nextIndex >= studyQueue.length) {
          if (nextMissed.length === 0) {
            try {
              confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
            } catch {}
            setCurrentIndex(nextIndex);
          } else {
            setCurrentIndex(nextIndex);
            setIsRoundSummary(true);
          }
        } else {
          setCurrentIndex(nextIndex);
        }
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
    [
      currentCard,
      currentIndex,
      missedCards,
      onCardReviewed,
      settings.requestRetention,
      studyQueue.length,
      isLoopMode,
    ]
  );

  // MacBook / PC向けキーボードショートカット
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isExiting || isModeMenuOpen) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;

      if (isRoundSummary) {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          handleStartNextRound();
        }
        return;
      }

      if (!currentCard) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (isReverse) {
          if (isFlipped) handlePlayAudio(currentCard.term);
        } else {
          handlePlayAudio(isFlipped ? currentCard.definition : currentCard.term);
        }
      } else if (e.key === '1') {
        handleRate(Rating.Again);
      } else if (e.key === '2' && !isLoopMode) {
        handleRate(Rating.Hard);
      } else if (e.key === '3') {
        handleRate(Rating.Good);
      } else if (e.key === '4' && !isLoopMode) {
        handleRate(Rating.Easy);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentCard,
    isExiting,
    isModeMenuOpen,
    isRoundSummary,
    isFlipped,
    isLoopMode,
    isReverse,
    handlePlayAudio,
    handleRate,
    handleStartNextRound,
  ]);

  // スワイプ距離による判定
  const getSwipeRating = (dx: number): ReviewRating | null => {
    if (isLoopMode) {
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
    if (isExiting || isModeMenuOpen || isRoundSummary) return;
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

      const exitDistance =
        typeof window !== 'undefined' ? window.innerWidth * 1.2 : 600;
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
    ? getNextIntervalPreviews(
        currentCard.fsrs,
        new Date(),
        settings.requestRetention
      )
    : null;

  const getRatingCardConfig = (rating: ReviewRating | null) => {
    if (isLoopMode) {
      switch (rating) {
        case Rating.Again:
          return {
            bg: 'bg-rose-50 border-rose-200',
            text: 'text-rose-600',
            subText: 'text-rose-400',
            badge: 'bg-white text-rose-700 border-rose-200',
            label: '分からない',
            subLabel: '次周へ持ち越し',
            interval: '',
          };
        case Rating.Good:
          return {
            bg: 'bg-blue-50 border-blue-200',
            text: 'text-blue-700',
            subText: 'text-blue-500',
            badge: 'bg-white text-blue-800 border-blue-200',
            label: '分かる',
            subLabel: 'クリア',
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
  const isCompleted =
    !isRoundSummary && (currentIndex >= studyQueue.length || !currentCard);
  const progressPercent =
    studyQueue.length > 0
      ? Math.min(100, Math.round((currentIndex / studyQueue.length) * 1000) / 10)
      : 100;

  const cardContainerStyle = ratingConfig
    ? `${ratingConfig.bg} shadow-md`
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  return (
    <div className="h-[100dvh] flex flex-col justify-between bg-slate-50 select-none overflow-hidden relative">
      {/* ドロップダウン展開時の背面タップ検知オーバーレイ */}
      {isModeMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={closeMenu}
        />
      )}

      {/* 上部ミニマルバー */}
      <div className="px-4 pt-3 pb-1 max-w-2xl mx-auto w-full flex-shrink-0 z-40">
        <div className="flex items-center justify-between gap-2 relative">
          {/* 左側：語源マップ特訓中は「マップへ戻る」、通常時は「サイドバー＋モード切替」 */}
          {customSession ? (
            <div className="flex items-center space-x-2 min-w-0">
              {onExitCustomSession && (
                <button
                  type="button"
                  onClick={onExitCustomSession}
                  className="flex items-center space-x-1 px-2.5 py-1.5 -ml-2 rounded-xl text-xs font-bold text-blue-600 hover:bg-blue-50 transition active:scale-95 flex-shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>マップ</span>
                </button>
              )}
              <span className="text-sm font-extrabold text-slate-800 truncate max-w-[150px] sm:max-w-[240px]">
                {customSession.title}
              </span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md flex-shrink-0 bg-blue-50 text-blue-700 border border-blue-200/70">
                特訓 · 第{roundNumber}周
              </span>
            </div>
          ) : (
            <div className="flex items-center space-x-1 min-w-0">
              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  onOpenSidebar();
                }}
                className="md:hidden p-2.5 -ml-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition active:scale-95 flex-shrink-0"
                aria-label="サイドバーを開く"
              >
                <Menu className="w-5 h-5" />
              </button>

              {/* トリガーボタン */}
              <button
                type="button"
                onClick={() => {
                  if (isModeMenuOpen) {
                    closeMenu();
                  } else {
                    setIsModeMenuOpen(true);
                  }
                }}
                className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-sm font-extrabold transition-all active:scale-[0.98] min-w-0 ${
                  isModeMenuOpen
                    ? 'bg-slate-200/80 text-slate-900'
                    : 'hover:bg-slate-200/60 text-slate-800'
                }`}
              >
                <span className="truncate max-w-[130px] sm:max-w-[220px]">
                  {deck ? deck.name : 'すべての単語帳'}
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md flex-shrink-0 bg-slate-200/80 text-slate-700">
                  {studyMode === 'fsrs' ? 'FSRS' : `周回 · 第${roundNumber}周`}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                    isModeMenuOpen ? 'rotate-180 text-slate-700' : ''
                  }`}
                />
              </button>
            </div>
          )}

          {/* 右側：2段階トグル式シャッフルボタン（ON時は上に黒い点） */}
          <div className="flex items-center space-x-2 flex-shrink-0">
            {!isCompleted && !isRoundSummary && studyQueue.length > 1 && (
              <button
                type="button"
                onClick={handleToggleShuffle}
                aria-pressed={isShuffleEnabled}
                title={
                  isShuffleEnabled
                    ? 'シャッフルON（タップで追加順に戻す）'
                    : '追加順（タップでシャッフル）'
                }
                aria-label={isShuffleEnabled ? 'シャッフルON' : 'シャッフルOFF'}
                className={`relative p-2 -mr-1.5 rounded-xl transition active:scale-90 ${
                  isShuffleEnabled
                    ? 'text-slate-900 bg-slate-200/70'
                    : 'text-slate-400 hover:text-slate-800 hover:bg-slate-200/60'
                }`}
              >
                {isShuffleEnabled && (
                  <span className="absolute top-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-slate-900" />
                )}
                <Shuffle className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* 中央配置の大きめフローティングパネル（通常モード時のみ） */}
          {!customSession && isModeMenuOpen && (
            <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 w-[290px] bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
              {/* 1. モード選択 */}
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => onSelectTarget('fsrs', selectedDeckId)}
                  className="w-full flex items-start space-x-3 px-3.5 py-3 rounded-2xl text-left hover:bg-slate-100/70 active:bg-slate-100 transition"
                >
                  <span className="w-5 flex items-center justify-center pt-0.5 flex-shrink-0">
                    {studyMode === 'fsrs' && (
                      <Check className="w-4 h-4 text-slate-900 stroke-[2.5]" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold text-slate-900 leading-snug">
                      FSRSモード
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 leading-tight whitespace-nowrap">
                      忘却曲線に合わせて復習期日の単語を出題
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectTarget('loop', selectedDeckId)}
                  className="w-full flex items-start space-x-3 px-3.5 py-3 rounded-2xl text-left hover:bg-slate-100/70 active:bg-slate-100 transition"
                >
                  <span className="w-5 flex items-center justify-center pt-0.5 flex-shrink-0">
                    {studyMode === 'loop' && (
                      <Check className="w-4 h-4 text-slate-900 stroke-[2.5]" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold text-slate-900 leading-snug">
                      周回モード
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">
                      全問正解になるまで周回
                    </div>
                  </div>
                </button>
              </div>

              {/* 区切り線 */}
              <div className="my-2 border-t border-slate-100" />

              {/* 2. 対象フォルダ */}
              <button
                type="button"
                onClick={() => setIsFolderListOpen((prev) => !prev)}
                className="w-full flex items-center justify-between px-4 py-3 rounded-2xl text-sm font-bold text-slate-800 hover:bg-slate-100/70 active:bg-slate-100 transition"
              >
                <div className="flex items-center space-x-2 min-w-0 pr-2">
                  <span className="flex-shrink-0">対象フォルダ</span>
                  <span className="text-xs font-normal text-slate-400 truncate">
                    ({deck ? deck.name : 'すべて'})
                  </span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-500 flex-shrink-0 transition-transform duration-200 ${
                    isFolderListOpen ? 'rotate-180 text-slate-800' : ''
                  }`}
                />
              </button>

              {/* 展開されるフォルダ一覧 */}
              {isFolderListOpen && (
                <div className="mt-1 pt-1.5 border-t border-slate-100 max-h-56 overflow-y-auto space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTarget(studyMode, null);
                      closeMenu();
                    }}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left hover:bg-slate-100/70 active:bg-slate-100 transition"
                  >
                    <div className="flex items-center space-x-3 min-w-0 pr-2">
                      <span className="w-5 flex items-center justify-center flex-shrink-0">
                        {selectedDeckId === null && (
                          <Check className="w-4 h-4 text-slate-900 stroke-[2.5]" />
                        )}
                      </span>
                      <Layers className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      <span className="text-[13px] font-medium text-slate-800 truncate">
                        すべての単語帳
                      </span>
                    </div>

                    <span className="text-xs font-mono text-slate-400 flex-shrink-0">
                      {studyMode === 'fsrs'
                        ? `${allFsrsDueCount}語`
                        : `${allCards.length}枚`}
                    </span>
                  </button>

                  {decks.map((d) => {
                    const counts = deckCountsMap[d.id] || {
                      total: 0,
                      fsrsDue: 0,
                    };
                    const isSelected = selectedDeckId === d.id;
                    const displayCount =
                      studyMode === 'fsrs' ? counts.fsrsDue : counts.total;

                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          onSelectTarget(studyMode, d.id);
                          closeMenu();
                        }}
                        className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-left hover:bg-slate-100/70 active:bg-slate-100 transition"
                      >
                        <div className="flex items-center space-x-3 min-w-0 pr-2">
                          <span className="w-5 flex items-center justify-center flex-shrink-0">
                            {isSelected && (
                              <Check className="w-4 h-4 text-slate-900 stroke-[2.5]" />
                            )}
                          </span>
                          <BookOpen className="w-4 h-4 text-slate-400 flex-shrink-0" />
                          <span className="text-[13px] font-medium text-slate-800 truncate">
                            {d.name}
                          </span>
                        </div>

                        <span className="text-xs font-mono text-slate-400 flex-shrink-0">
                          {studyMode === 'fsrs'
                            ? `${displayCount}語`
                            : `${displayCount}枚`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 進捗率（％） ＋ 太めプログレスバー */}
        {studyQueue.length > 0 && (
          <div className="mt-8 max-w-xl mx-auto w-full">
            <div className="flex justify-between items-center mb-1.5 px-0.5">
              <div className="flex items-center space-x-2 text-xs font-bold text-slate-500 font-mono">
                {isLoopMode && (
                  <>
                    <span>
                      {Math.min(currentIndex, studyQueue.length)} /{' '}
                      {studyQueue.length}枚
                    </span>
                    {missedCards.length > 0 && (
                      <span className="text-rose-500 font-sans">
                        (次周持ち越し {missedCards.length}枚)
                      </span>
                    )}
                  </>
                )}
              </div>
              <span className="text-xs font-bold text-slate-500 font-mono">
                {progressPercent.toFixed(1)}%
              </span>
            </div>
            <div className="w-full bg-slate-200/80 h-3.5 sm:h-3 rounded-full overflow-hidden">
              <div
                className="bg-blue-600 h-full rounded-full transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* メインエリア：ラウンド区切り画面 / 完了画面 / カード表示 */}
      <div className="flex-1 flex items-center justify-center px-4 pb-6 pt-2 max-w-xl mx-auto w-full relative touch-none overflow-hidden">
        {isRoundSummary ? (
          <div className="w-full bg-white border border-slate-200/90 rounded-3xl p-8 text-center shadow-sm flex flex-col items-center justify-center animate-fade-in">
            <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center text-amber-600 mb-5">
              <RotateCcw className="w-8 h-8" />
            </div>

            <span className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200/70 px-3 py-0.5 rounded-full mb-2">
              第 {roundNumber} 周 完了
            </span>

            <h2 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">
              あと {missedCards.length} 枚で完璧です！
            </h2>

            <p className="text-slate-500 max-w-xs mb-6 text-xs leading-relaxed">
              第{roundNumber}周で分からなかった単語だけで、第{roundNumber + 1}周を始めます。
            </p>

            {/* ラウンド成績サマリー */}
            <div className="w-full max-w-xs grid grid-cols-2 gap-2.5 mb-7">
              <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-3">
                <div className="text-[11px] font-bold text-blue-600">クリア</div>
                <div className="text-xl font-black text-blue-900 font-mono mt-0.5">
                  {studyQueue.length - missedCards.length}
                  <span className="text-xs font-bold ml-0.5">枚</span>
                </div>
              </div>
              <div className="bg-rose-50/70 border border-rose-100 rounded-2xl p-3">
                <div className="text-[11px] font-bold text-rose-600">
                  次周へ持ち越し
                </div>
                <div className="text-xl font-black text-rose-900 font-mono mt-0.5">
                  {missedCards.length}
                  <span className="text-xs font-bold ml-0.5">枚</span>
                </div>
              </div>
            </div>

            <div className="w-full max-w-xs space-y-2.5">
              <button
                type="button"
                onClick={handleStartNextRound}
                className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-blue-600/20 flex items-center justify-center space-x-2 transition active:scale-95"
              >
                <span>
                  間違えた {missedCards.length} 枚で第{roundNumber + 1}周へ
                </span>
                <ArrowRight className="w-4 h-4 stroke-[2.5]" />
              </button>

              <button
                type="button"
                onClick={handleRestartLoop}
                className="w-full py-3 px-6 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-2xl border border-slate-200 transition active:scale-95"
              >
                第1周（全 {cards.length} 枚）からやり直す
              </button>
            </div>
          </div>
        ) : isCompleted ? (
          <div className="w-full bg-white border border-slate-200/90 rounded-3xl p-8 text-center shadow-sm flex flex-col items-center justify-center animate-fade-in">
            <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 mb-5">
              <Sparkles className="w-8 h-8" />
            </div>

            <h2 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">
              {allCards.length === 0
                ? 'まずは単語を追加しましょう'
                : customSession
                ? `「${customSession.title}」を制覇しました！`
                : isLoopMode
                ? `全 ${cards.length} 枚を完璧にしました！`
                : 'FSRS復習はすべて完了！'}
            </h2>

            <p className="text-slate-500 max-w-xs mb-8 text-xs leading-relaxed">
              {allCards.length === 0
                ? '新しい学習セットを作成すると、ここに単語カードが表示されます。'
                : customSession
                ? `全 ${cards.length} 語の逆引き特訓を ${roundNumber} 周で完了しました。`
                : isLoopMode
                ? `${
                    deck ? `「${deck.name}」の` : ''
                  }周回モードを ${roundNumber} 周で制覇しました。`
                : deck
                ? `「${deck.name}」の今日のFSRS復習が終わりました。`
                : '上部のメニューからモードや対象フォルダを切り替えて学習を続けることもできます。'}
            </p>

            <div className="w-full max-w-xs space-y-2.5">
              {allCards.length === 0 ? (
                <button
                  type="button"
                  onClick={onNavigateToAdd}
                  className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-blue-600/20 flex items-center justify-center space-x-2 transition active:scale-95"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>単語セットを作成する</span>
                </button>
              ) : customSession ? (
                <>
                  <button
                    type="button"
                    onClick={handleRestartLoop}
                    className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-blue-600/20 flex items-center justify-center space-x-2 transition active:scale-95"
                  >
                    <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                    <span>もう一度最初から特訓する</span>
                  </button>
                  {onExitCustomSession && (
                    <button
                      type="button"
                      onClick={onExitCustomSession}
                      className="w-full py-3 px-6 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-2xl border border-slate-200 transition active:scale-95"
                    >
                      語源マップに戻る
                    </button>
                  )}
                </>
              ) : isLoopMode ? (
                <>
                  <button
                    type="button"
                    onClick={handleRestartLoop}
                    className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-blue-600/20 flex items-center justify-center space-x-2 transition active:scale-95"
                  >
                    <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                    <span>もう一度最初から周回する</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTarget('fsrs', selectedDeckId)}
                    className="w-full py-3 px-6 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-2xl border border-slate-200 transition active:scale-95"
                  >
                    FSRSモードに戻る
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onSelectTarget('loop', selectedDeckId)}
                  className="w-full py-3.5 px-6 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-2xl border border-slate-200 flex items-center justify-center space-x-2 transition active:scale-95"
                >
                  <Layers className="w-4 h-4 text-slate-500" />
                  <span>
                    {deck ? `「${deck.name}」を` : '全カードを'}
                    周回モードで特訓する
                  </span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full h-full max-h-[640px] relative">
            <div
              key={`${currentCard.id}-${roundNumber}-${currentIndex}`}
              className="w-full h-full perspective-1000 cursor-pointer relative z-10"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              style={{
                transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${
                  dragOffset.x * 0.07
                }deg)`,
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
                      <div
                        className={`text-3xl sm:text-5xl font-black tracking-tight mb-1 ${ratingConfig.text}`}
                      >
                        {ratingConfig.label}
                      </div>
                      <div
                        className={`text-sm font-semibold tracking-widest uppercase mb-4 font-mono ${ratingConfig.subText}`}
                      >
                        {ratingConfig.subLabel}
                      </div>
                      {!isLoopMode && (
                        <div
                          className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}
                        >
                          次回: {ratingConfig.interval}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                      {isReverse && customSession?.hintBadge && (
                        <span className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200/80 px-3 py-1 rounded-full mb-4">
                          {customSession.hintBadge}
                        </span>
                      )}
                      <h3
                        className={`text-3xl sm:text-5xl font-extrabold tracking-tight break-words text-slate-900 ${
                          !isReverse && settings.enableFrontTTS ? 'mb-8' : ''
                        }`}
                      >
                        {isReverse ? currentCard.definition : currentCard.term}
                      </h3>
                      {!isReverse && settings.enableFrontTTS && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayAudio(currentCard.term);
                          }}
                          aria-label="表面の発音を再生"
                          className={`p-3.5 rounded-full border border-slate-200 text-slate-700 transition-colors duration-150 ${
                            isPlayingAudio
                              ? 'bg-slate-200'
                              : 'bg-slate-100 hover:bg-slate-200/70 active:bg-slate-200'
                          }`}
                        >
                          <Volume2 className="w-5 h-5" />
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
                      <div
                        className={`text-3xl sm:text-5xl font-black tracking-tight mb-1 ${ratingConfig.text}`}
                      >
                        {ratingConfig.label}
                      </div>
                      <div
                        className={`text-sm font-semibold tracking-widest uppercase mb-4 font-mono ${ratingConfig.subText}`}
                      >
                        {ratingConfig.subLabel}
                      </div>
                      {!isLoopMode && (
                        <div
                          className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}
                        >
                          次回: {ratingConfig.interval}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                      <h4
                        className={`text-2xl sm:text-4xl font-bold tracking-tight leading-snug break-words text-slate-900 ${
                          isReverse || settings.enableBackTTS ? 'mb-6' : ''
                        }`}
                      >
                        {isReverse ? currentCard.term : currentCard.definition}
                      </h4>
                      {isReverse && currentCard.etymology?.nuanceNote && (
                        <p className="text-xs text-slate-500 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2 mb-6 max-w-sm">
                          {currentCard.etymology.nuanceNote}
                        </p>
                      )}
                      {(isReverse || settings.enableBackTTS) && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayAudio(
                              isReverse
                                ? currentCard.term
                                : currentCard.definition
                            );
                          }}
                          aria-label="裏面の発音を再生"
                          className={`p-3.5 rounded-full border border-slate-200 text-slate-700 transition-colors duration-150 ${
                            isPlayingAudio
                              ? 'bg-slate-200'
                              : 'bg-slate-100 hover:bg-slate-200/70 active:bg-slate-200'
                          }`}
                        >
                          <Volume2 className="w-5 h-5" />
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