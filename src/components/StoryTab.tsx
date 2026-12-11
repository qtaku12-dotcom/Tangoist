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

  // WPMストップウォッチ ＆ 確認問題ステート
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [isStopwatchPaused, setIsStopwatchPaused] = useState(false);
  const [isGeneratingQuestions, setIsGeneratingQuestions] = useState(false);
  const [showWpmResultPanel, setShowWpmResultPanel] = useState(false);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<number, number>>(
    {}
  );
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const prefetchedQuizStoryIdRef = useRef<string | null>(null);

  const comprehension = useMemo(() => {
    if (!story) return null;
    return calculateStoryComprehensionRate(story);
  }, [story]);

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
    if (!story) return;

    if (!isWpmMeasuring) {
      return;
    }

    setElapsedSeconds(0);
    setIsStopwatchPaused(false);
    setShowWpmResultPanel(false);
    setSelectedAnswers({});
    setQuizSubmitted(false);

    if (
      (!story.comprehensionQuestions ||
        story.comprehensionQuestions.length === 0) &&
      prefetchedQuizStoryIdRef.current !== story.id
    ) {
      prefetchedQuizStoryIdRef.current = story.id;
      setIsGeneratingQuestions(true);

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
        })
        .finally(() => {
          setIsGeneratingQuestions(false);
        });
    }
  }, [story?.id, isWpmMeasuring]);

  // ストップウォッチのカウントアップ（AI辞書表示中・一時停止中・結果表示中は自動停止）
  useEffect(() => {
    if (
      !isWpmMeasuring ||
      isStopwatchPaused ||
      Boolean(dictTarget) ||
      showWpmResultPanel
    ) {
      return;
    }

    const timerId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        setElapsedSeconds((prev) => prev + 1);
      }
    }, 1000);

    return () => window.clearInterval(timerId);
  }, [isWpmMeasuring, isStopwatchPaused, dictTarget, showWpmResultPanel]);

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
    setShowWpmResultPanel(false);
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

  // 読み終わり（WPM確定）ボタン押下時の処理
  const handleFinishWpmReading = () => {
    if (!story) return;
    const safeSeconds = Math.max(1, elapsedSeconds);
    const totalWords =
      typeof story.totalWordCount === 'number' && story.totalWordCount > 0
        ? story.totalWordCount
        : countTotalWordsInSentences(story.sentences);

    const calculatedWpm = Math.round((totalWords / safeSeconds) * 60);

    setShowWpmResultPanel(true);
    onStoryUpdated({
      ...story,
      totalWordCount: totalWords,
      measuredWpm: calculatedWpm,
      readingSeconds: safeSeconds,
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

      {/* 上部オーバーレイコントロール */}
      <div className="absolute top-3.5 left-3.5 right-3.5 md:left-8 md:right-8 z-40 pointer-events-none flex items-center justify-between gap-2">
        {isWpmMeasuring ? (
          /* WPM測定中：サイドバーボタン・ストーリー選択・ツールボタンをすべて隠し、ストップウォッチのみ表示 */
          <div className="w-full flex justify-center pointer-events-auto">
            <div className="h-10 flex items-center space-x-3 px-4 rounded-full bg-white/95 backdrop-blur-md border border-blue-200/90 shadow-sm">
              <span
                className={`w-2 h-2 rounded-full ${
                  isStopwatchPaused ? 'bg-amber-400' : 'bg-blue-600 animate-pulse'
                }`}
              />
              <span className="text-sm font-mono font-black text-slate-900 tracking-wider">
                {formatTime(elapsedSeconds)}
              </span>
              <button
                type="button"
                onClick={() => setIsStopwatchPaused((prev) => !prev)}
                className="text-[11px] font-bold text-blue-700 hover:bg-blue-100/80 px-2.5 py-0.5 rounded-full bg-blue-50 transition"
              >
                {isStopwatchPaused ? '再開' : '一時停止'}
              </button>
            </div>
          </div>
        ) : (
          <>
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
                <span className="truncate max-w-[140px] sm:max-w-[300px]">
                  {story ? story.titleEn : 'ストーリーを選択'}
                </span>
                {story?.measuredWpm && (
                  <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 flex-shrink-0">
                    {story.measuredWpm} WPM
                  </span>
                )}
                {comprehension && (
                  <span
                    title={`未知語 ${comprehension.unknownCount} / ${comprehension.totalUnique}語`}
                    className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${
                      comprehension.rate >= 95
                        ? 'bg-emerald-50 text-emerald-700'
                        : comprehension.rate >= 85
                        ? 'bg-blue-50 text-blue-700'
                        : 'bg-amber-50 text-amber-700'
                    }`}
                  >
                    {comprehension.rate}%
                  </span>
                )}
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
                          const itemComp = calculateStoryComprehensionRate(s);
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
                                  <div className="flex items-center justify-between gap-1.5">
                                    <span className="text-[13px] font-bold text-slate-900 truncate">
                                      {s.titleEn}
                                    </span>
                                    <div className="flex items-center space-x-1 flex-shrink-0">
                                      {s.measuredWpm && (
                                        <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                                          {s.measuredWpm}WPM
                                        </span>
                                      )}
                                      <span
                                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                                          itemComp.rate >= 95
                                            ? 'bg-emerald-50 text-emerald-700'
                                            : itemComp.rate >= 85
                                            ? 'bg-blue-50 text-blue-700'
                                            : 'bg-amber-50 text-amber-700'
                                        }`}
                                      >
                                        {itemComp.rate}%
                                      </span>
                                    </div>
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

                    {/* 1. 翻訳（オンデマンド生成） */}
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

                    {/* 2. SVOC（オンデマンド生成） */}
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

                    {/* 3. リスニング（再生時に都度生成） */}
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

                    {/* 4. ライティング */}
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
          </>
        )}
      </div>

      {/* メインスクロール領域 */}
      <main
        className={`flex-1 overflow-y-auto bg-white px-5 sm:px-10 pt-18 md:pt-20 ${
          showAudioPlayer && !showSvoc ? 'pb-40' : 'pb-16'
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
              <button
                type="button"
                onClick={onNavigateToCreateStory}
                className="px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center space-x-2 transition active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>新規作成でストーリーを作成</span>
              </button>
            </div>
          ) : (
            <article className="space-y-6">
              {showTranslation && story.titleJa && (
                <p className="text-xs sm:text-sm font-bold text-slate-500 pb-3 border-b border-slate-200/70">
                  {story.titleJa}
                </p>
              )}

              {isTranslating && (
                <div className="flex items-center space-x-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs font-bold text-slate-600">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                  <span>日本語訳を生成しています...</span>
                </div>
              )}

              {isAnalyzingSvoc && (
                <div className="flex items-center space-x-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs font-bold text-slate-600">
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
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-[11px] font-bold">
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

              {/* WPM測定中の記事末尾「読み終わり」ボタン */}
              {isWpmMeasuring && (
                <div className="pt-8 pb-4 flex flex-col items-center">
                  <button
                    type="button"
                    onClick={handleFinishWpmReading}
                    className="px-8 py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-sm shadow-lg shadow-blue-600/25 flex items-center space-x-2 transition active:scale-95"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>読み終わり（WPMを確定）</span>
                  </button>
                </div>
              )}

              {/* WPM測定完了直後の結果＆理解度確認問題 */}
              {showWpmResultPanel && story.measuredWpm && (
                <section className="mt-6 bg-slate-50 border border-blue-200/80 rounded-3xl p-5 sm:p-6 space-y-5 animate-fade-in">
                  <div className="flex items-center justify-between border-b border-slate-200/80 pb-4">
                    <div>
                      <span className="text-[11px] font-bold text-blue-700 bg-blue-100/80 px-2.5 py-0.5 rounded-full">
                        WPM 測定完了
                      </span>
                      <div className="flex items-baseline space-x-2 mt-1.5">
                        <span className="text-3xl sm:text-4xl font-black font-mono text-slate-900">
                          {story.measuredWpm}
                        </span>
                        <span className="text-sm font-bold text-slate-500">
                          WPM
                        </span>
                        {story.readingSeconds && (
                          <span className="text-xs font-mono text-slate-400 ml-1">
                            ({formatTime(story.readingSeconds)})
                          </span>
                        )}
                      </div>
                    </div>

                    {comprehension && (
                      <div className="text-right">
                        <span className="text-[11px] font-bold text-slate-400 block">
                          語彙カバー率（理解率）
                        </span>
                        <span
                          className={`text-xl font-black font-mono ${
                            comprehension.rate >= 96
                              ? 'text-emerald-600'
                              : comprehension.rate >= 95
                              ? 'text-blue-600'
                              : 'text-amber-600'
                          }`}
                        >
                          {comprehension.rate}%
                        </span>
                      </div>
                    )}
                  </div>

                  {isGeneratingQuestions ? (
                    <div className="py-4 flex items-center justify-center space-x-2 text-xs font-bold text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                      <span>理解度チェック問題を準備しています...</span>
                    </div>
                  ) : (
                    story.comprehensionQuestions &&
                    story.comprehensionQuestions.length > 0 && (
                      <div className="space-y-4">
                        <h4 className="text-xs font-extrabold text-slate-800">
                          内容理解チェック（全{story.comprehensionQuestions.length}問）
                        </h4>

                        {story.comprehensionQuestions.map((q, qIdx) => (
                          <div
                            key={qIdx}
                            className="bg-white border border-slate-200/80 rounded-2xl p-4 space-y-2.5"
                          >
                            <p className="text-xs sm:text-sm font-bold text-slate-900">
                              Q{qIdx + 1}. {q.questionJa}
                            </p>
                            <div className="space-y-1.5">
                              {q.options.map((opt, optIdx) => {
                                const isPicked = selectedAnswers[qIdx] === optIdx;
                                const isCorrect = q.correctIndex === optIdx;

                                let btnClass =
                                  'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-800';
                                if (quizSubmitted) {
                                  if (isCorrect) {
                                    btnClass =
                                      'bg-emerald-50 border-emerald-400 text-emerald-900 font-bold';
                                  } else if (isPicked) {
                                    btnClass =
                                      'bg-rose-50 border-rose-300 text-rose-800 line-through';
                                  }
                                } else if (isPicked) {
                                  btnClass =
                                    'bg-blue-50 border-blue-500 text-blue-900 font-bold';
                                }

                                return (
                                  <button
                                    key={optIdx}
                                    type="button"
                                    disabled={quizSubmitted}
                                    onClick={() =>
                                      setSelectedAnswers((prev) => ({
                                        ...prev,
                                        [qIdx]: optIdx,
                                      }))
                                    }
                                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs transition ${btnClass}`}
                                  >
                                    {opt}
                                  </button>
                                );
                              })}
                            </div>
                            {quizSubmitted && q.explanationJa && (
                              <p className="text-[11px] text-slate-500 pt-1.5 border-t border-slate-100">
                                {q.explanationJa}
                              </p>
                            )}
                          </div>
                        ))}

                        {!quizSubmitted ? (
                          <button
                            type="button"
                            disabled={
                              Object.keys(selectedAnswers).length <
                              story.comprehensionQuestions.length
                            }
                            onClick={() => setQuizSubmitted(true)}
                            className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition"
                          >
                            答え合わせをする
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowWpmResultPanel(false)}
                            className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition"
                          >
                            閉じる（ツールメニューで精読する）
                          </button>
                        )}
                      </div>
                    )
                  )}
                </section>
              )}
            </article>
          )}
        </div>
      </main>

      {/* ボトムシート型オーディオプレーヤー（下にスワイプでフェードアウト） */}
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
            {/* ボトムシート上部ドラッグハンドル */}
            <div
              className="flex justify-center pt-0.5 pb-1 cursor-grab active:cursor-grabbing"
              title="下にスワイプして閉じる"
            >
              <div className="w-10 h-1 rounded-full bg-slate-200" />
            </div>

            {/* 進捗バー（青） */}
            {isPreparingAudio ? (
              <div className="flex items-center justify-center space-x-2 text-xs font-bold text-blue-600 py-0.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>音声を生成しています...</span>
              </div>
            ) : (
              <div className="flex items-center space-x-2.5 text-[11px] font-mono text-slate-400">
                <span className="w-9 text-right flex-shrink-0">
                  {formatTime(currentTime)}
                </span>
                <div className="flex-1 h-1.5 bg-blue-100/80 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 rounded-full transition-all duration-100"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <span className="w-9 flex-shrink-0">
                  {formatTime(effectiveDuration)}
                </span>
              </div>
            )}

            {/* コントロール行 */}
            <div className="flex items-center justify-between pt-0.5">
              {/* 左端：開いているストーリーのみリピートボタン（青） */}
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

              {/* 中央：3秒戻し ・ 再生/一時停止（青） ・ 3秒進める */}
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

              {/* 右端：倍速ポップオーバーメニュー */}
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

