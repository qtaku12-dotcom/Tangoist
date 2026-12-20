import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Repeat,
  Languages,
  Loader2,
  BookOpen,
  ChevronDown,
  Check,
  Plus,
  Wrench,
  CheckCircle2,
  HelpCircle,
  Home,
  Highlighter,
  Sparkles,
  Infinity as InfinityIcon,
  ArrowDown,
  Settings,
  Search,
} from 'lucide-react';
import type {
  AppSettings,
  Deck,
  Flashcard,
  GeneratedStory,
  SyntaxNode,
  SyntaxRole,
  WordTiming,
} from '../types';
import { getOrUploadStoryAudio } from '../services/ttsService';
import {
  analyzeStorySyntax,
  calculateStoryComprehensionRate,
  countTotalWordsInSentences,
  generateStoryComprehensionQuestions,
  generateStoryFromCards,
  loadStoryGenPrefs,
  translateStorySentences,
  type StoryCardStatusFilter,
} from '../services/storyService';
import { normalizeDictionaryWord } from '../services/dictionaryService';
import { DictionarySheet } from './DictionarySheet';
import { WritingSheet } from './WritingSheet';

interface StoryTabProps {
  stories: GeneratedStory[];
  decks: Deck[];
  cards: Flashcard[];
  settings: AppSettings;
  initialStoryId?: string | null;
  isGeneratingTodaysStory?: boolean;
  onGenerateTodaysStory?: () => void;
  onStoryUpdated: (story: GeneratedStory) => void;
  onStoryDeleted: (storyId: string) => void;
  onAddWordToDeck: (term: string, definition: string, deckId?: string) => void;
  onOpenSidebar: () => void;
  onNavigateToCreateStory: () => void;
  onNavigateToSettings: () => void;
}

interface TokenWord {
  globalWordIdx: number;
  sentenceIdx: number;
  wordInSentenceIdx: number;
  text: string;
  charStartInSentence: number;
  charEndInSentence: number;
}

type StoryReadingMode = 'normal' | 'endless';

const STORY_READING_MODE_KEY = 'tangoist_story_reading_mode';
const LONG_PRESS_DELAY_MS = 400;
const PLAYBACK_RATES = [0.75, 1.0, 1.25, 1.5, 2.0] as const;

const OUTER_ROLE_STYLES: Record<SyntaxRole, string> = {
  S: 'bg-blue-100/85 text-blue-950 rounded px-1 py-0.5',
  V: 'bg-rose-100/85 text-rose-950 rounded px-1 py-0.5',
  O: 'bg-emerald-100/85 text-emerald-950 rounded px-1 py-0.5',
  C: 'bg-purple-100/85 text-purple-950 rounded px-1 py-0.5',
  M: '',
};

const NESTED_ROLE_STYLES: Record<SyntaxRole, string> = {
  S: 'border-b-2 border-blue-500 pb-[1px]',
  V: 'border-b-2 border-rose-500 pb-[1px]',
  O: 'border-b-2 border-emerald-500 pb-[1px]',
  C: 'border-b-2 border-purple-500 pb-[1px]',
  M: '',
};

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/**
 * 新規作成タブで保存されたデッキ・ステータス設定に従ってターゲット候補カードを抽出する
 * （該当カードが0枚の場合はデッキ内全カード → 全体全カードへ安全にフォールバック）
 */
function filterCardsByStoryPrefs(
  cards: Flashcard[],
  deckId: string,
  statusFilter: StoryCardStatusFilter
): Flashcard[] {
  if (cards.length === 0) return [];

  const deckFiltered =
    deckId && deckId !== 'all'
      ? cards.filter((c) => c.deckId === deckId)
      : cards;
  const basePool = deckFiltered.length > 0 ? deckFiltered : cards;

  if (!statusFilter || statusFilter === 'all') {
    return basePool;
  }

  const statusFiltered = basePool.filter((c) => {
    const state = Number(c.fsrs?.state ?? 0);
    const reps = Number(c.fsrs?.reps ?? 0);
    if (statusFilter === 'new') return state === 0 || reps === 0;
    if (statusFilter === 'learning') return state === 1 || state === 3;
    if (statusFilter === 'review') return state === 2;
    return true;
  });

  return statusFiltered.length > 0 ? statusFiltered : basePool;
}

