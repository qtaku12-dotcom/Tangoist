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
  translateStorySentences,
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

const LONG_PRESS_DELAY_MS = 400;
const PLAYBACK_RATES = [0.75, 1.0, 1.25, 1.5, 2.0] as const;
const OPTION_LABELS = ['A', 'B', 'C', 'D'] as const;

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

  // 外部（新規作成やライブラリ）から特定のストーリー指定で遷移してきた場合
  useEffect(() => {
    if (initialStoryId) {
      setSelectedStoryId(initialStoryId);
    }
  }, [initialStoryId]);

  const story = useMemo(() => {
    if (stories.length === 0) return null;
    return stories.find((s) => s.id === selectedStoryId) || stories[0];
  }, [stories, selectedStoryId]);

  // WPM測定中かどうか
  const isWpmMeasuring = Boolean(story?.wpmMode && !story?.measuredWpm);

  // WPMストップウォッチ＆問題モードステート
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isStopwatchPaused, setIsStopwatchPaused] = useState(false);
  const [isWpmQuizMode, setIsWpmQuizMode] = useState(false);
  const [isLoadingQuiz, setIsLoadingQuiz] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
  const [isQuizSubmitted, setIsQuizSubmitted] = useState(false);
  const prefetchedQuizStoryIdRef = useRef<string | null>(null);

  // 既存ストーリーで総語数・ユニーク数・理解率が未計算の場合、自動で算出して保存
  useEffect(() => {
    if (!story) return;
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
  }, [story, onStoryUpdated]);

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

  // 学習ツール表示ステート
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
    if (activeWordIdx >= 0 && isPlaying) {
      const el = wordRefs.current[activeWordIdx];
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeWordIdx, isPlaying]);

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

  // 停止中に「ホームへ戻る」または不合格時にWPMを記録せず通常画面へ戻る処理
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
    if (!story || !showAudioPlayer || showSvoc) return;
    const timing = wordTimeline[token.globalWordIdx];
    const targetSec = timing ? timing.start : 0;
    await loadAndPlayAudio(targetSec, token.sentenceIdx);
  };

  // 長押しでAI辞書を起動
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

      // 一回限り減点記録（未記録の単語のみ追加し、総語数・ユニーク数・理解率を保存）
      if (story) {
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

  // 本文モザイク（ぼかし）判定：WPM測定中に停止ボタンを押した瞬間オンにする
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

  const quizScore = useMemo(() => {
    if (!isQuizSubmitted || quizQuestions.length === 0) return 0;
    return quizQuestions.reduce((acc: number, q: any, idx: number) => {
      const correctIndex =
        typeof q.correctIndex === 'number'
          ? q.correctIndex
          : typeof q.answerIndex === 'number'
          ? q.answerIndex
          : 0;
      return acc + (quizAnswers[idx] === correctIndex ? 1 : 0);
    }, 0);
  }, [isQuizSubmitted, quizQuestions, quizAnswers]);

  return (
    <div className="h-[100dvh] flex flex-col bg-white select-none overflow-hidden relative">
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
          {/* 左側：サイドバー開閉 ＆ ストーリー選択ドロップダウン */}
          <div className="pointer-events-auto flex items-center space-x-2 min-w-0 relative">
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
              <BookOpen className="w-4 h-4 text-slate-700 flex-shrink-0" />
              <span className="truncate max-w-[190px] sm:max-w-[340px]">
                {story ? story.titleEn : 'ストーリー'}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                  isStoryMenuOpen ? 'rotate-180 text-slate-700' : ''
                }`}
              />
            </button>

            {isStoryMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-[300px] sm:w-[360px] bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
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
                  <div className="max-h-60 overflow-y-auto space-y-0.5">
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
                ) : (
                  <div className="px-3 py-3 text-center text-xs text-slate-400">
                    ストーリーがありません
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 右側：ツールアイコン */}
          {story && (
            <div className="pointer-events-auto relative flex-shrink-0">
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
                <Wrench className="w-4 h-4" />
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
          (isWpmMeasuring && !isWpmQuizMode) || (showAudioPlayer && !showSvoc)
            ? 'pb-40'
            : 'pb-8'
        }`}
      >
        <div className="w-full max-w-4xl mx-auto">
          {!story ? (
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
            /* WPM問題モード画面（フラットレイアウト・本文へ戻り不可・マークシート式） */
            <section className="pb-4 animate-fade-in">
              {isLoadingQuiz ? (
                <div className="py-20 flex flex-col items-center justify-center space-y-3 text-slate-500">
                  <Loader2 className="w-7 h-7 animate-spin text-blue-600" />
                  <p className="text-xs font-bold">
                    確認問題を生成しています...
                  </p>
                </div>
              ) : quizQuestions.length > 0 ? (
                <div>
                  <div className="divide-y divide-slate-200/80">
                    {quizQuestions.map((q: any, qIdx: number) => {
                      const options: string[] = q.options || q.choices || [];
                      const correctIndex: number =
                        typeof q.correctIndex === 'number'
                          ? q.correctIndex
                          : typeof q.answerIndex === 'number'
                          ? q.answerIndex
                          : 0;
                      const selected = quizAnswers[qIdx];
                      const questionText =
                        q.questionEn || q.question || q.questionJa || '';
                      const explanationText =
                        q.explanationJa || q.explanation || '';

                      return (
                        <div
                          key={qIdx}
                          className={
                            qIdx === 0 ? 'pb-8 space-y-4' : 'py-8 space-y-4'
                          }
                        >
                          <p className="text-base sm:text-lg font-extrabold text-slate-900 leading-relaxed">
                            <span className="text-blue-600 font-mono mr-2">
                              Q{qIdx + 1}.
                            </span>
                            {questionText}
                          </p>

                          <div className="space-y-2.5">
                            {options.map((opt, optIdx) => {
                              const isPicked = selected === optIdx;
                              const isCorrect = optIdx === correctIndex;

                              let cardStyle =
                                'bg-slate-100 border-transparent text-slate-800 hover:bg-slate-200/70';
                              let circleBorderStyle =
                                'border-slate-400 bg-white';
                              let circleFillStyle = '';

                              if (isQuizSubmitted) {
                                if (isCorrect) {
                                  cardStyle =
                                    'bg-slate-100 border-emerald-500 text-slate-900 font-bold';
                                  circleBorderStyle =
                                    'border-emerald-500 bg-white';
                                  circleFillStyle = 'bg-emerald-500';
                                } else if (isPicked && !isCorrect) {
                                  cardStyle =
                                    'bg-slate-100 border-rose-400 text-slate-700';
                                  circleBorderStyle =
                                    'border-rose-500 bg-white';
                                  circleFillStyle = 'bg-rose-500';
                                }
                              } else if (isPicked) {
                                cardStyle =
                                  'bg-slate-200/80 border-slate-300 text-slate-900 font-semibold';
                                circleBorderStyle =
                                  'border-emerald-600 bg-white';
                                circleFillStyle = 'bg-emerald-500';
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
                                  className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm sm:text-[15px] leading-relaxed transition flex items-start space-x-3.5 ${cardStyle}`}
                                >
                                  <span className="flex flex-col items-center justify-start pt-0.5 flex-shrink-0 w-6">
                                    <span className="text-[11px] font-mono font-extrabold text-slate-500 leading-none mb-1.5">
                                      {OPTION_LABELS[optIdx] ?? optIdx + 1}
                                    </span>
                                    <span
                                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-colors ${circleBorderStyle}`}
                                    >
                                      {circleFillStyle && (
                                        <span
                                          className={`w-2.5 h-2.5 rounded-full ${circleFillStyle}`}
                                        />
                                      )}
                                    </span>
                                  </span>

                                  <span className="pt-0.5">{opt}</span>
                                </button>
                              );
                            })}
                          </div>

                          {isQuizSubmitted && explanationText && (
                            <p className="text-xs sm:text-sm text-slate-600 pl-3.5 border-l-2 border-slate-300 leading-relaxed">
                              {explanationText}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-6 border-t border-slate-200/80 flex flex-col items-center space-y-3">
                    {isQuizSubmitted && (
                      <div className="text-center space-y-1">
                        <p className="text-sm font-extrabold text-slate-800">
                          正答数: {quizScore} / {quizQuestions.length}
                        </p>
                        {quizScore < Math.min(3, quizQuestions.length) && (
                          <p className="text-xs font-bold text-rose-600">
                            3問以上正解していないため、今回のWPMは記録されません
                          </p>
                        )}
                      </div>
                    )}

                    {!isQuizSubmitted ? (
                      <button
                        type="button"
                        onClick={() => setIsQuizSubmitted(true)}
                        className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold transition active:scale-95"
                      >
                        回答を採点する
                      </button>
                    ) : quizScore >= Math.min(3, quizQuestions.length) ? (
                      <button
                        type="button"
                        onClick={handleFinishWpmReading}
                        className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold shadow-lg shadow-blue-600/25 flex items-center justify-center space-x-2 transition active:scale-95"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>WPMを記録して完了（{previewWpm} WPM）</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCancelWpmMode}
                        className="w-full sm:w-auto px-8 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold flex items-center justify-center space-x-2 transition active:scale-95"
                      >
                        <span>WPMを記録せずに終了</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-12 text-center space-y-4">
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
          )}
        </div>
      </main>

      {/* WPM測定中：下部オーバーレイコントロール */}
      {story && isWpmMeasuring && !isWpmQuizMode && (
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

      {/* ボトムシート型オーディオプレーヤー */}
      {story && !isWpmMeasuring && showAudioPlayer && !showSvoc && (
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

      {/* Gemini独自AI辞書ボトムシート */}
      <DictionarySheet
        targetWord={dictTarget?.word ?? null}
        contextSentence={dictTarget?.sentence}
        settings={settings}
        decks={decks}
        cards={cards}
        onClose={() => setDictTarget(null)}
        onAddWordToDeck={onAddWordToDeck}
      />

      {/* ライティング演習シート */}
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
    </div>
  );
};