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
  X,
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
  onStoryUpdated: (story: GeneratedStory) => void;
  onStoryDeleted: (storyId: string) => void;
  onAddWordToDeck: (term: string, definition: string, deckId?: string) => void;
  onOpenSidebar: () => void;
  onNavigateToCreateStory: () => void;
  onNavigateToSettings: () => void;
  onNavigateToHome?: () => void;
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
  onStoryUpdated,
  onAddWordToDeck,
  onOpenSidebar,
  onNavigateToCreateStory,
  onNavigateToSettings,
  onNavigateToHome,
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

  useEffect(() => {
    if (initialStoryId) {
      setSelectedStoryId(initialStoryId);
    }
  }, [initialStoryId]);

  const story = useMemo(() => {
    if (stories.length === 0) return null;
    return stories.find((s) => s.id === selectedStoryId) || stories[0];
  }, [stories, selectedStoryId]);

  // WPM測定中かどうか（WPMモードがオン かつ まだ計測値が確定していない状態）
  const isWpmMeasuring = Boolean(story?.wpmMode && !story?.measuredWpm);

  // WPMタイマー・停止・問題モードステート
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isStopwatchPaused, setIsStopwatchPaused] = useState(false);
  const [isQuizModalOpen, setIsQuizModalOpen] = useState(false);
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
  const [quizAnswers, setQuizAnswers] = useState<Record<number, number>>({});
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

  // WPM測定対象ストーリーを開いたら、タイマー初期化＆裏側で確認問題を事前生成
  useEffect(() => {
    if (!story || !isWpmMeasuring) return;

    setElapsedSeconds(0);
    setIsStopwatchPaused(false);
    setIsQuizModalOpen(false);
    setQuizAnswers({});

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

  // バックグラウンド経過時間カウント（再生中のみ加算。AI辞書・一時停止・問題モーダル表示中は停止）
  useEffect(() => {
    if (
      !isWpmMeasuring ||
      isStopwatchPaused ||
      isQuizModalOpen ||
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
  }, [isWpmMeasuring, isStopwatchPaused, isQuizModalOpen, dictTarget]);

  // 初期状態はすべて false（＝読書のみモード）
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
    setShowTranslation(false);
    setShowSvoc(false);
    setShowAudioPlayer(false);
    setPlayerDragY(0);
    setIsPlayerClosing(false);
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

  // 問題モードを開く（WPMを確定して確認問題モーダルを表示）
  const handleOpenQuizMode = async () => {
    if (!story) return;
    setIsStopwatchPaused(true);

    const safeSeconds = Math.max(1, elapsedSeconds);
    const totalWords =
      typeof story.totalWordCount === 'number' && story.totalWordCount > 0
        ? story.totalWordCount
        : countTotalWordsInSentences(story.sentences);
    const calculatedWpm = Math.round((totalWords / safeSeconds) * 60);

    // まだWPMが確定していない場合は確定値を保存
    let latestStory = story;
    if (!story.measuredWpm) {
      latestStory = {
        ...story,
        totalWordCount: totalWords,
        measuredWpm: calculatedWpm,
        readingSeconds: safeSeconds,
      };
      onStoryUpdated(latestStory);
    }

    setIsQuizModalOpen(true);

    // 確認問題が未生成の場合はその場で生成
    if (
      (!latestStory.comprehensionQuestions ||
        latestStory.comprehensionQuestions.length === 0) &&
      !isGeneratingQuiz
    ) {
      setIsGeneratingQuiz(true);
      try {
        const questions = await generateStoryComprehensionQuestions(
          latestStory.titleEn,
          latestStory.sentences,
          latestStory.model,
          settings
        );
        if (questions.length > 0) {
          onStoryUpdated({
            ...latestStory,
            comprehensionQuestions: questions,
          });
        }
      } catch (err: any) {
        alert(err?.message || '確認問題の生成に失敗しました。');
      } finally {
        setIsGeneratingQuiz(false);
      }
    }
  };

  // 停止ボタン押下時にWPMモードを解除してホームへ戻る
  const handleExitWpmToHome = () => {
    if (story && story.wpmMode) {
      onStoryUpdated({
        ...story,
        wpmMode: false,
      });
    }
    setIsStopwatchPaused(false);
    setIsQuizModalOpen(false);
    onNavigateToHome?.();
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
    setPlayerDragY(dy > 0 ? dy : dy * 0.15);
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

  const handleWordPointerDown = (
    e: React.PointerEvent,
    wordText: string,
    sentenceText: string
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (isWpmMeasuring && isStopwatchPaused) return;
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

  const renderSentenceWords = (sentenceIdx: number) => {
    const tokens = tokensBySentence[sentenceIdx] || [];
    const sentenceText = story?.sentences[sentenceIdx]?.en || '';

    return tokens.map((token, idx) => {
      const isHighlighted =
        showAudioPlayer && token.globalWordIdx === activeWordIdx;
      // WPM測定中はターゲット単語の青下線を非表示にする
      const showVocabUnderline = !isWpmMeasuring && isTargetVocabWord(token.text);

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
        const isVocab = !isWpmMeasuring && isTargetVocabWord(seg);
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

  const sheetOpacity = isPlayerClosing
    ? 0
    : Math.max(0.25, 1 - Math.max(0, playerDragY) / 170);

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
        className="pointer-events-none absolute top-0 left-0 right-0 h-24 bg-gradient-to-b from-white via-white/85 to-transparent z-20"
      />

      {/* 上部オーバーレイコントロール（WPM測定中はすべて非表示） */}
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
              <span className="truncate max-w-[180px] sm:max-w-[340px]">
                {story ? story.titleEn : 'ストーリーを選択'}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                  isStoryMenuOpen ? 'rotate-180 text-slate-700' : ''
                }`}
              />
            </button>

            {isStoryMenuOpen && (
              <div className="absolute left-0 top-full mt-2 w-[300px] sm:w-[360px] bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
                {stories.length > 0 ? (
                  <>
                    <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      ストーリー
                    </div>
                    <div className="max-h-64 overflow-y-auto space-y-0.5">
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
                              className="flex-1 flex items-start space-x-2.5 px-3 py-2.5 text-left min-w-0"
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
                  <div className="px-3 py-4 text-center text-xs text-slate-400">
                    ストーリーがありません
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 右側：ツールアイコン ＆ 縦並びドロップダウンメニュー */}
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
                  isToolMenuOpen ||
                  showTranslation ||
                  showSvoc ||
                  showAudioPlayer ||
                  isWritingSheetOpen
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white/95 border-slate-200/80 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Wrench className="w-4 h-4" />
              </button>

              {isToolMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-48 bg-white border border-slate-200/80 rounded-2xl shadow-xl shadow-slate-900/12 p-1.5 z-50 animate-fade-in space-y-1">
                  {/* 1. 翻訳 */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolMenuOpen(false);
                      handleToggleTranslation();
                    }}
                    disabled={isTranslating}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                      showTranslation
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span>翻訳</span>
                    {isTranslating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : showTranslation ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : null}
                  </button>

                  {/* 2. SVOC */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolMenuOpen(false);
                      handleToggleSvoc();
                    }}
                    disabled={isAnalyzingSvoc}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                      showSvoc
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span>SVOC</span>
                    {isAnalyzingSvoc ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : showSvoc ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : null}
                  </button>

                  {/* 3. 再生 */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolMenuOpen(false);
                      handleToggleAudioPlayer();
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                      showAudioPlayer
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span>再生</span>
                    {showAudioPlayer && <Check className="w-3.5 h-3.5" />}
                  </button>

                  {/* 4. ライティング */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolMenuOpen(false);
                      setIsWritingSheetOpen(true);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                      isWritingSheetOpen
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    <span>ライティング</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* メインエリア：ストーリー本文 */}
      <div
        className={`flex-1 overflow-y-auto px-5 sm:px-8 ${
          isWpmMeasuring ? 'pt-10 pb-36' : 'pt-20 pb-28'
        }`}
      >
        {!story ? (
          <div className="max-w-lg mx-auto my-auto pt-12 text-center space-y-4">
            <div className="w-16 h-16 rounded-3xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <BookOpen className="w-8 h-8" />
            </div>
            <h2 className="text-xl font-black text-slate-900">
              ストーリーがまだありません
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              「新規作成」のストーリー生成から、登録した単語を使ったオリジナルの英語ストーリーを作成できます。
            </p>
            <button
              type="button"
              onClick={onNavigateToCreateStory}
              className="inline-flex items-center space-x-2 px-6 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold shadow-md transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>ストーリーを作成する</span>
            </button>
          </div>
        ) : (
          <div className="max-w-2xl mx-auto space-y-6 relative">
            {/* 本文エリア（WPM測定中に停止ボタンを押したらモザイクをかけて文字を見えなくする） */}
            <div
              className={`space-y-6 transition-all duration-300 ${
                isWpmMeasuring && isStopwatchPaused
                  ? 'blur-md select-none pointer-events-none opacity-45'
                  : ''
              }`}
            >
              {/* タイトル */}
              <div className="space-y-1.5 border-b border-slate-100 pb-4">
                <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight leading-snug select-text">
                  {story.titleEn}
                </h1>
                {!isWpmMeasuring && showTranslation && story.titleJa && (
                  <p className="text-sm text-slate-500 font-medium select-text">
                    {story.titleJa}
                  </p>
                )}
              </div>

              {/* SVOC凡例バー */}
              {!isWpmMeasuring && showSvoc && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2 text-[11px] font-bold text-slate-700">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center space-x-1.5">
                      <span className="w-3 h-3 rounded bg-blue-200 inline-block" />
                      <span>S 主語</span>
                    </span>
                    <span className="inline-flex items-center space-x-1.5">
                      <span className="w-3 h-3 rounded bg-rose-200 inline-block" />
                      <span>V 動詞</span>
                    </span>
                    <span className="inline-flex items-center space-x-1.5">
                      <span className="w-3 h-3 rounded bg-emerald-200 inline-block" />
                      <span>O 目的語</span>
                    </span>
                    <span className="inline-flex items-center space-x-1.5">
                      <span className="w-3 h-3 rounded bg-purple-200 inline-block" />
                      <span>C 補語</span>
                    </span>
                  </div>
                  <span className="text-[10px] font-medium text-slate-400">
                    下線: 節内のSVOC
                  </span>
                </div>
              )}

              {/* 本文パラグラフ */}
              {isWpmMeasuring ? (
                <p className="text-[17px] sm:text-lg leading-[2.0] text-slate-800 font-medium tracking-normal">
                  {story.sentences.map((_, idx) => (
                    <React.Fragment key={idx}>
                      {renderSentenceWords(idx)}
                      {idx < story.sentences.length - 1 ? ' ' : ''}
                    </React.Fragment>
                  ))}
                </p>
              ) : showTranslation ? (
                <div className="space-y-4">
                  {story.sentences.map((sentence, idx) => (
                    <div
                      key={idx}
                      className="rounded-2xl p-3 -mx-3 transition hover:bg-slate-50/90"
                    >
                      <p className="text-[17px] sm:text-lg leading-[1.9] text-slate-800 font-medium">
                        {renderSentenceContent(idx)}
                      </p>
                      <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed select-text">
                        {sentence.ja ? (
                          sentence.ja
                        ) : isTranslating ? (
                          <span className="inline-flex items-center space-x-1 text-slate-400">
                            <Loader2 className="w-3 h-3 animate-spin" />
                            <span>翻訳中...</span>
                          </span>
                        ) : (
                          ''
                        )}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[17px] sm:text-lg leading-[2.0] text-slate-800 font-medium tracking-normal">
                  {story.sentences.map((_, idx) => (
                    <React.Fragment key={idx}>
                      {renderSentenceContent(idx)}
                      {idx < story.sentences.length - 1 ? ' ' : ''}
                    </React.Fragment>
                  ))}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* WPM測定中：下部オーバーレイコントロール */}
      {isWpmMeasuring && (
        <div className="pointer-events-none fixed bottom-0 left-0 right-0 md:left-80 z-30 flex flex-col items-center justify-end pb-5 pt-10 px-4 bg-gradient-to-t from-white via-white/95 to-transparent">
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2.5 bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-xl shadow-slate-900/10 rounded-full p-2">
            {/* 再生 / 停止ボタン */}
            <button
              type="button"
              onClick={() => setIsStopwatchPaused((prev) => !prev)}
              className={`h-11 px-5 rounded-full font-bold text-xs sm:text-sm flex items-center space-x-2 transition active:scale-95 ${
                isStopwatchPaused
                  ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm shadow-blue-600/20'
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
            </button>

            {/* 問題モードボタン */}
            <button
              type="button"
              onClick={handleOpenQuizMode}
              className="h-11 px-5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-900 font-bold text-xs sm:text-sm flex items-center space-x-2 transition active:scale-95"
            >
              <HelpCircle className="w-4 h-4 text-blue-600" />
              <span>問題モード</span>
            </button>

            {/* 停止ボタン押下時のみ表示：ホームへ戻る（WPMモード解除） */}
            {isStopwatchPaused && (
              <button
                type="button"
                onClick={handleExitWpmToHome}
                className="h-11 px-4 rounded-full bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 font-bold text-xs sm:text-sm flex items-center space-x-1.5 transition active:scale-95"
              >
                <Home className="w-4 h-4" />
                <span>ホームへ戻る</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* 確認問題モーダル（問題モード） */}
      {isQuizModalOpen && story && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
          onClick={() => setIsQuizModalOpen(false)}
        >
          <div
            className="w-full max-w-xl bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl max-h-[88dvh] overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-black text-slate-900">
                  理解度チェック（問題モード）
                </h3>
                {typeof story.measuredWpm === 'number' &&
                  story.measuredWpm > 0 && (
                    <p className="text-xs font-bold text-blue-600 font-mono mt-0.5">
                      計測結果: {story.measuredWpm} WPM ({formatTime(story.readingSeconds || elapsedSeconds)})
                    </p>
                  )}
              </div>
              <button
                type="button"
                onClick={() => setIsQuizModalOpen(false)}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition"
                aria-label="閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isGeneratingQuiz ? (
              <div className="py-12 flex flex-col items-center justify-center space-y-2.5 text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <span className="text-xs font-bold">
                  確認問題を作成しています...
                </span>
              </div>
            ) : !story.comprehensionQuestions ||
              story.comprehensionQuestions.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                確認問題データを取得できませんでした。
              </div>
            ) : (
              <div className="space-y-5">
                {story.comprehensionQuestions.map((q, qIdx) => {
                  const chosen = quizAnswers[qIdx];
                  const isAnswered = chosen !== undefined;

                  return (
                    <div
                      key={qIdx}
                      className="bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 space-y-3"
                    >
                      <p className="text-xs sm:text-sm font-extrabold text-slate-900 leading-relaxed">
                        Q{qIdx + 1}. {q.questionJa}
                      </p>

                      <div className="space-y-2">
                        {q.options.map((opt, optIdx) => {
                          const isSelected = chosen === optIdx;
                          const isCorrect = q.correctIndex === optIdx;

                          let btnStyle =
                            'bg-white border-slate-200 text-slate-800 hover:bg-slate-100';
                          if (isAnswered) {
                            if (isCorrect) {
                              btnStyle =
                                'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold';
                            } else if (isSelected) {
                              btnStyle =
                                'bg-rose-50 border-rose-300 text-rose-800';
                            } else {
                              btnStyle =
                                'bg-white/60 border-slate-200/70 text-slate-400';
                            }
                          }

                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() =>
                                setQuizAnswers((prev) => ({
                                  ...prev,
                                  [qIdx]: optIdx,
                                }))
                              }
                              className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs transition ${btnStyle}`}
                            >
                              {opt}
                            </button>
                          );
                        })}
                      </div>

                      {isAnswered && q.explanationJa && (
                        <p className="text-xs text-slate-600 bg-white border border-slate-200/70 rounded-xl p-3 leading-relaxed">
                          {q.explanationJa}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 下部オーバーレイ音楽プレイヤー（通常読書時） */}
      {!isWpmMeasuring && story && showAudioPlayer && (
        <div
          style={{
            transform: `translate3d(0, ${playerDragY}px, 0)`,
            opacity: sheetOpacity,
            transition: isPlayerDragging
              ? 'none'
              : 'transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease-out',
          }}
          className="fixed bottom-0 left-0 right-0 md:left-80 z-30 bg-white/95 backdrop-blur-xl border-t border-slate-200/80 shadow-[0_-8px_30px_-12px_rgba(15,23,42,0.12)] px-4 sm:px-6 pt-2 pb-5 touch-none"
        >
          {/* スワイプハンドル */}
          <div
            onPointerDown={handleSheetPointerDown}
            onPointerMove={handleSheetPointerMove}
            onPointerUp={handleSheetPointerUp}
            onPointerCancel={handleSheetPointerUp}
            className="w-full py-1.5 flex justify-center cursor-grab active:cursor-grabbing"
            title="下にスワイプして閉じる"
          >
            <div className="w-10 h-1 rounded-full bg-slate-300/90" />
          </div>

          <div className="max-w-lg mx-auto space-y-2.5 mt-0.5">
            {/* シークバー */}
            <div className="space-y-1">
              <div
                onClick={(e) => {
                  if (story.ttsProvider === 'web-speech') return;
                  if (effectiveDuration <= 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(
                    0,
                    Math.min(1, (e.clientX - rect.left) / rect.width)
                  );
                  const targetSec = ratio * effectiveDuration;
                  if (audioRef.current) {
                    audioRef.current.currentTime = targetSec;
                  }
                  setCurrentTime(targetSec);
                  setActiveWordIdx(findWordIndexAtTime(targetSec));
                }}
                className={`w-full h-1.5 bg-slate-200 rounded-full overflow-hidden relative ${
                  story.ttsProvider !== 'web-speech' ? 'cursor-pointer' : ''
                }`}
              >
                <div
                  className="bg-slate-900 h-full rounded-full transition-all duration-75"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <div className="flex justify-between items-center text-[10px] font-mono text-slate-400">
                <span>{formatTime(currentTime)}</span>
                <span>
                  {effectiveDuration > 0 ? formatTime(effectiveDuration) : '--:--'}
                </span>
              </div>
            </div>

            {/* 5ボタン構成：リピート / 3秒戻す / 再生・一時停止 / 3秒進める / 倍速 */}
            <div className="flex items-center justify-between px-2">
              <button
                type="button"
                onClick={() => setIsLoopEnabled((prev) => !prev)}
                aria-pressed={isLoopEnabled}
                title={isLoopEnabled ? 'リピート再生 ON' : 'リピート再生 OFF'}
                className={`relative w-10 h-10 rounded-full flex items-center justify-center transition active:scale-90 ${
                  isLoopEnabled
                    ? 'text-slate-900 bg-slate-200/80'
                    : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Repeat className="w-4 h-4" />
                {isLoopEnabled && (
                  <span className="absolute bottom-1.5 w-1 h-1 rounded-full bg-slate-900" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(-3)}
                title="3秒戻す"
                className="relative w-10 h-10 rounded-full flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition active:scale-90"
              >
                <RotateCcw className="w-5 h-5" />
                <span className="text-[9px] font-mono font-extrabold absolute">
                  3
                </span>
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={isPreparingAudio}
                title={isPlaying ? '一時停止' : '再生'}
                className="w-14 h-14 rounded-full bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white flex items-center justify-center shadow-lg shadow-slate-900/20 transition active:scale-95"
              >
                {isPreparingAudio ? (
                  <Loader2 className="w-6 h-6 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-6 h-6 fill-white" />
                ) : (
                  <Play className="w-6 h-6 fill-white ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(3)}
                title="3秒進める"
                className="relative w-10 h-10 rounded-full flex items-center justify-center text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition active:scale-90"
              >
                <RotateCw className="w-5 h-5" />
                <span className="text-[9px] font-mono font-extrabold absolute">
                  3
                </span>
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsRateMenuOpen((prev) => !prev)}
                  title="再生速度を変更"
                  className={`h-10 min-w-[44px] px-2.5 rounded-full flex items-center justify-center text-xs font-mono font-extrabold transition active:scale-90 ${
                    playbackRate !== 1.0
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                  }`}
                >
                  {playbackRate}x
                </button>

                {isRateMenuOpen && (
                  <div className="absolute right-0 bottom-full mb-2 w-28 bg-white border border-slate-200/90 rounded-2xl shadow-xl p-1 z-50 animate-fade-in">
                    {PLAYBACK_RATES.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => handleChangePlaybackRate(rate)}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-mono transition ${
                          playbackRate === rate
                            ? 'bg-slate-900 text-white font-bold'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{rate}x</span>
                        {playbackRate === rate && (
                          <Check className="w-3.5 h-3.5" />
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI辞書シート */}
      <DictionarySheet
        targetWord={dictTarget?.word ?? null}
        contextSentence={dictTarget?.sentence}
        settings={settings}
        decks={decks}
        cards={cards}
        onClose={() => setDictTarget(null)}
        onAddWordToDeck={onAddWordToDeck}
      />

      {/* ライティングシート */}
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

