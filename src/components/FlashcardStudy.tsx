import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { Rating } from 'ts-fsrs';
import {
  Volume2,
  Shuffle,
  ArrowLeftRight,
  Layers,
  Plus,
  ChevronDown,
  Check,
  BookOpen,
  RotateCcw,
  Loader2,
} from 'lucide-react';
import type {
  Flashcard,
  AppSettings,
  Deck,
  ReviewRating,
  StudyModeType,
} from '../types';
import {
  reviewCard,
  getNextIntervalPreviews,
  getFSRSDueCards,
} from '../services/fsrsService';
import { getTodayNewCardsCount } from '../services/storageService';
import { playCardAudio } from '../services/ttsService';
import {
  generateClozeCard,
  type ClozeCardData,
} from '../services/clozeService';

export type { StudyModeType };
export type StudyDirectionType = 'en-to-ja' | 'ja-to-en';

interface FlashcardStudyProps {
  cards: Flashcard[];
  allCards: Flashcard[];
  decks: Deck[];
  deck?: Deck;
  studyMode: StudyModeType;
  selectedDeckId: string | null;
  settings: AppSettings;
  onCardReviewed: (card: Flashcard, rating: ReviewRating) => void;
  onCardUpdated: (card: Flashcard) => void;
  onOpenSidebar: () => void;
  onSelectTarget: (mode: StudyModeType, deckId: string | null) => void;
  onNavigateToAdd: () => void;
}

const SHUFFLE_PREF_KEY = 'tangoist_shuffle_enabled';
const DIRECTION_PREF_KEY = 'tangoist_study_direction';