export const StoryTab: React.FC<StoryTabProps> = ({
  stories,
  decks,
  cards,
  settings,
  initialStoryId,
  isGeneratingTodaysStory = false,
  onGenerateTodaysStory,
  onStoryUpdated,
  onAddWordToDeck,
  onOpenSidebar,
  onNavigateToCreateStory,
  onNavigateToSettings,
}) => {
  const [readingMode, setReadingMode] = useState<StoryReadingMode>(() => {
    if (initialStoryId) return 'normal';
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(STORY_READING_MODE_KEY);
      if (saved === 'endless' || saved === 'normal') return saved;
    }
    return 'normal';
  });

  const [isStoryMenuOpen, setIsStoryMenuOpen] = useState(false);
  const [isToolMenuOpen, setIsToolMenuOpen] = useState(false);
  const [isRateMenuOpen, setIsRateMenuOpen] = useState(false);
  const [isWritingSheetOpen, setIsWritingSheetOpen] = useState(false);

  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    () => initialStoryId ?? stories[0]?.id ?? null
  );

  const [dictTarget, setDictTarget] = useState<{
    word: string;
    sentence: string;
  } | null>(null);

  // エンドレスモード用：OS標準のテキスト選択ツールチップ
  const [selectionTooltip, setSelectionTooltip] = useState<{
    text: string;
    contextSentence: string;
    top: number;
    left: number;
  } | null>(null);

  // エンドレスモード用のページ配列・事前生成キャッシュ
  const [endlessPages, setEndlessPages] = useState<GeneratedStory[]>([]);
  const [isEndlessInitialLoading, setIsEndlessInitialLoading] = useState(false);
  const [isRevealingNextPage, setIsRevealingNextPage] = useState(false);
  const [endlessError, setEndlessError] = useState<string | null>(null);

  const prefetchedNextPageRef = useRef<GeneratedStory | null>(null);
  const prefetchPromiseRef = useRef<Promise<GeneratedStory> | null>(null);
  const endlessTitlesRef = useRef<string[]>([]);
  const newlyAddedPageRef = useRef<HTMLDivElement | null>(null);

  // 外部（新規作成やライブラリ）から特定のストーリー指定で遷移してきた場合は通常モードで表示
  useEffect(() => {
    if (initialStoryId) {
      setSelectedStoryId(initialStoryId);
      setReadingMode('normal');
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORY_READING_MODE_KEY, 'normal');
      }
    }
  }, [initialStoryId]);

  const story = useMemo(() => {
    if (stories.length === 0) return null;
    return stories.find((s) => s.id === selectedStoryId) || stories[0];
  }, [stories, selectedStoryId]);

  // 通常モードかつWPM測定中かどうか
  const isWpmMeasuring =
    readingMode === 'normal' && Boolean(story?.wpmMode && !story?.measuredWpm);

  // WPMストップウォッチ＆問題モードステート
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isStopwatchPaused, setIsStopwatchPaused] = useState(false);
  const [isWpmQuizMode, setIsWpmQuizMode] = useState(false);
  const [isLoadingQuiz, setIsLoadingQuiz] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [isQuizSubmitted, setIsQuizSubmitted] = useState(false);
  const prefetchedQuizStoryIdRef = useRef<string | null>(null);

  // エンドレスモード：OS標準のテキスト選択を検知してフローティング「AI辞書」ボタンを表示
  useEffect(() => {
    if (readingMode !== 'endless' || dictTarget) {
      setSelectionTooltip(null);
      return;
    }

    const updateSelectionTooltip = () => {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0 || selection.isCollapsed) {
        setSelectionTooltip(null);
        return;
      }

      const selectedText = selection.toString().trim();
      if (!selectedText) {
        setSelectionTooltip(null);
        return;
      }

      const range = selection.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        setSelectionTooltip(null);
        return;
      }

      // 選択した箇所を含む段落テキストを文脈として取得
      const anchorNodeText =
        selection.anchorNode?.textContent?.trim() || selectedText;

      // 画面外にはみ出さないよう上下・左右の位置をクランプ
      const top = rect.top > 72 ? rect.top - 48 : rect.bottom + 12;
      const left = Math.max(
        72,
        Math.min(window.innerWidth - 72, rect.left + rect.width / 2)
      );

      setSelectionTooltip({
        text: selectedText,
        contextSentence: anchorNodeText,
        top,
        left,
      });
    };

    document.addEventListener('selectionchange', updateSelectionTooltip);
    window.addEventListener('scroll', updateSelectionTooltip, true);
    window.addEventListener('resize', updateSelectionTooltip);

    return () => {
      document.removeEventListener('selectionchange', updateSelectionTooltip);
      window.removeEventListener('scroll', updateSelectionTooltip, true);
      window.removeEventListener('resize', updateSelectionTooltip);
    };
  }, [readingMode, dictTarget]);

  const handleOpenDictionaryFromSelection = () => {
    if (!selectionTooltip) return;
    setDictTarget({
      word: selectionTooltip.text,
      sentence: selectionTooltip.contextSentence,
    });
    setSelectionTooltip(null);
    // OS標準の選択ハイライト・ポップアップを閉じて画面をスッキリさせる
    window.getSelection()?.removeAllRanges();
  };

  // 既存ストーリーで総語数・ユニーク数・理解率が未計算の場合、自動で算出して保存（通常モード時）
  useEffect(() => {
    if (readingMode !== 'normal' || !story) return;
    const needsBackfill =
      !story.totalWordCount ||
      story.totalWordCount <= 0 ||
      !story.uniqueWordCount ||
      story.uniqueWordCount <= 0 ||
      typeof story.comprehensionRate !== 'number';

    if (needsBackfill && story.sentences.length > 0) {
      const totalWords = countTotalWordsInSentences(story.sentences);
      const comp = calculateStoryComprehensionRate(story);
      onStoryUpdated({
        ...story,
        totalWordCount: totalWords,
        uniqueWordCount: comp.totalUnique,
        comprehensionRate: comp.rate,
      });
    }
  }, [readingMode, story, onStoryUpdated]);

  // WPM測定対象ストーリーを開いたら、ストップウォッチ初期化＆読んでいる裏側で確認問題を生成
  useEffect(() => {
    if (!story || !isWpmMeasuring) return;

    setElapsedSeconds(0);
    setIsStopwatchPaused(false);
    setIsWpmQuizMode(false);
    setQuizAnswers({});
    setIsQuizSubmitted(false);

    if (
      (!story.comprehensionQuestions ||
        story.comprehensionQuestions.length === 0) &&
      prefetchedQuizStoryIdRef.current !== story.id
    ) {
      prefetchedQuizStoryIdRef.current = story.id;

      generateStoryComprehensionQuestions(
        story.titleEn,
        story.sentences,
        story.model,
        settings
      )
        .then((questions) => {
          if (questions.length > 0) {
            onStoryUpdated({
              ...story,
              comprehensionQuestions: questions,
            });
          }
        })
        .catch((err) => {
          console.warn('確認問題の事前生成をスキップしました:', err);
        });
    }
  }, [story?.id, isWpmMeasuring]);

  // ストップウォッチのカウントアップ（一時停止中・問題モード中・AI辞書表示中は停止）
  useEffect(() => {
    if (
      !isWpmMeasuring ||
      isStopwatchPaused ||
      isWpmQuizMode ||
      Boolean(dictTarget)
    ) {
      return;
    }

    const timerId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setElapsedSeconds((prev) => prev + 1);
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [isWpmMeasuring, isStopwatchPaused, isWpmQuizMode, dictTarget]);

  // 学習ツール表示ステート（通常モード専用）
  const [showTargetWords, setShowTargetWords] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [showSvoc, setShowSvoc] = useState(false);
  const [showAudioPlayer, setShowAudioPlayer] = useState(false);

  // ボトムシートのドラッグ・フェードアウト用ステート
  const [playerDragY, setPlayerDragY] = useState(0);
  const [isPlayerDragging, setIsPlayerDragging] = useState(false);
  const [isPlayerClosing, setIsPlayerClosing] = useState(false);
  const playerDragStartYRef = useRef<number | null>(null);

  // リピート・再生速度ステート
  const [isLoopEnabled, setIsLoopEnabled] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<number>(
    () => settings.speechRate || 1.0
  );

  const [isTranslating, setIsTranslating] = useState(false);
  const [isAnalyzingSvoc, setIsAnalyzingSvoc] = useState(false);
  const [isPreparingAudio, setIsPreparingAudio] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(-1);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedAudioStoryIdRef = useRef<string | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const isLoopRef = useRef<boolean>(isLoopEnabled);
  const playbackRateRef = useRef<number>(playbackRate);
  const webSpeechCancelRef = useRef<boolean>(false);
  const rafIdRef = useRef<number | null>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    isLoopRef.current = isLoopEnabled;
  }, [isLoopEnabled]);

  useEffect(() => {
    playbackRateRef.current = playbackRate;
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const closeAllMenus = useCallback(() => {
    setIsStoryMenuOpen(false);
    setIsToolMenuOpen(false);
    setIsRateMenuOpen(false);
  }, []);

  // エンドレスモード：新規作成で保存された設定を引き継いで1ページ分を生成する関数
  const createSingleEndlessPage = useCallback(async (): Promise<GeneratedStory> => {
    const apiKey = settings.geminiApiKey?.trim();
    if (!apiKey) {
      throw new Error('設定画面で Gemini APIキーを設定してください。');
    }
    if (cards.length === 0) {
      throw new Error('単語が登録されていません。先に単語を追加してください。');
    }

    const prefs = loadStoryGenPrefs();
    const targetPool = filterCardsByStoryPrefs(
      cards,
      prefs.deckId,
      prefs.statusFilter
    );
    const idealWordCount = Math.max(1, Math.round(prefs.length * 0.04));
    const resolvedWordCount = Math.min(targetPool.length, idealWordCount);

    const avoidTitles = [
      ...endlessTitlesRef.current,
      ...stories.map((s) => s.titleEn),
    ];

    const generated = await generateStoryFromCards(
      targetPool,
      prefs.model,
      prefs.length,
      resolvedWordCount,
      'auto' as any,
      prefs.cefrLevel,
      'standard',
      prefs.ttsProvider,
      settings,
      false, // エンドレスモードではWPM測定は常に無効
      avoidTitles,
      stories
    );

    const pageStory: GeneratedStory = {
      ...generated,
      id: `endless-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      wpmMode: false,
    };

    endlessTitlesRef.current = [
      pageStory.titleEn,
      ...endlessTitlesRef.current,
    ].slice(0, 30);

    return pageStory;
  }, [cards, settings, stories]);

  // エンドレスモード：読んでいる裏側で次のページを事前生成してキャッシュする
  const startEndlessPrefetch = useCallback(() => {
    if (
      prefetchedNextPageRef.current ||
      prefetchPromiseRef.current ||
      !settings.geminiApiKey?.trim() ||
      cards.length === 0
    ) {
      return;
    }

    const promise = createSingleEndlessPage()
      .then((nextStory) => {
        prefetchedNextPageRef.current = nextStory;
        prefetchPromiseRef.current = null;
        return nextStory;
      })
      .catch((err) => {
        prefetchPromiseRef.current = null;
        throw err;
      });

    prefetchPromiseRef.current = promise;
    // バックグラウンド処理時の未処理Promise拒否警告を防ぐ
    promise.catch(() => {});
  }, [createSingleEndlessPage, settings.geminiApiKey, cards.length]);

  // エンドレスモード初回入場時：1ページ目を生成し、完了直後に裏で2ページ目の事前生成を開始
  const initializeEndlessFirstPage = useCallback(async () => {
    if (isEndlessInitialLoading) return;
    if (!settings.geminiApiKey?.trim() || cards.length === 0) return;

    setEndlessError(null);
    setIsEndlessInitialLoading(true);
    try {
      let firstPage: GeneratedStory;
      if (prefetchedNextPageRef.current) {
        firstPage = prefetchedNextPageRef.current;
        prefetchedNextPageRef.current = null;
      } else if (prefetchPromiseRef.current) {
        firstPage = await prefetchPromiseRef.current;
        prefetchedNextPageRef.current = null;
      } else {
        firstPage = await createSingleEndlessPage();
      }

      setEndlessPages([firstPage]);
      // 1ページ目が表示された瞬間に2ページ目を裏で生成開始
      startEndlessPrefetch();
    } catch (err: any) {
      setEndlessError(err?.message || '文章の生成に失敗しました。');
    } finally {
      setIsEndlessInitialLoading(false);
    }
  }, [
    isEndlessInitialLoading,
    settings.geminiApiKey,
    cards.length,
    createSingleEndlessPage,
    startEndlessPrefetch,
  ]);

  useEffect(() => {
    if (readingMode !== 'endless') return;

    if (
      endlessPages.length === 0 &&
      !isEndlessInitialLoading &&
      !endlessError &&
      settings.geminiApiKey?.trim() &&
      cards.length > 0
    ) {
      initializeEndlessFirstPage();
    } else if (endlessPages.length > 0) {
      startEndlessPrefetch();
    }
  }, [
    readingMode,
    endlessPages.length,
    isEndlessInitialLoading,
    endlessError,
    settings.geminiApiKey,
    cards.length,
    initializeEndlessFirstPage,
    startEndlessPrefetch,
  ]);

  // エンドレスモード：「次のページを生成」ボタン押下（事前生成済みなら瞬間表示し、裏でさらに次を生成）
  const handleRevealNextEndlessPage = useCallback(async () => {
    if (isRevealingNextPage) return;
    setEndlessError(null);

    // すでに裏で生成が完了している場合は待ち時間ゼロで即追加
    if (prefetchedNextPageRef.current) {
      const readyPage = prefetchedNextPageRef.current;
      prefetchedNextPageRef.current = null;
      setEndlessPages((prev) => [...prev, readyPage]);
      startEndlessPrefetch();

      requestAnimationFrame(() => {
        newlyAddedPageRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
      return;
    }

    // まだ裏で生成中の場合（または未開始の場合）は完了を待ってすぐ表示
    setIsRevealingNextPage(true);
    try {
      const pendingPromise =
        prefetchPromiseRef.current ?? createSingleEndlessPage();
      const nextPage = await pendingPromise;
      prefetchedNextPageRef.current = null;
      prefetchPromiseRef.current = null;

      setEndlessPages((prev) => [...prev, nextPage]);
      startEndlessPrefetch();

      requestAnimationFrame(() => {
        newlyAddedPageRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      });
    } catch (err: any) {
      setEndlessError(err?.message || '次のページの生成に失敗しました。');
    } finally {
      setIsRevealingNextPage(false);
    }
  }, [isRevealingNextPage, createSingleEndlessPage, startEndlessPrefetch]);

  const { tokensBySentence, allTokens } = useMemo(() => {
    if (!story)
      return {
        tokensBySentence: [] as TokenWord[][],
        allTokens: [] as TokenWord[],
      };
    const bySentence: TokenWord[][] = [];
    const flat: TokenWord[] = [];
    let globalIdx = 0;

    story.sentences.forEach((s, sentenceIdx) => {
      const sentenceTokens: TokenWord[] = [];
      const regex = /\S+/g;
      let match: RegExpExecArray | null;
      let wordInSentenceIdx = 0;

      while ((match = regex.exec(s.en)) !== null) {
        const token: TokenWord = {
          globalWordIdx: globalIdx++,
          sentenceIdx,
          wordInSentenceIdx: wordInSentenceIdx++,
          text: match[0],
          charStartInSentence: match.index,
          charEndInSentence: match.index + match[0].length,
        };
        sentenceTokens.push(token);
        flat.push(token);
      }
      bySentence.push(sentenceTokens);
    });

    return { tokensBySentence: bySentence, allTokens: flat };
  }, [story]);

  const wordTimeline: WordTiming[] = useMemo(() => {
    if (!story || allTokens.length === 0) return [];

    if (story.wordTimings && story.wordTimings.length === allTokens.length) {
      return story.wordTimings;
    }

    const totalChars =
      story.sentences.reduce((sum, s) => sum + s.en.length, 0) || 1;
    const totalSec =
      duration > 0 ? duration : totalChars / (13 * (playbackRate || 1.0));

    const weights = allTokens.map((t) => {
      let w = Math.max(2, t.text.replace(/[^A-Za-z0-9]/g, '').length);
      if (/[.!?]["']?$/.test(t.text)) w += 6;
      else if (/[,;:]["']?$/.test(t.text)) w += 3;
      return w;
    });

    const totalWeight = weights.reduce((a, b) => a + b, 0) || 1;
    let acc = 0;

    return allTokens.map((t, idx) => {
      const seg = (weights[idx] / totalWeight) * totalSec;
      const start = acc;
      const end = acc + seg;
      acc = end;
      return {
        word: t.text,
        sentenceIdx: t.sentenceIdx,
        start,
        end,
      };
    });
  }, [story, allTokens, duration, playbackRate]);

  const effectiveDuration = useMemo(() => {
    if (duration > 0) return duration;
    if (wordTimeline.length > 0) {
      return wordTimeline[wordTimeline.length - 1].end;
    }
    return 0;
  }, [duration, wordTimeline]);

  const findWordIndexAtTime = useCallback(
    (sec: number): number => {
      if (wordTimeline.length === 0) return -1;
      for (let i = 0; i < wordTimeline.length; i++) {
        if (sec < wordTimeline[i].end) {
          return i;
        }
      }
      return wordTimeline.length - 1;
    },
    [wordTimeline]
  );

  const stopRafLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  }, []);

  const stopAllPlayback = useCallback(
    (resetPosition = false) => {
      isPlayingRef.current = false;
      webSpeechCancelRef.current = true;
      setIsPlaying(false);
      stopRafLoop();

      if (typeof window !== 'undefined' && window.speechSynthesis) {
        window.speechSynthesis.cancel();
      }

      if (audioRef.current) {
        audioRef.current.pause();
        if (resetPosition) {
          audioRef.current.currentTime = 0;
        }
      }

      if (resetPosition) {
        setCurrentTime(0);
        setActiveWordIdx(-1);
      }
    },
    [stopRafLoop]
  );

  // モード変更ハンドラ（通常モード / エンドレスモード）
  const handleSelectReadingMode = useCallback(
    (nextMode: StoryReadingMode) => {
      if (nextMode === 'endless') {
        stopAllPlayback(true);
        setShowAudioPlayer(false);
        setIsWritingSheetOpen(false);
      } else {
        setSelectionTooltip(null);
      }
      setReadingMode(nextMode);
      if (typeof window !== 'undefined') {
        localStorage.setItem(STORY_READING_MODE_KEY, nextMode);
      }
      closeAllMenus();
    },
    [stopAllPlayback, closeAllMenus]
  );

  // ボトムシートを下にフェードアウトして閉じる
  const dismissAudioPlayerWithFade = useCallback(() => {
    stopAllPlayback(false);
    setIsRateMenuOpen(false);
    setIsPlayerClosing(true);
    setPlayerDragY(180);

    window.setTimeout(() => {
      setShowAudioPlayer(false);
      setIsPlayerClosing(false);
      setPlayerDragY(0);
    }, 220);
  }, [stopAllPlayback]);

  // ストーリー切り替え時は読書モードにリセット
  useEffect(() => {
    stopAllPlayback(true);
    audioRef.current = null;
    loadedAudioStoryIdRef.current = null;
    setDuration(0);
    setShowTargetWords(false);
    setShowTranslation(false);
    setShowSvoc(false);
    setShowAudioPlayer(false);
    setPlayerDragY(0);
    setIsPlayerClosing(false);
    setIsWpmQuizMode(false);
    setQuizAnswers({});
    setIsQuizSubmitted(false);
  }, [story?.id, stopAllPlayback]);

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      stopAllPlayback(true);
    };
  }, [clearLongPressTimer, stopAllPlayback]);

  useEffect(() => {
    if (readingMode === 'normal' && activeWordIdx >= 0 && isPlaying) {
      const el = wordRefs.current[activeWordIdx];
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [readingMode, activeWordIdx, isPlaying]);

  // 問題モードへ切り替える処理（タイマーを止め、問題が未生成なら取得して問題画面へ）
  const handleEnterWpmQuizMode = async () => {
    if (!story) return;
    setIsStopwatchPaused(true);
    setIsWpmQuizMode(true);

    if (
      !story.comprehensionQuestions ||
      story.comprehensionQuestions.length === 0
    ) {
      setIsLoadingQuiz(true);
      try {
        const questions = await generateStoryComprehensionQuestions(
          story.titleEn,
          story.sentences,
          story.model,
          settings
        );
        if (questions.length > 0) {
          onStoryUpdated({
            ...story,
            comprehensionQuestions: questions,
          });
        }
      } catch (err: any) {
        alert(err?.message || '確認問題の生成に失敗しました。');
      } finally {
        setIsLoadingQuiz(false);
      }
    }
  };

  // WPM確定して通常モードへ完了遷移（読了日時 readAt も自動記録）
  const handleFinishWpmReading = () => {
    if (!story) return;
    const safeSeconds = Math.max(1, elapsedSeconds);
    const totalWords =
      typeof story.totalWordCount === 'number' && story.totalWordCount > 0
        ? story.totalWordCount
        : countTotalWordsInSentences(story.sentences);

    const calculatedWpm = Math.round((totalWords / safeSeconds) * 60);

    setIsWpmQuizMode(false);
    onStoryUpdated({
      ...story,
      totalWordCount: totalWords,
      measuredWpm: calculatedWpm,
      readingSeconds: safeSeconds,
      readAt: story.readAt ?? new Date().toISOString(),
    });
  };

  // 停止中に「ホームへ戻る」でWPMモードを切って通常画面へ戻る処理
  const handleCancelWpmMode = () => {
    if (!story) return;
    setIsStopwatchPaused(false);
    setIsWpmQuizMode(false);
    onStoryUpdated({
      ...story,
      wpmMode: false,
    });
  };

  // 翻訳モード切り替え（初回オン時のみ都度APIコールし、結果をストーリーへ保存）
  const handleToggleTranslation = async () => {
    if (!story) return;

    if (showTranslation) {
      setShowTranslation(false);
      return;
    }

    setShowTranslation(true);

    const needsTranslation = story.sentences.some(
      (s) => !s.ja || !s.ja.trim()
    );

    if (needsTranslation && !isTranslating) {
      if (!settings.geminiApiKey?.trim()) {
        alert(
          '翻訳機能を利用するには設定画面で Gemini APIキーを登録してください。'
        );
        setShowTranslation(false);
        return;
      }

      setIsTranslating(true);
      try {
        const translated = await translateStorySentences(
          story.titleEn,
          story.sentences,
          story.model,
          settings
        );
        onStoryUpdated({
          ...story,
          titleJa: translated.titleJa || story.titleJa,
          sentences: translated.sentences,
        });
      } catch (err: any) {
        alert(err?.message || '翻訳の生成に失敗しました。');
        setShowTranslation(false);
      } finally {
        setIsTranslating(false);
      }
    }
  };

  // SVOCモード切り替え（初回オン時のみ都度APIコールし、結果をストーリーへ保存）
  const handleToggleSvoc = async () => {
    if (!story) return;

    if (showSvoc) {
      setShowSvoc(false);
      return;
    }

    if (showAudioPlayer) {
      dismissAudioPlayerWithFade();
    } else {
      stopAllPlayback(false);
    }
    setShowSvoc(true);

    const hasSyntaxData = story.sentences.some(
      (s) => Array.isArray(s.syntaxNodes) && s.syntaxNodes.length > 0
    );

    if (!hasSyntaxData && !isAnalyzingSvoc) {
      if (!settings.geminiApiKey?.trim()) {
        alert(
          'SVOC解析を利用するには設定画面で Gemini APIキーを登録してください。'
        );
        setShowSvoc(false);
        return;
      }

      setIsAnalyzingSvoc(true);
      try {
        const analyzed = await analyzeStorySyntax(
          story.sentences,
          story.model,
          settings
        );
        onStoryUpdated({ ...story, sentences: analyzed });
      } catch (err: any) {
        alert(err?.message || 'SVOC解析に失敗しました。');
        setShowSvoc(false);
      } finally {
        setIsAnalyzingSvoc(false);
      }
    }
  };

  // オーディオプレーヤー表示切り替え（有効時はSVOCをオフにする）
  const handleToggleAudioPlayer = () => {
    if (showAudioPlayer) {
      dismissAudioPlayerWithFade();
    } else {
      setShowSvoc(false);
      setPlayerDragY(0);
      setIsPlayerClosing(false);
      setShowAudioPlayer(true);
    }
  };

  // ボトムシートの下スワイプジェスチャーハンドラ
  const handleSheetPointerDown = (e: React.PointerEvent) => {
    if (isPlayerClosing) return;
    playerDragStartYRef.current = e.clientY;
    setIsPlayerDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handleSheetPointerMove = (e: React.PointerEvent) => {
    if (!isPlayerDragging || playerDragStartYRef.current === null) return;
    const dy = e.clientY - playerDragStartYRef.current;
    setPlayerDragY(Math.max(0, dy));
  };

  const handleSheetPointerUp = () => {
    if (!isPlayerDragging) return;
    setIsPlayerDragging(false);
    playerDragStartYRef.current = null;

    if (playerDragY > 55) {
      dismissAudioPlayerWithFade();
    } else {
      setPlayerDragY(0);
    }
  };

  const startAudioSyncLoop = useCallback(() => {
    stopRafLoop();
    const tick = () => {
      if (!isPlayingRef.current || !audioRef.current) return;
      const t = audioRef.current.currentTime;
      setCurrentTime(t);
      setActiveWordIdx(findWordIndexAtTime(t));
      rafIdRef.current = requestAnimationFrame(tick);
    };
    rafIdRef.current = requestAnimationFrame(tick);
  }, [findWordIndexAtTime, stopRafLoop]);

  const playWebSpeechStoryFromSentence = useCallback(
    (startSentenceIdx: number) => {
      if (
        !story ||
        showSvoc ||
        typeof window === 'undefined' ||
        !window.speechSynthesis
      )
        return;
      window.speechSynthesis.cancel();
      webSpeechCancelRef.current = false;
      isPlayingRef.current = true;
      setIsPlaying(true);

      const speakSentence = (sIdx: number) => {
        if (webSpeechCancelRef.current || !isPlayingRef.current) return;
        if (sIdx >= story.sentences.length) {
          if (isLoopRef.current) {
            speakSentence(0);
          } else {
            stopAllPlayback(true);
          }
          return;
        }

        const sentenceTokens = tokensBySentence[sIdx] || [];
        if (sentenceTokens.length > 0) {
          const firstGlobalIdx = sentenceTokens[0].globalWordIdx;
          setActiveWordIdx(firstGlobalIdx);
          if (wordTimeline[firstGlobalIdx]) {
            setCurrentTime(wordTimeline[firstGlobalIdx].start);
          }
        }

        const uttr = new SpeechSynthesisUtterance(story.sentences[sIdx].en);
        uttr.lang = 'en-US';
        uttr.rate = playbackRateRef.current || 1.0;

        uttr.onboundary = (event) => {
          if (webSpeechCancelRef.current || !isPlayingRef.current) return;
          if (event.name === 'word' || event.charIndex !== undefined) {
            const charIdx = event.charIndex;
            const matched =
              sentenceTokens.find(
                (t) =>
                  charIdx >= t.charStartInSentence &&
                  charIdx <= t.charEndInSentence
              ) ||
              sentenceTokens.find((t) => t.charStartInSentence >= charIdx);

            if (matched) {
              setActiveWordIdx(matched.globalWordIdx);
              if (wordTimeline[matched.globalWordIdx]) {
                setCurrentTime(wordTimeline[matched.globalWordIdx].start);
              }
            }
          }
        };

        uttr.onend = () => {
          if (!webSpeechCancelRef.current && isPlayingRef.current) {
            speakSentence(sIdx + 1);
          }
        };
        uttr.onerror = () => {
          stopAllPlayback(false);
        };

        window.speechSynthesis.speak(uttr);
      };

      speakSentence(Math.max(0, startSentenceIdx));
    },
    [story, showSvoc, tokensBySentence, wordTimeline, stopAllPlayback]
  );

  // 音声の都度生成＆再生
  const loadAndPlayAudio = useCallback(
    async (startSec?: number, explicitSentenceIdx?: number) => {
      if (!story || showSvoc) return;

      if (story.ttsProvider === 'web-speech') {
        const startSIdx =
          explicitSentenceIdx !== undefined
            ? explicitSentenceIdx
            : activeWordIdx >= 0 && allTokens[activeWordIdx]
            ? allTokens[activeWordIdx].sentenceIdx
            : 0;
        playWebSpeechStoryFromSentence(startSIdx);
        return;
      }

      if (audioRef.current && loadedAudioStoryIdRef.current === story.id) {
        if (typeof startSec === 'number') {
          audioRef.current.currentTime = startSec;
          setCurrentTime(startSec);
          setActiveWordIdx(findWordIndexAtTime(startSec));
        }
        isPlayingRef.current = true;
        setIsPlaying(true);
        audioRef.current.playbackRate = playbackRateRef.current || 1.0;
        await audioRef.current.play();
        startAudioSyncLoop();
        return;
      }

      setIsPreparingAudio(true);
      try {
        const { audioUrl } = await getOrUploadStoryAudio(
          story,
          settings,
          onStoryUpdated
        );

        const audio = new Audio(audioUrl);
        audio.playbackRate = playbackRateRef.current || 1.0;

        audio.onloadedmetadata = () => {
          if (audio.duration && isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
          if (typeof startSec === 'number') {
            audio.currentTime = startSec;
          }
        };

        audio.onended = () => {
          if (isLoopRef.current) {
            audio.currentTime = 0;
            setCurrentTime(0);
            setActiveWordIdx(0);
            audio.playbackRate = playbackRateRef.current || 1.0;
            audio.play().catch(() => stopAllPlayback(true));
          } else {
            stopAllPlayback(true);
          }
        };

        audioRef.current = audio;
        loadedAudioStoryIdRef.current = story.id;
        isPlayingRef.current = true;
        setIsPlaying(true);

        if (typeof startSec === 'number') {
          setCurrentTime(startSec);
          setActiveWordIdx(findWordIndexAtTime(startSec));
        }

        await audio.play();
        startAudioSyncLoop();
      } catch (err: any) {
        alert(
          err?.message ||
            '音声の再生に失敗しました。設定画面で該当するTTSのAPIキーを確認してください。'
        );
      } finally {
        setIsPreparingAudio(false);
      }
    },
    [
      story,
      showSvoc,
      settings,
      activeWordIdx,
      allTokens,
      onStoryUpdated,
      findWordIndexAtTime,
      playWebSpeechStoryFromSentence,
      startAudioSyncLoop,
      stopAllPlayback,
    ]
  );

  const handleTogglePlay = async () => {
    if (!story || showSvoc) return;
    if (isPlaying) {
      stopAllPlayback(false);
      return;
    }
    await loadAndPlayAudio();
  };

  // 倍速変更ハンドラ
  const handleChangePlaybackRate = (nextRate: number) => {
    setPlaybackRate(nextRate);
    playbackRateRef.current = nextRate;
    setIsRateMenuOpen(false);

    if (!story) return;

    if (story.ttsProvider === 'web-speech') {
      if (isPlaying) {
        const currentSIdx =
          activeWordIdx >= 0 && allTokens[activeWordIdx]
            ? allTokens[activeWordIdx].sentenceIdx
            : 0;
        playWebSpeechStoryFromSentence(currentSIdx);
      }
    } else if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  };

  // 3秒スキップ・戻し
  const handleSeekBy = (deltaSec: number) => {
    if (!story || showSvoc) return;
    if (story.ttsProvider === 'web-speech') {
      const currentSentenceIdx =
        activeWordIdx >= 0 && allTokens[activeWordIdx]
          ? allTokens[activeWordIdx].sentenceIdx
          : 0;
      const nextIdx = Math.max(
        0,
        Math.min(
          story.sentences.length - 1,
          currentSentenceIdx + (deltaSec > 0 ? 1 : -1)
        )
      );
      if (isPlaying) {
        playWebSpeechStoryFromSentence(nextIdx);
      } else {
        const firstToken = tokensBySentence[nextIdx]?.[0];
        if (firstToken) {
          setActiveWordIdx(firstToken.globalWordIdx);
          if (wordTimeline[firstToken.globalWordIdx]) {
            setCurrentTime(wordTimeline[firstToken.globalWordIdx].start);
          }
        }
      }
      return;
    }

    if (effectiveDuration <= 0 || !audioRef.current) return;
    const targetSec = Math.max(
      0,
      Math.min(effectiveDuration - 0.05, currentTime + deltaSec)
    );
    const targetIdx = findWordIndexAtTime(targetSec);

    audioRef.current.currentTime = targetSec;
    setCurrentTime(targetSec);
    setActiveWordIdx(targetIdx);
  };

  const handleWordClick = async (token: TokenWord) => {
    if (readingMode !== 'normal' || !story || !showAudioPlayer || showSvoc)
      return;
    const timing = wordTimeline[token.globalWordIdx];
    const targetSec = timing ? timing.start : 0;
    await loadAndPlayAudio(targetSec, token.sentenceIdx);
  };

  // 長押しでAI辞書を起動（通常モード専用）
  const handleWordPointerDown = (
    e: React.PointerEvent,
    wordText: string,
    sentenceText: string
  ) => {
    if (isWpmMeasuring && isStopwatchPaused) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    clearLongPressTimer();
    longPressTriggeredRef.current = false;
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      longPressTimerRef.current = null;
      setDictTarget({ word: wordText, sentence: sentenceText });

      if (readingMode === 'normal' && story) {
        const cleanWord = normalizeDictionaryWord(wordText);
        const currentList = story.lookedUpWords || [];
        if (cleanWord && !currentList.includes(cleanWord)) {
          const nextLookedUp = [...currentList, cleanWord];
          const totalWords =
            typeof story.totalWordCount === 'number' && story.totalWordCount > 0
              ? story.totalWordCount
              : countTotalWordsInSentences(story.sentences);
          const nextComp = calculateStoryComprehensionRate({
            ...story,
            lookedUpWords: nextLookedUp,
          });

          onStoryUpdated({
            ...story,
            lookedUpWords: nextLookedUp,
            totalWordCount: totalWords,
            uniqueWordCount: nextComp.totalUnique,
            comprehensionRate: nextComp.rate,
          });
        }
      }
    }, LONG_PRESS_DELAY_MS);
  };

  const handleWordPointerMove = (e: React.PointerEvent) => {
    if (!pressStartPosRef.current || longPressTimerRef.current === null) return;
    const dx = Math.abs(e.clientX - pressStartPosRef.current.x);
    const dy = Math.abs(e.clientY - pressStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPressTimer();
    }
  };

  const handleWordPointerUpOrCancel = () => {
    clearLongPressTimer();
    pressStartPosRef.current = null;
  };

  const usedSet = useMemo(() => {
    return new Set((story?.usedTerms || []).map((t) => t.toLowerCase()));
  }, [story]);

  const isTargetVocabWord = useCallback(
    (wordText: string) => {
      if (usedSet.size === 0) return false;
      const clean = wordText
        .replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, '')
        .toLowerCase();
      if (!clean) return false;
      return (
        usedSet.has(clean) ||
        Array.from(usedSet).some(
          (term) => clean.startsWith(term) && clean.length <= term.length + 3
        )
      );
    },
    [usedSet]
  );

  // ターゲット単語のハイライト（青下線・太字）を表示すべきか判定
  const shouldHighlightTargetWords = !isWpmMeasuring && showTargetWords;

  const renderSentenceWords = (sentenceIdx: number) => {
    const tokens = tokensBySentence[sentenceIdx] || [];
    const sentenceText = story?.sentences[sentenceIdx]?.en || '';

    return tokens.map((token, idx) => {
      const isHighlighted =
        showAudioPlayer && token.globalWordIdx === activeWordIdx;
      const showVocabUnderline =
        shouldHighlightTargetWords && isTargetVocabWord(token.text);

      return (
        <React.Fragment key={token.globalWordIdx}>
          <span
            ref={(el) => {
              wordRefs.current[token.globalWordIdx] = el;
            }}
            onPointerDown={(e) =>
              handleWordPointerDown(e, token.text, sentenceText)
            }
            onPointerMove={handleWordPointerMove}
            onPointerUp={handleWordPointerUpOrCancel}
            onPointerCancel={handleWordPointerUpOrCancel}
            onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              if (longPressTriggeredRef.current) {
                longPressTriggeredRef.current = false;
                return;
              }
              handleWordClick(token);
            }}
            title={
              showAudioPlayer
                ? 'タップでここから再生 / 長押しでAI辞書'
                : '長押しでAI辞書'
            }
            className={`inline rounded-md px-0.5 -mx-0.5 transition-colors duration-75 select-none ${
              showAudioPlayer ? 'cursor-pointer' : 'cursor-default'
            } ${
              isHighlighted
                ? 'bg-amber-200 text-slate-950'
                : 'hover:bg-slate-200/70'
            } ${
              showVocabUnderline
                ? 'underline decoration-blue-400/80 decoration-2 underline-offset-4 font-bold text-slate-950'
                : ''
            }`}
          >
            {token.text}
          </span>
          {idx < tokens.length - 1 ? ' ' : ''}
        </React.Fragment>
      );
    });
  };

  // エンドレスモード専用：OS標準テキスト選択を活かしつつターゲット単語をハイライト表示
  const renderEndlessSentenceWords = (
    sentenceText: string,
    pageUsedTerms: string[],
    pageIdx: number,
    sIdx: number
  ) => {
    const pageUsedSet = new Set(pageUsedTerms.map((t) => t.toLowerCase()));
    const isPageTargetWord = (wordText: string) => {
      if (pageUsedSet.size === 0) return false;
      const clean = wordText
        .replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, '')
        .toLowerCase();
      if (!clean) return false;
      return (
        pageUsedSet.has(clean) ||
        Array.from(pageUsedSet).some(
          (term) => clean.startsWith(term) && clean.length <= term.length + 3
        )
      );
    };

    const words = sentenceText.split(/\s+/).filter(Boolean);
    return words.map((word, wIdx) => {
      const showVocabUnderline = isPageTargetWord(word);
      return (
        <React.Fragment key={`${pageIdx}-${sIdx}-${wIdx}`}>
          <span
            className={
              showVocabUnderline
                ? 'underline decoration-blue-400/80 decoration-2 underline-offset-4 font-bold text-slate-950'
                : undefined
            }
          >
            {word}
          </span>
          {wIdx < words.length - 1 ? ' ' : ''}
        </React.Fragment>
      );
    });
  };

  const renderSvocNodes = (
    nodes: SyntaxNode[],
    sentenceText: string,
    coloredDepth = 0,
    keyPrefix = 'svoc'
  ): React.ReactNode => {
    return nodes.map((node, idx) => {
      const key = `${keyPrefix}-${idx}`;
      const hasColoredRole = Boolean(node.role && node.role !== 'M');

      const roleClass =
        node.role && node.role !== 'M'
          ? coloredDepth === 0
            ? OUTER_ROLE_STYLES[node.role]
            : NESTED_ROLE_STYLES[node.role]
          : '';

      const nextColoredDepth = hasColoredRole ? coloredDepth + 1 : coloredDepth;

      if (node.children && node.children.length > 0) {
        const inner = renderSvocNodes(
          node.children,
          sentenceText,
          nextColoredDepth,
          key
        );
        return roleClass ? (
          <span key={key} className={`inline ${roleClass}`}>
            {inner}
          </span>
        ) : (
          <React.Fragment key={key}>{inner}</React.Fragment>
        );
      }

      const rawText = node.text || '';
      const segments = rawText.split(/(\s+)/);
      const interactiveLeaf = segments.map((seg, segIdx) => {
        if (/^\s+$/.test(seg) || seg === '') {
          return <React.Fragment key={segIdx}>{seg}</React.Fragment>;
        }
        const isVocab = shouldHighlightTargetWords && isTargetVocabWord(seg);
        return (
          <span
            key={segIdx}
            onPointerDown={(e) => handleWordPointerDown(e, seg, sentenceText)}
            onPointerMove={handleWordPointerMove}
            onPointerUp={handleWordPointerUpOrCancel}
            onPointerCancel={handleWordPointerUpOrCancel}
            onContextMenu={(e) => e.preventDefault()}
            title="長押しでAI辞書"
            className={`inline select-none ${
              isVocab ? 'font-bold text-slate-950' : ''
            }`}
          >
            {seg}
          </span>
        );
      });

      return roleClass ? (
        <span key={key} className={`inline ${roleClass}`}>
          {interactiveLeaf}
        </span>
      ) : (
        <React.Fragment key={key}>{interactiveLeaf}</React.Fragment>
      );
    });
  };

  const renderSentenceContent = (sentenceIdx: number) => {
    const sentence = story?.sentences[sentenceIdx];
    if (!sentence) return null;

    if (
      showSvoc &&
      Array.isArray(sentence.syntaxNodes) &&
      sentence.syntaxNodes.length > 0
    ) {
      return renderSvocNodes(
        sentence.syntaxNodes,
        sentence.en,
        0,
        `s-${sentenceIdx}`
      );
    }

    return renderSentenceWords(sentenceIdx);
  };

  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, (currentTime / effectiveDuration) * 100)
      : 0;

  const remainingTime = Math.max(0, effectiveDuration - currentTime);

  const sheetOpacity = isPlayerClosing ? 0 : 1;

  // 本文モザイク（ぼかし）判定：通常モードのWPM測定中に停止ボタンを押した瞬間オンにする
  const isTextBlurred = isWpmMeasuring && isStopwatchPaused && !isWpmQuizMode;

  const previewWpm = useMemo(() => {
    if (!story) return 0;
    const safeSec = Math.max(1, elapsedSeconds);
    const words =
      typeof story.totalWordCount === 'number' && story.totalWordCount > 0
        ? story.totalWordCount
        : countTotalWordsInSentences(story.sentences);
    return Math.round((words / safeSec) * 60);
  }, [story, elapsedSeconds]);

  const quizQuestions = (story?.comprehensionQuestions as any[]) || [];

  const hasApiKey = Boolean(settings.geminiApiKey?.trim());

  return (
    <div
      className={`h-[100dvh] flex flex-col bg-white overflow-hidden relative ${
        readingMode === 'endless' ? '' : 'select-none'
      }`}
    >
      {(isStoryMenuOpen || isToolMenuOpen || isRateMenuOpen) && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={closeAllMenus}
        />
      )}

      {/* 上部の霧（グラデーションフェード） */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 right-0 h-14 bg-gradient-to-b from-white via-white/80 to-transparent z-20"
      />

      {/* 上部オーバーレイコントロール（WPM測定中は完全非表示） */}
      {!isWpmMeasuring && (
        <div className="absolute top-3.5 left-3.5 right-3.5 md:left-8 md:right-8 z-40 pointer-events-none flex items-center justify-between gap-2">
          {/* 左側：サイドバー開閉 ＆ モード選択ドロップダウン（通常モード / エンドレスモード） */}
          <div className="pointer-events-auto flex items-center space-x-2 min-w-0 relative select-none">
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                onOpenSidebar();
              }}
              className="md:hidden w-10 h-10 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm flex items-center justify-center text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition active:scale-95 flex-shrink-0"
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
                setIsToolMenuOpen(false);
                setIsRateMenuOpen(false);
                setIsStoryMenuOpen((prev) => !prev);
              }}
              className={`h-10 flex items-center space-x-2 px-3.5 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm text-xs sm:text-sm font-extrabold transition-all active:scale-[0.98] min-w-0 ${
                isStoryMenuOpen
                  ? 'bg-slate-100 text-slate-900'
                  : 'hover:bg-slate-50 text-slate-900'
              }`}
            >
              {readingMode === 'endless' ? (
                <InfinityIcon className="w-4 h-4 text-blue-600 flex-shrink-0" />
              ) : (
                <BookOpen className="w-4 h-4 text-slate-700 flex-shrink-0" />
              )}
              <span className="truncate max-w-[190px] sm:max-w-[340px]">
                {readingMode === 'endless'
                  ? 'エンドレスモード'
                  : story
                  ? `通常モード：${story.titleEn}`
                  : '通常モード'}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                  isStoryMenuOpen ? 'rotate-180 text-slate-700' : ''
                }`}
              />
            </button>

            {isStoryMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-[300px] sm:w-[360px] bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
                <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  モード選択
                </div>

                {/* 1. 通常モード（単発ストーリー・フルツール対応） */}
                <div className="space-y-1">
                  <button
                    type="button"
                    onClick={() => handleSelectReadingMode('normal')}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left transition ${
                      readingMode === 'normal'
                        ? 'bg-slate-100 text-slate-900'
                        : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <BookOpen
                        className={`w-4 h-4 flex-shrink-0 ${
                          readingMode === 'normal'
                            ? 'text-blue-600'
                            : 'text-slate-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-extrabold text-slate-900">
                          通常モード
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          単発ストーリー（WPM・翻訳・SVOC・音声）
                        </div>
                      </div>
                    </div>
                    {readingMode === 'normal' && (
                      <Check className="w-4 h-4 text-blue-600 stroke-[2.5] flex-shrink-0" />
                    )}
                  </button>

                  {/* 2. エンドレスモード（AI辞書のみ・次ページ事前生成） */}
                  <button
                    type="button"
                    onClick={() => handleSelectReadingMode('endless')}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left transition ${
                      readingMode === 'endless'
                        ? 'bg-slate-100 text-slate-900'
                        : 'hover:bg-slate-50 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <InfinityIcon
                        className={`w-4 h-4 flex-shrink-0 ${
                          readingMode === 'endless'
                            ? 'text-blue-600'
                            : 'text-slate-500'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-[13px] font-extrabold text-slate-900">
                          エンドレスモード
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          連続リーディング（ハイライト・AI辞書）
                        </div>
                      </div>
                    </div>
                    {readingMode === 'endless' && (
                      <Check className="w-4 h-4 text-blue-600 stroke-[2.5] flex-shrink-0" />
                    )}
                  </button>
                </div>

                {/* 通常モード選択中のみ：単発ストーリー一覧 ＆ Today's Story を表示 */}
                {readingMode === 'normal' && (
                  <div className="mt-2.5 pt-2.5 border-t border-slate-100">
                    {onGenerateTodaysStory && (
                      <button
                        type="button"
                        disabled={isGeneratingTodaysStory || cards.length === 0}
                        onClick={() => {
                          closeAllMenus();
                          onGenerateTodaysStory();
                        }}
                        className="w-full mb-2 py-2.5 px-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs sm:text-[13px] font-extrabold flex items-center justify-center space-x-2 shadow-sm transition active:scale-[0.98]"
                      >
                        {isGeneratingTodaysStory ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Today's Story を生成中...</span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4" />
                            <span>Today's Story</span>
                          </>
                        )}
                      </button>
                    )}

                    {stories.length > 0 ? (
                      <>
                        <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                          単発ストーリー
                        </div>
                        <div className="max-h-52 overflow-y-auto space-y-0.5">
                          {stories.map((s) => {
                            const isSelected = story?.id === s.id;
                            return (
                              <div
                                key={s.id}
                                className="flex items-center justify-between rounded-2xl hover:bg-slate-100/80 transition pr-1.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedStoryId(s.id);
                                    closeAllMenus();
                                  }}
                                  className="flex-1 flex items-start space-x-2.5 px-3 py-2 text-left min-w-0"
                                >
                                  <span className="w-4 flex items-center justify-center pt-0.5 flex-shrink-0">
                                    {isSelected && (
                                      <Check className="w-4 h-4 text-slate-900 stroke-[2.5]" />
                                    )}
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[13px] font-bold text-slate-900 truncate">
                                      {s.titleEn}
                                    </div>
                                    {s.titleJa && (
                                      <div className="text-[11px] text-slate-500 truncate">
                                        {s.titleJa}
                                      </div>
                                    )}
                                  </div>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </>
                    ) : (
                      <div className="px-3 py-3 text-center text-xs text-slate-400">
                        ストーリーがありません
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 右側：ツールアイコン（通常モード時のみ表示。エンドレスモードでは完全非表示） */}
          {readingMode === 'normal' && story && (
            <div className="pointer-events-auto relative flex-shrink-0 select-none">
              <button
                type="button"
                onClick={() => {
                  setIsStoryMenuOpen(false);
                  setIsRateMenuOpen(false);
                  setIsToolMenuOpen((prev) => !prev);
                }}
                aria-label="学習ツールを開く"
                aria-expanded={isToolMenuOpen}
                className={`w-10 h-10 rounded-full backdrop-blur-md border shadow-sm flex items-center justify-center transition active:scale-95 ${
                  isToolMenuOpen
                    ? 'bg-slate-200 text-slate-900 border-slate-300/80'
                    : 'bg-white/95 text-slate-700 border-slate-200/80 hover:bg-slate-50'
                }`}
              >
                {isAnalyzingSvoc || isTranslating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Wrench className="w-4 h-4" />
                )}
              </button>

              {isToolMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-2 z-50 animate-fade-in space-y-0.5">
                  <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    ツール
                  </div>

                  {/* 1. ターゲット単語（青下線ハイライト表示切替） */}
                  <button
                    type="button"
                    onClick={() => setShowTargetWords((prev) => !prev)}
                    aria-pressed={showTargetWords}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left hover:bg-slate-100/80 active:bg-slate-100 transition"
                  >
                    <div className="flex items-center space-x-3">
                      <Highlighter className="w-4 h-4 text-blue-600 flex-shrink-0" />
                      <span className="text-[13px] font-bold text-slate-900">
                        ターゲット単語
                      </span>
                    </div>
                    {showTargetWords && (
                      <Check className="w-4 h-4 text-blue-600 stroke-[2.5]" />
                    )}
                  </button>

                  {/* 2. 翻訳 */}
                  <button
                    type="button"
                    disabled={isTranslating}
                    onClick={() => {
                      handleToggleTranslation();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left hover:bg-slate-100/80 active:bg-slate-100 transition disabled:opacity-50"
                  >
                    <div className="flex items-center space-x-3">
                      {isTranslating ? (
                        <Loader2 className="w-4 h-4 animate-spin text-slate-600 flex-shrink-0" />
                      ) : (
                        <Languages className="w-4 h-4 text-slate-600 flex-shrink-0" />
                      )}
                      <span className="text-[13px] font-bold text-slate-900">
                        翻訳
                      </span>
                    </div>
                    {showTranslation && (
                      <Check className="w-4 h-4 text-blue-600 stroke-[2.5]" />
                    )}
                  </button>

                  {/* 3. SVOC */}
                  <button
                    type="button"
                    disabled={isAnalyzingSvoc}
                    onClick={() => {
                      handleToggleSvoc();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left hover:bg-slate-100/80 active:bg-slate-100 transition disabled:opacity-50"
                  >
                    <div className="flex items-center space-x-3">
                      <span className="w-4 flex items-center justify-center flex-shrink-0">
                        {isAnalyzingSvoc ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-600" />
                        ) : (
                          <span className="grid grid-cols-2 gap-0.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                            <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                            <span className="w-1.5 h-1.5 rounded-full bg-purple-500" />
                          </span>
                        )}
                      </span>
                      <span className="text-[13px] font-bold text-slate-900">
                        SVOC
                      </span>
                    </div>
                    {showSvoc && (
                      <Check className="w-4 h-4 text-blue-600 stroke-[2.5]" />
                    )}
                  </button>

                  {/* 4. リスニング */}
                  <button
                    type="button"
                    onClick={() => {
                      handleToggleAudioPlayer();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left hover:bg-slate-100/80 active:bg-slate-100 transition"
                  >
                    <div className="flex items-center space-x-3">
                      <span className="w-4 flex items-center justify-center text-sm leading-none flex-shrink-0">
                        🎧
                      </span>
                      <span className="text-[13px] font-bold text-slate-900">
                        リスニング
                      </span>
                    </div>
                    {showAudioPlayer && !isPlayerClosing && (
                      <Check className="w-4 h-4 text-blue-600 stroke-[2.5]" />
                    )}
                  </button>

                  {/* 5. ライティング */}
                  <button
                    type="button"
                    onClick={() => {
                      stopAllPlayback(false);
                      closeAllMenus();
                      setIsWritingSheetOpen(true);
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left hover:bg-blue-50/80 active:bg-blue-50 transition"
                  >
                    <div className="flex items-center space-x-3">
                      <span className="w-4 flex items-center justify-center text-sm leading-none flex-shrink-0">
                        ✏️
                      </span>
                      <span className="text-[13px] font-bold text-slate-900">
                        ライティング
                      </span>
                    </div>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* メインスクロール領域 */}
      <main
        className={`flex-1 overflow-y-auto bg-white px-5 sm:px-10 pt-20 md:pt-24 ${
          readingMode === 'normal' &&
          (isWpmMeasuring || (showAudioPlayer && !showSvoc))
            ? 'pb-40'
            : 'pb-12'
        }`}
      >
        <div className="w-full max-w-4xl mx-auto">
          {readingMode === 'endless' ? (
            /* ================= エンドレスモード画面 ================= */
            !hasApiKey ? (
              <div className="min-h-[65vh] flex flex-col items-center justify-center text-center px-4 select-none">
                <InfinityIcon className="w-12 h-12 text-slate-300 mb-3" />
                <p className="text-base font-bold text-slate-700">
                  Gemini APIキーが未設定です
                </p>
                <p className="text-xs text-slate-400 mt-1 mb-6 max-w-xs leading-relaxed">
                  エンドレスモードで英文を自動生成するには、設定画面で Gemini APIキーを登録してください。
                </p>
                <button
                  type="button"
                  onClick={onNavigateToSettings}
                  className="px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center space-x-2 transition active:scale-95"
                >
                  <Settings className="w-4 h-4" />
                  <span>設定画面を開く</span>
                </button>
              </div>
            ) : cards.length === 0 ? (
              <div className="min-h-[65vh] flex flex-col items-center justify-center text-center px-4 select-none">
                <BookOpen className="w-12 h-12 text-slate-300 mb-3" />
                <p className="text-base font-bold text-slate-700">
                  単語がまだ登録されていません
                </p>
                <p className="text-xs text-slate-400 mt-1 mb-6 max-w-xs leading-relaxed">
                  新規作成タブから単語カードを登録すると、設定を引き継いでエンドレスに文章を生成できます。
                </p>
                <button
                  type="button"
                  onClick={onNavigateToCreateStory}
                  className="px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center space-x-2 transition active:scale-95"
                >
                  <Plus className="w-4 h-4" />
                  <span>新規作成へ移動</span>
                </button>
              </div>
            ) : isEndlessInitialLoading && endlessPages.length === 0 ? (
              <div className="min-h-[65vh] flex flex-col items-center justify-center text-center space-y-3 select-none">
                <Loader2 className="w-8 h-8 animate-spin text-blue-600" />
                <p className="text-sm font-bold text-slate-700">
                  ページを生成しています...
                </p>
                <p className="text-xs text-slate-400">
                  新規作成で保存された設定を引き継いで作成中です
                </p>
              </div>
            ) : endlessPages.length === 0 && endlessError ? (
              <div className="min-h-[65vh] flex flex-col items-center justify-center text-center px-4 space-y-4 select-none">
                <p className="text-sm font-bold text-rose-600">{endlessError}</p>
                <button
                  type="button"
                  onClick={initializeEndlessFirstPage}
                  className="px-6 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold transition active:scale-95"
                >
                  もう一度生成する
                </button>
              </div>
            ) : (
              <div>
                {/* 生成済みページ一覧（前回の文章と少し隙間 mt-14 をあけて同じ画面に連続表示） */}
                {endlessPages.map((page, pageIdx) => {
                  const isLatestAdded =
                    pageIdx === endlessPages.length - 1 && pageIdx > 0;
                  return (
                    <section
                      key={page.id}
                      ref={isLatestAdded ? newlyAddedPageRef : null}
                      className={
                        pageIdx > 0
                          ? 'mt-14 pt-10 border-t border-slate-100 animate-fade-in scroll-mt-20'
                          : 'animate-fade-in'
                      }
                    >
                      <p className="text-base sm:text-lg leading-[2.0] font-medium text-slate-800 select-text">
                        {page.sentences.map((sentence, sIdx) => (
                          <React.Fragment key={sIdx}>
                            {renderEndlessSentenceWords(
                              sentence.en,
                              page.usedTerms || [],
                              pageIdx,
                              sIdx
                            )}
                            {sIdx < page.sentences.length - 1 ? ' ' : ''}
                          </React.Fragment>
                        ))}
                      </p>
                    </section>
                  );
                })}

                {endlessError && (
                  <p className="mt-6 text-center text-xs font-bold text-rose-600 select-none">
                    {endlessError}
                  </p>
                )}

                {/* 文章の最後に配置する「次のページを生成」ボタン */}
                <div className="pt-12 pb-6 flex justify-center select-none">
                  <button
                    type="button"
                    disabled={isRevealingNextPage}
                    onClick={handleRevealNextEndlessPage}
                    className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-sm font-extrabold flex items-center justify-center space-x-2 shadow-md shadow-slate-900/10 transition active:scale-95"
                  >
                    {isRevealingNextPage ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>次のページを生成中...</span>
                      </>
                    ) : (
                      <>
                        <ArrowDown className="w-4 h-4" />
                        <span>次のページを生成</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )
          ) : (
            /* ================= 通常モード画面 ================= */
            !story ? (
              <div className="min-h-[65vh] flex flex-col items-center justify-center text-center px-4">
                <BookOpen className="w-12 h-12 text-slate-300 mb-3" />
                <p className="text-base font-bold text-slate-700">
                  ストーリーがまだありません
                </p>
                <p className="text-xs text-slate-400 mt-1 mb-6 max-w-xs leading-relaxed">
                  「新規作成」タブからモデルと音声を選んで新しいストーリーを生成できます
                </p>
                <div className="flex flex-col sm:flex-row items-center gap-2.5">
                  {onGenerateTodaysStory && (
                    <button
                      type="button"
                      disabled={isGeneratingTodaysStory || cards.length === 0}
                      onClick={onGenerateTodaysStory}
                      className="px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold flex items-center space-x-2 transition active:scale-95"
                    >
                      {isGeneratingTodaysStory ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Today's Story を生成中...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-4 h-4" />
                          <span>Today's Story</span>
                        </>
                      )}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onNavigateToCreateStory}
                    className="px-5 py-3 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center space-x-2 transition active:scale-95"
                  >
                    <Plus className="w-4 h-4" />
                    <span>新規作成でストーリーを作成</span>
                  </button>
                </div>
              </div>
            ) : isWpmMeasuring && isWpmQuizMode ? (
              /* WPM問題モード画面 */
              <section className="space-y-6 pb-8 animate-fade-in">
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-3xl bg-blue-50/80 border border-blue-200/80">
                  <div>
                    <p className="text-[11px] font-bold text-blue-600 uppercase tracking-wider">
                      問題モード
                    </p>
                    <h2 className="text-base sm:text-lg font-black text-slate-900">
                      内容理解チェック（記録ペース: {previewWpm} WPM）
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsWpmQuizMode(false)}
                    className="px-3.5 py-2 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                  >
                    本文に戻る
                  </button>
                </div>

                {isLoadingQuiz ? (
                  <div className="py-16 flex flex-col items-center justify-center space-y-3 text-slate-500">
                    <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
                    <p className="text-xs font-bold">
                      確認問題を生成しています...
                    </p>
                  </div>
                ) : quizQuestions.length > 0 ? (
                  <div className="space-y-5">
                    {quizQuestions.map((q: any, qIdx: number) => {
                      const options: string[] = q.options || q.choices || [];
                      const correctIndex: number =
                        typeof q.correctIndex === 'number'
                          ? q.correctIndex
                          : typeof q.answerIndex === 'number'
                          ? q.answerIndex
                          : 0;
                      const selected = quizAnswers[qIdx];
                      const questionText = q.questionJa || q.question || '';
                      const explanationText =
                        q.explanationJa || q.explanation || '';

                      return (
                        <div
                          key={qIdx}
                          className="p-5 rounded-3xl bg-slate-50/90 border border-slate-200/80 space-y-3"
                        >
                          <p className="text-sm sm:text-base font-extrabold text-slate-900">
                            Q{qIdx + 1}. {questionText}
                          </p>
                          <div className="space-y-2">
                            {options.map((opt, optIdx) => {
                              const isPicked = selected === optIdx;
                              const isCorrect = optIdx === correctIndex;

                              let btnStyle =
                                'bg-white border-slate-200 text-slate-800 hover:bg-slate-100/70';
                              if (isQuizSubmitted) {
                                if (isCorrect) {
                                  btnStyle =
                                    'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold';
                                } else if (isPicked && !isCorrect) {
                                  btnStyle =
                                    'bg-rose-50 border-rose-300 text-rose-900';
                                }
                              } else if (isPicked) {
                                btnStyle =
                                  'bg-blue-600 border-blue-600 text-white font-bold';
                              }

                              return (
                                <button
                                  key={optIdx}
                                  type="button"
                                  disabled={isQuizSubmitted}
                                  onClick={() =>
                                    setQuizAnswers((prev) => ({
                                      ...prev,
                                      [qIdx]: optIdx,
                                    }))
                                  }
                                  className={`w-full text-left px-4 py-3 rounded-2xl border text-xs sm:text-sm transition ${btnStyle}`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                          {isQuizSubmitted && explanationText && (
                            <p className="text-xs text-slate-600 bg-white/90 p-3 rounded-2xl border border-slate-200/70 leading-relaxed">
                              {explanationText}
                            </p>
                          )}
                        </div>
                      );
                    })}

                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                      {!isQuizSubmitted ? (
                        <button
                          type="button"
                          onClick={() => setIsQuizSubmitted(true)}
                          className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold transition active:scale-95"
                        >
                          回答を採点する
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleFinishWpmReading}
                          className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold shadow-lg shadow-blue-600/25 flex items-center justify-center space-x-2 transition active:scale-95"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>WPMを記録して完了（{previewWpm} WPM）</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-8 rounded-3xl bg-slate-50 border border-slate-200/80 text-center space-y-4">
                    <p className="text-sm font-bold text-slate-700">
                      確認問題がありません。このままWPMを記録して完了できます。
                    </p>
                    <button
                      type="button"
                      onClick={handleFinishWpmReading}
                      className="px-7 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold shadow-md transition active:scale-95"
                    >
                      WPMを記録して完了（{previewWpm} WPM）
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <article className="relative space-y-6">
                {/* 本文ブロック：停止ボタンを押した瞬間にモザイク（強いブラー）をかけて文字を読めなくする */}
                <div
                  aria-hidden={isTextBlurred}
                  className={
                    isTextBlurred
                      ? 'filter blur-[8px] opacity-55 pointer-events-none select-none'
                      : ''
                  }
                >
                  {showTranslation && story.titleJa && (
                    <p className="text-xs sm:text-sm font-bold text-slate-500 pb-3 mb-6 border-b border-slate-200/70">
                      {story.titleJa}
                    </p>
                  )}

                  {isTranslating && (
                    <div className="flex items-center space-x-2 px-3.5 py-2.5 mb-6 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs font-bold text-slate-600">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      <span>日本語訳を生成しています...</span>
                    </div>
                  )}

                  {isAnalyzingSvoc && (
                    <div className="flex items-center space-x-2 px-3.5 py-2.5 mb-6 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs font-bold text-slate-600">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      <span>構文（SVOC）を解析しています...</span>
                    </div>
                  )}

                  {showTranslation && !isTranslating ? (
                    <div className="space-y-4">
                      {story.sentences.map((sentence, idx) => (
                        <div
                          key={idx}
                          className="rounded-2xl px-3 py-2 -mx-3 transition-colors"
                        >
                          <p className="text-base sm:text-lg leading-[1.95] font-medium text-slate-800">
                            {renderSentenceContent(idx)}
                          </p>
                          {sentence.ja && (
                            <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed select-text">
                              {sentence.ja}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-base sm:text-lg leading-[2.0] font-medium text-slate-800">
                      {story.sentences.map((_, idx) => (
                        <React.Fragment key={idx}>
                          {renderSentenceContent(idx)}
                          {idx < story.sentences.length - 1 ? ' ' : ''}
                        </React.Fragment>
                      ))}
                    </p>
                  )}

                  {showSvoc && !isAnalyzingSvoc && (
                    <div className="mt-6 flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-[11px] font-bold">
                      <div className="flex items-center space-x-3">
                        <span className="inline-flex items-center space-x-1 text-blue-900">
                          <span className="w-2.5 h-2.5 rounded-xs bg-blue-200 border border-blue-400" />
                          <span>S 主語</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 text-rose-900">
                          <span className="w-2.5 h-2.5 rounded-xs bg-rose-200 border border-rose-400" />
                          <span>V 動詞</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 text-emerald-900">
                          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-200 border border-emerald-400" />
                          <span>O 目的語</span>
                        </span>
                        <span className="inline-flex items-center space-x-1 text-purple-900">
                          <span className="w-2.5 h-2.5 rounded-xs bg-purple-200 border border-purple-400" />
                          <span>C 補語</span>
                        </span>
                      </div>
                      <span className="text-[10px] font-medium text-slate-400">
                        ※ 節内の構造は下線で表示
                      </span>
                    </div>
                  )}

                  {/* 読了ボタン（WPM測定中でない通常読書時のみ表示） */}
                  {!isWpmMeasuring && (
                    <div className="pt-8 pb-4 flex justify-center">
                      {story.readAt ? (
                        <div className="inline-flex items-center space-x-2 px-6 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-bold">
                          <CheckCircle2 className="w-4 h-4" />
                          <span>読了済み</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onStoryUpdated({
                              ...story,
                              readAt: new Date().toISOString(),
                            });
                          }}
                          className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold flex items-center justify-center space-x-2 shadow-md shadow-blue-600/20 transition active:scale-95"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                          <span>読み終わった（読了を記録）</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            )
          )}
        </div>
      </main>

      {/* WPM測定中：下部オーバーレイコントロール（通常モード時のみ） */}
      {readingMode === 'normal' && story && isWpmMeasuring && !isWpmQuizMode && (
        <div className="fixed bottom-5 left-0 right-0 md:left-80 z-40 pointer-events-none flex justify-center px-4">
          <div className="pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.18)]">
            <button
              type="button"
              onClick={() => setIsStopwatchPaused((prev) => !prev)}
              aria-label={isStopwatchPaused ? '計測を再開' : '計測を停止'}
              className={`h-11 px-4 rounded-full font-extrabold text-xs sm:text-sm flex items-center space-x-2 transition active:scale-95 ${
                isStopwatchPaused
                  ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-md shadow-blue-600/25'
                  : 'bg-slate-900 hover:bg-slate-800 text-white'
              }`}
            >
              {isStopwatchPaused ? (
                <>
                  <Play className="w-4 h-4 fill-white" />
                  <span>再生</span>
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4 fill-white" />
                  <span>停止</span>
                </>
              )}
              <span className="font-mono text-[11px] opacity-80 pl-1">
                {formatTime(elapsedSeconds)}
              </span>
            </button>

            {isStopwatchPaused && (
              <button
                type="button"
                onClick={handleCancelWpmMode}
                className="h-11 px-4 rounded-full bg-slate-100 hover:bg-slate-200/80 text-slate-700 font-extrabold text-xs sm:text-sm flex items-center space-x-1.5 transition active:scale-95"
              >
                <Home className="w-4 h-4" />
                <span>ホームへ戻る</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleEnterWpmQuizMode}
              className="h-11 px-4 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-emerald-600/20 flex items-center space-x-1.5 transition active:scale-95"
            >
              <HelpCircle className="w-4 h-4" />
              <span>問題モードへ</span>
            </button>
          </div>
        </div>
      )}

      {/* ボトムシート型オーディオプレーヤー（通常モード時のみ） */}
      {readingMode === 'normal' &&
        story &&
        !isWpmMeasuring &&
        showAudioPlayer &&
        !showSvoc && (
          <div className="fixed bottom-0 left-0 right-0 md:left-80 z-35 pointer-events-none flex justify-center px-0 sm:px-6">
            <div
              onPointerDown={handleSheetPointerDown}
              onPointerMove={handleSheetPointerMove}
              onPointerUp={handleSheetPointerUp}
              onPointerCancel={handleSheetPointerUp}
              style={{
                transform: `translate3d(0, ${playerDragY}px, 0)`,
                opacity: sheetOpacity,
                transition: isPlayerDragging
                  ? 'none'
                  : 'transform 0.22s cubic-bezier(0.2, 0.85, 0.35, 1), opacity 0.22s ease-out',
              }}
              className="pointer-events-auto w-full max-w-2xl bg-white/95 backdrop-blur-md border-t border-x border-slate-200/90 rounded-t-3xl shadow-[0_-10px_30px_-10px_rgba(15,23,42,0.12)] px-5 pt-2.5 pb-5 sm:pb-6 space-y-3 touch-none animate-fade-in"
            >
              <div
                className="flex justify-center pt-0.5 pb-1 cursor-grab active:cursor-grabbing"
                title="下にスワイプして閉じる"
              >
                <div className="w-10 h-1 rounded-full bg-slate-300" />
              </div>

              {isPreparingAudio ? (
                <div className="flex items-center justify-center space-x-2 text-xs font-bold text-blue-600 py-0.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>音声を生成しています...</span>
                </div>
              ) : (
                <div className="flex items-center space-x-2.5 text-[11px] font-mono text-slate-400">
                  <div className="flex-1 h-1.5 bg-blue-100/80 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 rounded-full transition-all duration-100"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <span className="w-11 text-right flex-shrink-0">
                    {formatTime(remainingTime)}
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between pt-0.5">
                <div className="w-20 flex items-center justify-start">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setIsLoopEnabled((prev) => !prev)}
                    aria-pressed={isLoopEnabled}
                    aria-label={isLoopEnabled ? 'リピートON' : 'リピートOFF'}
                    title={
                      isLoopEnabled
                        ? 'リピート再生 ON（このストーリーを繰り返し再生）'
                        : 'リピート再生 OFF'
                    }
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition active:scale-90 ${
                      isLoopEnabled
                        ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25'
                        : 'text-slate-400 hover:text-blue-600 hover:bg-blue-50'
                    }`}
                  >
                    <Repeat className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center space-x-5">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => handleSeekBy(-3)}
                    disabled={isPreparingAudio}
                    aria-label="3秒戻す"
                    title="3秒戻す"
                    className="relative p-2 rounded-full text-slate-600 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-40 transition active:scale-90 flex items-center justify-center"
                  >
                    <RotateCcw className="w-5 h-5" />
                    <span className="text-[8px] font-mono font-extrabold leading-none absolute mt-0.5">
                      3
                    </span>
                  </button>

                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={handleTogglePlay}
                    disabled={isPreparingAudio}
                    aria-label={isPlaying ? '一時停止' : '再生'}
                    className="w-12 h-12 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white flex items-center justify-center shadow-md shadow-blue-600/25 transition active:scale-95"
                  >
                    {isPreparingAudio ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : isPlaying ? (
                      <Pause className="w-5 h-5 fill-white" />
                    ) : (
                      <Play className="w-5 h-5 fill-white ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => handleSeekBy(3)}
                    disabled={isPreparingAudio}
                    aria-label="3秒進める"
                    title="3秒進める"
                    className="relative p-2 rounded-full text-slate-600 hover:text-blue-600 hover:bg-blue-50 disabled:opacity-40 transition active:scale-90 flex items-center justify-center"
                  >
                    <RotateCw className="w-5 h-5" />
                    <span className="text-[8px] font-mono font-extrabold leading-none absolute mt-0.5">
                      3
                    </span>
                  </button>
                </div>

                <div
                  className="w-20 flex items-center justify-end relative"
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setIsStoryMenuOpen(false);
                      setIsToolMenuOpen(false);
                      setIsRateMenuOpen((prev) => !prev);
                    }}
                    aria-label="再生速度を変更"
                    aria-expanded={isRateMenuOpen}
                    className={`flex items-center space-x-1 px-2.5 py-1.5 rounded-full text-xs font-mono font-extrabold transition active:scale-95 ${
                      isRateMenuOpen || playbackRate !== 1.0
                        ? 'bg-blue-50 text-blue-700 border border-blue-200/80'
                        : 'bg-slate-100 hover:bg-slate-200/70 text-slate-700 border border-transparent'
                    }`}
                  >
                    <span>
                      {playbackRate.toFixed(playbackRate % 1 === 0 ? 1 : 2)}x
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        isRateMenuOpen
                          ? 'rotate-180 text-blue-600'
                          : 'text-slate-400'
                      }`}
                    />
                  </button>

                  {isRateMenuOpen && (
                    <div className="absolute right-0 bottom-full mb-2.5 w-44 bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/15 p-2 z-50 animate-fade-in space-y-0.5">
                      <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        再生速度
                      </div>
                      {PLAYBACK_RATES.map((rate) => {
                        const isSelected = playbackRate === rate;
                        return (
                          <button
                            key={rate}
                            type="button"
                            onClick={() => handleChangePlaybackRate(rate)}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-2xl text-left transition ${
                              isSelected
                                ? 'bg-blue-50/90 text-blue-700 font-extrabold'
                                : 'text-slate-700 hover:bg-slate-100/80 font-semibold'
                            }`}
                          >
                            <div className="flex items-center space-x-2">
                              <span className="text-xs font-mono">
                                {rate.toFixed(rate % 1 === 0 ? 1 : 2)}x
                              </span>
                              {rate === 1.0 && (
                                <span className="text-[10px] font-medium text-slate-400">
                                  標準
                                </span>
                              )}
                            </div>
                            {isSelected && (
                              <Check className="w-4 h-4 text-blue-600 stroke-[2.5]" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

      {/* エンドレスモード：選択範囲のすぐ上に浮かぶ「AI辞書」ボタン */}
      {readingMode === 'endless' && selectionTooltip && (
        <button
          type="button"
          onPointerDown={(e) => {
            // ボタンタップ時にテキスト選択が先に解除されるのを防ぐ
            e.preventDefault();
          }}
          onClick={handleOpenDictionaryFromSelection}
          style={{
            top: `${selectionTooltip.top}px`,
            left: `${selectionTooltip.left}px`,
          }}
          className="fixed z-50 -translate-x-1/2 px-3.5 py-2 rounded-full bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold shadow-xl shadow-slate-900/25 flex items-center space-x-1.5 transition active:scale-95 animate-fade-in select-none"
        >
          <Search className="w-3.5 h-3.5" />
          <span>AI辞書</span>
        </button>
      )}

      {/* Gemini独自AI辞書ボトムシート（通常モード・エンドレスモード共通で利用可能） */}
      <DictionarySheet
        targetWord={dictTarget?.word ?? null}
        contextSentence={dictTarget?.sentence}
        settings={settings}
        decks={decks}
        cards={cards}
        onClose={() => setDictTarget(null)}
        onAddWordToDeck={onAddWordToDeck}
      />

      {/* ライティング演習シート（通常モード時のみ利用） */}
      {readingMode === 'normal' && (
        <WritingSheet
          isOpen={isWritingSheetOpen}
          story={story}
          cards={cards}
          decks={decks}
          settings={settings}
          onClose={() => setIsWritingSheetOpen(false)}
          onAddWordToDeck={onAddWordToDeck}
          onNavigateToSettings={onNavigateToSettings}
        />
      )}
    </div>
  );
};
