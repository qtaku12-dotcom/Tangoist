import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Languages,
  Loader2,
  BookOpen,
  ChevronDown,
  Check,
  Plus,
  Menu,
} from 'lucide-react';
import type {
  AppSettings,
  Deck,
  Flashcard,
  GeneratedStory,
  WordTiming,
} from '../types';
import { getOrUploadStoryAudio } from '../services/ttsService';
import { DictionarySheet } from './DictionarySheet';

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
}) => {
  const [isStoryMenuOpen, setIsStoryMenuOpen] = useState(false);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    () => initialStoryId ?? stories[0]?.id ?? null
  );

  // 辞書ポップアップ用ステート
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

  const [showTranslation, setShowTranslation] = useState(false);
  const [isPreparingAudio, setIsPreparingAudio] = useState(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeWordIdx, setActiveWordIdx] = useState<number>(-1);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedAudioStoryIdRef = useRef<string | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const webSpeechCancelRef = useRef<boolean>(false);
  const rafIdRef = useRef<number | null>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);

  // 長押し判定用Ref
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef<boolean>(false);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const closeMenu = useCallback(() => {
    setIsStoryMenuOpen(false);
  }, []);

  const { tokensBySentence, allTokens } = useMemo(() => {
    if (!story) return { tokensBySentence: [] as TokenWord[][], allTokens: [] as TokenWord[] };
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

    if (
      story.wordTimings &&
      story.wordTimings.length === allTokens.length
    ) {
      return story.wordTimings;
    }

    const totalChars =
      story.sentences.reduce((sum, s) => sum + s.en.length, 0) || 1;
    const totalSec =
      duration > 0 ? duration : totalChars / (13 * (settings.speechRate || 1.0));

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
  }, [story, allTokens, duration, settings.speechRate]);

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

  useEffect(() => {
    stopAllPlayback(true);
    audioRef.current = null;
    loadedAudioStoryIdRef.current = null;
    setDuration(0);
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
      if (!story || typeof window === 'undefined' || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      webSpeechCancelRef.current = false;
      isPlayingRef.current = true;
      setIsPlaying(true);

      const speakSentence = (sIdx: number) => {
        if (webSpeechCancelRef.current || !isPlayingRef.current) return;
        if (sIdx >= story.sentences.length) {
          stopAllPlayback(true);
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
        uttr.rate = settings.speechRate || 1.0;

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
    [story, tokensBySentence, wordTimeline, settings.speechRate, stopAllPlayback]
  );

  const loadAndPlayAudio = useCallback(
    async (startSec?: number, explicitSentenceIdx?: number) => {
      if (!story) return;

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
        audioRef.current.playbackRate = settings.speechRate || 1.0;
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
        audio.playbackRate = settings.speechRate || 1.0;

        audio.onloadedmetadata = () => {
          if (audio.duration && isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
          if (typeof startSec === 'number') {
            audio.currentTime = startSec;
          }
        };

        audio.onended = () => {
          stopAllPlayback(true);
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
            '音声の再生に失敗しました。作成時に指定したTTSのAPIキーを設定画面で確認してください。'
        );
      } finally {
        setIsPreparingAudio(false);
      }
    },
    [
      story,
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
    if (!story) return;
    if (isPlaying) {
      stopAllPlayback(false);
      return;
    }
    await loadAndPlayAudio();
  };

  const handleSeekBy = (deltaSec: number) => {
    if (!story) return;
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

  // 通常タップ：その単語の開始位置から音声再生
  const handleWordClick = async (token: TokenWord) => {
    if (!story) return;
    const timing = wordTimeline[token.globalWordIdx];
    const targetSec = timing ? timing.start : 0;
    await loadAndPlayAudio(targetSec, token.sentenceIdx);
  };

  // 長押し開始：400msホールドしたらAI辞書を開く
  const handleWordPointerDown = (e: React.PointerEvent, token: TokenWord) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    clearLongPressTimer();
    longPressTriggeredRef.current = false;
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      longPressTimerRef.current = null;
      const sentenceText = story?.sentences[token.sentenceIdx]?.en || '';
      setDictTarget({ word: token.text, sentence: sentenceText });
    }, LONG_PRESS_DELAY_MS);
  };

  // 指やカーソルが一定以上動いたら（スクロール等）長押しキャンセル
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
      const clean = wordText.replace(/^[^A-Za-z']+|[^A-Za-z']+$/g, '').toLowerCase();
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
    return tokens.map((token, idx) => {
      const isHighlighted = token.globalWordIdx === activeWordIdx;
      const isVocab = isTargetVocabWord(token.text);

      return (
        <React.Fragment key={token.globalWordIdx}>
          <span
            ref={(el) => {
              wordRefs.current[token.globalWordIdx] = el;
            }}
            onPointerDown={(e) => handleWordPointerDown(e, token)}
            onPointerMove={handleWordPointerMove}
            onPointerUp={handleWordPointerUpOrCancel}
            onPointerCancel={handleWordPointerUpOrCancel}
            onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              // 長押しで辞書が開いた直後は音声再生をスキップ
              if (longPressTriggeredRef.current) {
                longPressTriggeredRef.current = false;
                return;
              }
              handleWordClick(token);
            }}
            title="タップでここから再生 / 長押しでAI辞書"
            className={`inline rounded-md px-0.5 -mx-0.5 transition-colors duration-75 cursor-pointer select-none ${
              isHighlighted
                ? 'bg-amber-200 text-slate-950 font-semibold'
                : 'hover:bg-slate-200/70'
            } ${
              isVocab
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

  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, (currentTime / effectiveDuration) * 100)
      : 0;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-slate-50 relative">
      {isStoryMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={closeMenu}
        />
      )}

      <header className="sticky top-0 z-40 bg-slate-50/90 backdrop-blur-md px-4 sm:px-8 pt-3 pb-2.5 border-b border-slate-200/60">
        <div className="max-w-4xl mx-auto w-full flex items-center justify-between gap-2 relative">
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

            <button
              type="button"
              onClick={() => setIsStoryMenuOpen((prev) => !prev)}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-sm sm:text-base font-extrabold transition-all active:scale-[0.98] min-w-0 ${
                isStoryMenuOpen
                  ? 'bg-slate-200/80 text-slate-900'
                  : 'hover:bg-slate-200/60 text-slate-900'
              }`}
            >
              <span className="truncate max-w-[200px] sm:max-w-[440px]">
                {story ? story.titleEn : 'ストーリーを選択'}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                  isStoryMenuOpen ? 'rotate-180 text-slate-700' : ''
                }`}
              />
            </button>
          </div>

          {story && (
            <button
              type="button"
              onClick={() => setShowTranslation((prev) => !prev)}
              aria-pressed={showTranslation}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition flex-shrink-0 active:scale-95 ${
                showTranslation
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-slate-200/70 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>日本語訳</span>
            </button>
          )}

          {isStoryMenuOpen && (
            <div className="absolute left-0 sm:left-4 top-full mt-1.5 w-[320px] sm:w-[360px] bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
              {stories.length > 0 && (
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
                              closeMenu();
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
                              <div className="text-[11px] text-slate-500 truncate">
                                {s.titleJa}
                              </div>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-5 sm:px-10 pt-5 pb-36">
        {!story ? (
          <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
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
          <article className="space-y-8">
            {showTranslation && (
              <p className="text-xs sm:text-sm font-bold text-slate-500 pb-3 border-b border-slate-200/70">
                {story.titleJa}
              </p>
            )}

            {showTranslation ? (
              <div className="space-y-4">
                {story.sentences.map((sentence, idx) => (
                  <div
                    key={idx}
                    className="rounded-2xl px-3 py-2 -mx-3 transition-colors"
                  >
                    <p className="text-base sm:text-lg leading-relaxed font-medium text-slate-800">
                      {renderSentenceWords(idx)}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed select-text">
                      {sentence.ja}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-base sm:text-lg leading-[1.9] font-medium text-slate-800">
                {story.sentences.map((_, idx) => (
                  <React.Fragment key={idx}>
                    {renderSentenceWords(idx)}
                    {idx < story.sentences.length - 1 ? ' ' : ''}
                  </React.Fragment>
                ))}
              </p>
            )}

            {story.usedTerms.length > 0 && (
              <div className="pt-6 border-t border-slate-200/80 space-y-2.5">
                <div className="text-[11px] font-bold text-slate-400">
                  使用された単語（タップで辞書表示）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {story.usedTerms.map((term, idx) => (
                    <button
                      key={`${term}-${idx}`}
                      type="button"
                      onClick={() => setDictTarget({ word: term, sentence: '' })}
                      className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/70 transition"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </article>
        )}
      </main>

      {story && (
        <div className="fixed bottom-4 left-4 right-4 md:left-80 md:right-8 z-30 pointer-events-none">
          <div className="pointer-events-auto max-w-xl mx-auto bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-3xl shadow-xl shadow-slate-900/10 px-5 py-3.5">
            <div className="mb-2.5">
              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all duration-100"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="flex justify-between text-[10px] font-mono font-bold text-slate-400 mt-1">
                <span>{formatTime(currentTime)}</span>
                <span>{formatTime(effectiveDuration)}</span>
              </div>
            </div>

            <div className="flex items-center justify-center space-x-6">
              <button
                type="button"
                onClick={() => handleSeekBy(-10)}
                className="flex items-center space-x-1 px-3 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition active:scale-95"
                aria-label="戻す"
              >
                <RotateCcw className="w-4 h-4" />
                <span className="text-xs font-mono font-bold">-10s</span>
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                disabled={isPreparingAudio}
                className="w-12 h-12 rounded-full bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white flex items-center justify-center shadow-md shadow-blue-600/25 transition active:scale-95"
                aria-label={isPlaying ? '一時停止' : '再生'}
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
                onClick={() => handleSeekBy(10)}
                className="flex items-center space-x-1 px-3 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition active:scale-95"
                aria-label="進める"
              >
                <span className="text-xs font-mono font-bold">+10s</span>
                <RotateCw className="w-4 h-4" />
              </button>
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
    </div>
  );
};