function triggerHaptic(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // 非対応ブラウザやサイレントエラーを無視
    }
  }
}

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
  settings,
  onCardReviewed,
  onCardUpdated,
  onOpenSidebar,
  onSelectTarget,
  onNavigateToAdd,
}) => {
  const isNormalMode = studyMode === 'normal';

  const [isShuffleEnabled, setIsShuffleEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return localStorage.getItem(SHUFFLE_PREF_KEY) === 'true';
  });

  const [studyDirection, setStudyDirection] = useState<StudyDirectionType>(() => {
    if (typeof window === 'undefined') return 'en-to-ja';
    return localStorage.getItem(DIRECTION_PREF_KEY) === 'ja-to-en'
      ? 'ja-to-en'
      : 'en-to-ja';
  });

  // 通常モードのときだけシャッフル・逆順（穴埋め＋英語言い換え）を有効化
  const effectiveShuffle = isNormalMode && isShuffleEnabled;
  const isReverseDirection = isNormalMode && studyDirection === 'ja-to-en';

  const [studyQueue, setStudyQueue] = useState<Flashcard[]>(() =>
    effectiveShuffle ? shuffleCards(cards) : sortByAddedOrder(cards)
  );
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [restartKey, setRestartKey] = useState(0);

  const [isModeMenuOpen, setIsModeMenuOpen] = useState(false);
  const [isFolderListOpen, setIsFolderListOpen] = useState(false);

  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const lastHapticRatingRef = useRef<ReviewRating | null>(null);
  const lastCompleteHapticReadyRef = useRef(false);

  const [isExiting, setIsExiting] = useState(false);
  const [exitRating, setExitRating] = useState<ReviewRating | null>(null);

  const lastAutoPlayedKeyRef = useRef<string | null>(null);

  // 穴埋め例文プリフェッチ用ステート・Ref
  const [clozeCache, setClozeCache] = useState<Record<string, ClozeCardData>>({});
  const [clozeError, setClozeError] = useState<string | null>(null);
  const inFlightClozeIdsRef = useRef<Set<string>>(new Set());

  const closeMenu = useCallback(() => {
    setIsModeMenuOpen(false);
    setIsFolderListOpen(false);
  }, []);

  const sessionSignature = `${studyMode}-${selectedDeckId || 'all'}-${
    cards.length === 0 ? 'empty' : 'active'
  }-${restartKey}`;
  const prevSignatureRef = useRef(sessionSignature);

  useEffect(() => {
    if (prevSignatureRef.current !== sessionSignature) {
      prevSignatureRef.current = sessionSignature;
      const nextQueue = effectiveShuffle
        ? shuffleCards(cards)
        : sortByAddedOrder(cards);
      setStudyQueue(nextQueue);
      setCurrentIndex(0);
      setIsFlipped(false);
      setDragOffset({ x: 0, y: 0 });
      setClozeCache({});
      inFlightClozeIdsRef.current.clear();
      lastAutoPlayedKeyRef.current = null;
    }
  }, [sessionSignature, cards, effectiveShuffle]);

  const handleRestart = useCallback(() => {
    setClozeCache({});
    inFlightClozeIdsRef.current.clear();
    setRestartKey((prev) => prev + 1);
  }, []);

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
  const isCompleted = currentIndex >= studyQueue.length || !currentCard;
  const isFsrsCompletedCard =
    isCompleted && !isNormalMode && allCards.length > 0;

  const currentCloze = currentCard ? clozeCache[currentCard.id] : undefined;

  // 通常モードの日→英：現在のカード＋3枚先までをバックグラウンドでプリフェッチ
  useEffect(() => {
    if (!isReverseDirection || studyQueue.length === 0 || isCompleted) return;
    if (!settings.geminiApiKey?.trim()) {
      setClozeError(
        '設定画面で Gemini APIキーを登録すると穴埋め例文が表示されます'
      );
      return;
    }
    setClozeError(null);

    const PREFETCH_AHEAD = 3;
    const targets = studyQueue.slice(
      currentIndex,
      currentIndex + 1 + PREFETCH_AHEAD
    );

    targets.forEach((card) => {
      if (clozeCache[card.id] || inFlightClozeIdsRef.current.has(card.id)) {
        return;
      }

      inFlightClozeIdsRef.current.add(card.id);
      generateClozeCard(card, settings)
        .then((result) => {
          setClozeCache((prev) => ({
            ...prev,
            [card.id]: result,
          }));
        })
        .catch((err) => {
          console.warn('Cloze prefetch failed:', err);
          if (card.id === currentCard?.id) {
            setClozeError('例文の生成に失敗しました');
          }
        })
        .finally(() => {
          inFlightClozeIdsRef.current.delete(card.id);
        });
    });
  }, [
    isReverseDirection,
    studyQueue,
    currentIndex,
    isCompleted,
    currentCard?.id,
    clozeCache,
    settings,
  ]);

  // 通常モード限定：シャッフル切り替え
  const handleToggleShuffle = useCallback(() => {
    if (!isNormalMode) return;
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
      lastAutoPlayedKeyRef.current = null;
    }
  }, [isNormalMode, isShuffleEnabled, studyQueue, currentIndex]);

  // 通常モード限定：英→日 / 日→英 トグル切り替え（切り替え時にキャッシュをクリアして毎回新規例文を生成）
  const handleToggleDirection = useCallback(() => {
    if (!isNormalMode) return;
    const nextDirection: StudyDirectionType =
      studyDirection === 'en-to-ja' ? 'ja-to-en' : 'en-to-ja';
    setStudyDirection(nextDirection);
    localStorage.setItem(DIRECTION_PREF_KEY, nextDirection);
    setClozeCache({});
    inFlightClozeIdsRef.current.clear();
    setIsFlipped(false);
    setDragOffset({ x: 0, y: 0 });
    lastAutoPlayedKeyRef.current = null;
  }, [isNormalMode, studyDirection]);

  // 音声再生（visualSide: 画面上の表面/裏面。日→英モード時は元のデータ側を反転して渡す）
  const handlePlayAudio = useCallback(
    async (cardToPlay: Flashcard, visualSide: 'front' | 'back') => {
      const actualDataSide: 'front' | 'back' = isReverseDirection
        ? visualSide === 'front'
          ? 'back'
          : 'front'
        : visualSide;

      setIsPlayingAudio(true);
      try {
        await playCardAudio(cardToPlay, actualDataSide, settings);
      } catch (err) {
        console.error(err);
      } finally {
        setIsPlayingAudio(false);
      }
    },
    [settings, isReverseDirection]
  );

  // カードが切り替わったら再生済み記録をリセット
  useEffect(() => {
    lastAutoPlayedKeyRef.current = null;
  }, [currentCard?.id, currentIndex, isReverseDirection]);

  // 各画面面でのTTS有効判定（日→英穴埋めモードの表面では日本語定義の誤読上げを防ぐため無効化）
  const canPlayVisualFront = isReverseDirection
    ? false
    : settings.enableFrontTTS;
  const canPlayVisualBack = isReverseDirection
    ? settings.enableFrontTTS
    : settings.enableBackTTS;

  // 表面表示時の自動再生（同一カード・同一面につき1回のみ）
  useEffect(() => {
    if (!currentCard || !settings.autoPlayTTS || !canPlayVisualFront) return;
    const playKey = `${currentCard.id}-${currentIndex}-${studyDirection}-front`;
    if (lastAutoPlayedKeyRef.current === playKey) return;

    lastAutoPlayedKeyRef.current = playKey;
    handlePlayAudio(currentCard, 'front');
  }, [
    currentCard,
    currentIndex,
    studyDirection,
    settings.autoPlayTTS,
    canPlayVisualFront,
    handlePlayAudio,
  ]);

  // 裏面反転時の自動再生（同一カード・同一面につき1回のみ）
  useEffect(() => {
    if (
      !isFlipped ||
      !currentCard ||
      !settings.autoPlayTTS ||
      !canPlayVisualBack
    ) {
      return;
    }
    const playKey = `${currentCard.id}-${currentIndex}-${studyDirection}-back`;
    if (lastAutoPlayedKeyRef.current === playKey) return;

    lastAutoPlayedKeyRef.current = playKey;
    handlePlayAudio(currentCard, 'back');
  }, [
    isFlipped,
    currentCard,
    currentIndex,
    studyDirection,
    settings.autoPlayTTS,
    canPlayVisualBack,
    handlePlayAudio,
  ]);

  const handleRate = useCallback(
    (rating: ReviewRating) => {
      if (!currentCard) return;

      if (isNormalMode) {
        setIsFlipped(false);
        setDragOffset({ x: 0, y: 0 });
        setCurrentIndex(currentIndex + 1);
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

      setCurrentIndex(currentIndex + 1);
    },
    [
      currentCard,
      currentIndex,
      onCardReviewed,
      settings.requestRetention,
      isNormalMode,
    ]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isExiting || isModeMenuOpen) return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;

      if (!currentCard) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((prev) => !prev);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        if (isReverseDirection) {
          if (isFlipped) {
            handlePlayAudio(currentCard, 'back');
          }
        } else {
          handlePlayAudio(currentCard, isFlipped ? 'back' : 'front');
        }
      } else if (e.key === '1') {
        handleRate(Rating.Again);
      } else if (e.key === '2' && !isNormalMode) {
        handleRate(Rating.Hard);
      } else if (e.key === '3') {
        handleRate(Rating.Good);
      } else if (e.key === '4' && !isNormalMode) {
        handleRate(Rating.Easy);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    currentCard,
    isExiting,
    isModeMenuOpen,
    isFlipped,
    isNormalMode,
    isReverseDirection,
    handlePlayAudio,
    handleRate,
  ]);

  const getSwipeRating = (dx: number): ReviewRating | null => {
    if (isNormalMode) {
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

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isExiting || isModeMenuOpen) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    lastHapticRatingRef.current = null;
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current || isExiting) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setDragOffset({ x: dx, y: dy * 0.35 });

    // しきい値をまたいだ瞬間だけ軽く振動
    const currentRating = getSwipeRating(dx);
    if (currentRating !== lastHapticRatingRef.current) {
      lastHapticRatingRef.current = currentRating;
      if (currentRating !== null) {
        triggerHaptic(10);
      }
    }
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

    lastHapticRatingRef.current = null;
    dragStartRef.current = null;
  };

  const handleCompletePointerDown = (e: React.PointerEvent) => {
    if (isExiting || isModeMenuOpen) return;
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    lastCompleteHapticReadyRef.current = false;
    setIsDragging(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handleCompletePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current || isExiting) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setDragOffset({ x: dx, y: dy });

    const isReady = Math.hypot(dx, dy) >= 80;
    if (isReady !== lastCompleteHapticReadyRef.current) {
      lastCompleteHapticReadyRef.current = isReady;
      if (isReady) {
        triggerHaptic(10);
      }
    }
  };

  const handleCompletePointerUp = () => {
    if (!isDragging || isExiting) return;
    setIsDragging(false);

    const dx = dragOffset.x;
    const dy = dragOffset.y;
    const distance = Math.hypot(dx, dy);

    if (distance >= 80) {
      setIsExiting(true);
      const exitDistance =
        typeof window !== 'undefined'
          ? Math.max(window.innerWidth, window.innerHeight) * 1.1
          : 700;
      const ratio = exitDistance / distance;
      setDragOffset({ x: dx * ratio, y: dy * ratio });

      setTimeout(() => {
        setIsExiting(false);
        setDragOffset({ x: 0, y: 0 });
        onSelectTarget('normal', selectedDeckId);
      }, 220);
    } else {
      setDragOffset({ x: 0, y: 0 });
    }

    lastCompleteHapticReadyRef.current = false;
    dragStartRef.current = null;
  };

  const isCompleteSwipeReady =
    isFsrsCompletedCard &&
    (isExiting || Math.hypot(dragOffset.x, dragOffset.y) >= 80);

  const intervals = currentCard
    ? getNextIntervalPreviews(
        currentCard.fsrs,
        new Date(),
        settings.requestRetention
      )
    : null;

  const getRatingCardConfig = (rating: ReviewRating | null) => {
    if (isNormalMode) {
      switch (rating) {
        case Rating.Again:
          return {
            bg: 'bg-rose-50 border-rose-400',
            text: 'text-rose-600',
            subText: 'text-rose-400',
            badge: 'bg-white text-rose-700 border-rose-300',
            label: 'No',
            subLabel: '',
            interval: '',
          };
        case Rating.Good:
          return {
            bg: 'bg-blue-50 border-blue-400',
            text: 'text-blue-700',
            subText: 'text-blue-500',
            badge: 'bg-white text-blue-800 border-blue-300',
            label: 'Ok',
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
          bg: 'bg-rose-50 border-rose-400',
          text: 'text-rose-600',
          subText: 'text-rose-400',
          badge: 'bg-white text-rose-700 border-rose-300',
          label: 'Again',
          subLabel: '',
          interval: intervals ? intervals[Rating.Again].intervalStr : '1分',
        };
      case Rating.Hard:
        return {
          bg: 'bg-amber-50 border-amber-400',
          text: 'text-amber-700',
          subText: 'text-amber-500',
          badge: 'bg-white text-amber-800 border-amber-300',
          label: 'Hard',
          subLabel: '',
          interval: intervals ? intervals[Rating.Hard].intervalStr : '10分',
        };
      case Rating.Good:
        return {
          bg: 'bg-blue-50 border-blue-400',
          text: 'text-blue-700',
          subText: 'text-blue-500',
          badge: 'bg-white text-blue-800 border-blue-300',
          label: 'Good',
          subLabel: '',
          interval: intervals ? intervals[Rating.Good].intervalStr : '1日',
        };
      case Rating.Easy:
        return {
          bg: 'bg-emerald-50 border-emerald-400',
          text: 'text-emerald-700',
          subText: 'text-emerald-500',
          badge: 'bg-white text-emerald-800 border-emerald-300',
          label: 'Easy',
          subLabel: '',
          interval: intervals ? intervals[Rating.Easy].intervalStr : '4日',
        };
      default:
        return null;
    }
  };

  const ratingConfig = getRatingCardConfig(activeSwipeRating);
  const progressPercent =
    studyQueue.length > 0
      ? Math.min(100, (currentIndex / studyQueue.length) * 100)
      : 100;

  const cardContainerStyle = ratingConfig
    ? `${ratingConfig.bg} shadow-md`
    : 'bg-white border-slate-200 text-slate-900 shadow-sm';

  // 表裏それぞれの表示テキスト
  const visualFrontText = currentCard
    ? isReverseDirection
      ? currentCard.definition
      : currentCard.term
    : '';
  const visualBackText = currentCard
    ? isReverseDirection
      ? currentCard.term
      : currentCard.definition
    : '';

  return (
    <div className="h-[100dvh] flex flex-col justify-between bg-slate-50 select-none overflow-hidden relative">
      {isModeMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={closeMenu}
        />
      )}

      <div className="px-4 pt-3 pb-1 max-w-2xl mx-auto w-full flex-shrink-0 z-40">
        <div className="flex items-center justify-between gap-2 relative">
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
              <span className="flex flex-col space-y-1.5 w-4">
                <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
                <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
              </span>
            </button>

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
                {studyMode === 'fsrs' ? 'FSRS' : '通常'}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                  isModeMenuOpen ? 'rotate-180 text-slate-700' : ''
                }`}
              />
            </button>
          </div>

          {/* 右側ツールアイコン：通常モード時のみ「シャッフル」と「英→日 / 日→英（穴埋め）」を表示 */}
          {isNormalMode && !isCompleted && studyQueue.length > 0 && (
            <div className="flex items-center space-x-1 flex-shrink-0 -mr-1.5">
              {studyQueue.length > 1 && (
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
                  className={`relative p-2 rounded-xl transition active:scale-90 ${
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

              <button
                type="button"
                onClick={handleToggleDirection}
                aria-pressed={isReverseDirection}
                title={
                  isReverseDirection
                    ? '現在: 穴埋め → 英単語（タップで 英 → 日 に戻す）'
                    : '現在: 英 → 日（タップで 穴埋め → 英単語 に切り替え）'
                }
                aria-label={
                  isReverseDirection ? '出題方向: 穴埋めから英' : '出題方向: 英から日'
                }
                className={`relative p-2 rounded-xl transition active:scale-90 ${
                  isReverseDirection
                    ? 'text-slate-900 bg-slate-200/70'
                    : 'text-slate-400 hover:text-slate-800 hover:bg-slate-200/60'
                }`}
              >
                {isReverseDirection && (
                  <span className="absolute top-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-slate-900" />
                )}
                <ArrowLeftRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {isModeMenuOpen && (
            <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 w-[290px] bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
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
                  onClick={() => onSelectTarget('normal', selectedDeckId)}
                  className="w-full flex items-start space-x-3 px-3.5 py-3 rounded-2xl text-left hover:bg-slate-100/70 active:bg-slate-100 transition"
                >
                  <span className="w-5 flex items-center justify-center pt-0.5 flex-shrink-0">
                    {studyMode === 'normal' && (
                      <Check className="w-4 h-4 text-slate-900 stroke-[2.5]" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-bold text-slate-900 leading-snug">
                      通常モード
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 leading-tight">
                      FSRSに反映せず自由に学習
                    </div>
                  </div>
                </button>
              </div>

              <div className="my-2 border-t border-slate-100" />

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

        {/* カウンター表示（通常モード時は進捗バーなし・数字中央配置 / FSRS時は進捗バーのみ） */}
        {studyQueue.length > 0 && (
          <div className="mt-4 max-w-xl mx-auto w-full">
            {isNormalMode ? (
              <div className="flex justify-center items-center">
                <span className="text-xs font-bold text-slate-500 font-mono">
                  {Math.min(currentIndex + 1, studyQueue.length)} / {studyQueue.length}
                </span>
              </div>
            ) : (
              <div className="w-full bg-slate-200/80 h-3.5 sm:h-3 rounded-full overflow-hidden">
                <div
                  className="bg-blue-600 h-full rounded-full transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 flex items-center justify-center px-4 pb-4 pt-2 max-w-xl mx-auto w-full relative touch-none overflow-hidden">
        {isFsrsCompletedCard ? (
          <div className="w-full h-full max-h-[720px] relative">
            <div
              className="w-full h-full cursor-grab active:cursor-grabbing relative z-10"
              onPointerDown={handleCompletePointerDown}
              onPointerMove={handleCompletePointerMove}
              onPointerUp={handleCompletePointerUp}
              onPointerCancel={handleCompletePointerUp}
              style={{
                transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0) rotate(${
                  dragOffset.x * 0.06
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
                className={`w-full h-full border-2 rounded-3xl p-8 flex flex-col justify-center items-center text-center transition-colors duration-150 ${
                  isCompleteSwipeReady
                    ? 'bg-blue-50 border-blue-400 shadow-md'
                    : 'bg-white border-slate-200 shadow-sm'
                }`}
              >
                {isCompleteSwipeReady ? (
                  <div className="flex flex-col items-center justify-center select-none">
                    <div className="text-3xl sm:text-4xl font-black tracking-tight text-blue-700 mb-2">
                      通常モードへ
                    </div>
                    <div className="text-xs font-bold text-blue-500">
                      離すと切り替わります
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center select-none">
                    <h2 className="text-2xl sm:text-3xl font-black text-slate-900 mb-3 tracking-tight">
                      今日のFSRS復習は完了
                    </h2>
                    <p className="text-xs sm:text-sm text-slate-500 max-w-xs leading-relaxed mb-10">
                      {deck
                        ? `「${deck.name}」の復習期日のカードがすべて終わりました。`
                        : '復習期日のカードがすべて終わりました。'}
                    </p>
                    <div className="inline-flex items-center space-x-2 text-xs font-bold text-slate-400 bg-slate-100/80 px-4 py-2 rounded-full">
                      <span>スワイプして通常モードへ</span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : isCompleted ? (
          <div className="w-full bg-white border border-slate-200/90 rounded-3xl p-8 text-center shadow-sm flex flex-col items-center justify-center animate-fade-in">
            <h2 className="text-2xl font-black text-slate-900 mb-2 tracking-tight">
              {allCards.length === 0
                ? 'まずは単語を追加しましょう'
                : `全 ${cards.length} 枚の学習が完了しました！`}
            </h2>

            <p className="text-slate-500 max-w-xs mb-8 text-xs leading-relaxed">
              {allCards.length === 0
                ? '「新規作成」タブから単語を作成すると、ここにフラッシュカードが表示されます。'
                : `${
                    deck ? `「${deck.name}」の` : ''
                  }通常モードでの学習が完了しました。`}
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
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleRestart}
                    className="w-full py-3.5 px-6 bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm rounded-2xl shadow-md shadow-blue-600/20 flex items-center justify-center space-x-2 transition active:scale-95"
                  >
                    <RotateCcw className="w-4 h-4 stroke-[2.5]" />
                    <span>もう一度最初から学習する</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectTarget('fsrs', selectedDeckId)}
                    className="w-full py-3 px-6 bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs rounded-2xl border border-slate-200 transition active:scale-95"
                  >
                    FSRSモードに戻る
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full h-full max-h-[720px] relative">
            <div
              key={`${currentCard.id}-${currentIndex}`}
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
                  className={`absolute inset-0 backface-hidden border-2 rounded-3xl p-6 sm:p-8 flex flex-col justify-center items-center transition-colors duration-150 ${cardContainerStyle}`}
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
                      {!isNormalMode && (
                        <div
                          className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}
                        >
                          Next: {ratingConfig.interval}
                        </div>
                      )}
                    </div>
                  ) : isReverseDirection ? (
                    <div className="flex flex-col items-center justify-center text-center my-auto w-full px-2 space-y-5">
                      {currentCloze ? (
                        <>
                          {/* 穴埋め例文 */}
                          <p className="text-xl sm:text-3xl font-bold leading-snug text-slate-900 tracking-tight break-words">
                            {currentCloze.clozeSentence}
                          </p>
                          {/* 簡単な英語での言い換え */}
                          <p className="text-xs sm:text-sm font-medium text-slate-500 leading-relaxed max-w-md border-t border-slate-100 pt-4">
                            {currentCloze.paraphraseEn}
                          </p>
                        </>
                      ) : clozeError ? (
                        <>
                          {/* APIキー未設定やエラー時は既存の日本語定義にフォールバック */}
                          <h3 className="text-2xl sm:text-4xl font-bold leading-snug tracking-tight break-words text-slate-900">
                            {visualFrontText}
                          </h3>
                          <p className="text-[11px] text-amber-600">{clozeError}</p>
                        </>
                      ) : (
                        <div className="flex flex-col items-center space-y-2.5 text-slate-400">
                          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                          <span className="text-xs font-bold">例文を生成中...</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                      <h3
                        className={`text-3xl sm:text-5xl font-extrabold tracking-tight break-words text-slate-900 ${
                          canPlayVisualFront ? 'mb-8' : ''
                        }`}
                      >
                        {visualFrontText}
                      </h3>
                      {canPlayVisualFront && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayAudio(currentCard, 'front');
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
                  className={`absolute inset-0 backface-hidden rotate-y-180 border-2 rounded-3xl p-6 sm:p-8 flex flex-col justify-center items-center transition-colors duration-150 ${cardContainerStyle}`}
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
                      {!isNormalMode && (
                        <div
                          className={`text-sm sm:text-base font-bold font-mono px-4 py-1.5 rounded-full border shadow-xs ${ratingConfig.badge}`}
                        >
                          Next: {ratingConfig.interval}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center text-center my-auto w-full">
                      <h4
                        className={`${
                          isReverseDirection
                            ? 'text-3xl sm:text-5xl font-extrabold'
                            : 'text-2xl sm:text-4xl font-bold leading-snug'
                        } tracking-tight break-words text-slate-900 ${
                          canPlayVisualBack || (isReverseDirection && currentCloze)
                            ? 'mb-5'
                            : ''
                        }`}
                      >
                        {visualBackText}
                      </h4>

                      {/* 日→英（穴埋め）モード時：完成文と日本語訳を小さく添える */}
                      {isReverseDirection && currentCloze && (
                        <div className="mb-6 space-y-1.5 max-w-md px-2">
                          <p className="text-xs sm:text-sm font-medium text-slate-600 leading-relaxed">
                            {currentCloze.completedSentence}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {currentCard.definition}
                          </p>
                        </div>
                      )}

                      {canPlayVisualBack && (
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onPointerUp={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePlayAudio(currentCard, 'back');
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
