import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Sparkles,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Languages,
  Loader2,
  BookOpen,
  Settings,
  AlertCircle,
  Trash2,
  ChevronDown,
  Check,
  Plus,
  Menu,
} from 'lucide-react';
import type {
  Deck,
  Flashcard,
  AppSettings,
  GeneratedStory,
  StoryLengthType,
  StoryModelType,
} from '../types';
import { generateStoryFromCards } from '../services/storyService';
import { getOrUploadStoryAudio } from '../services/ttsService';

interface StoryTabProps {
  decks: Deck[];
  cards: Flashcard[];
  stories: GeneratedStory[];
  settings: AppSettings;
  onStoryCreated: (story: GeneratedStory) => void;
  onStoryUpdated: (story: GeneratedStory) => void;
  onStoryDeleted: (storyId: string) => void;
  onOpenSidebar: () => void;
  onNavigateToSettings: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export const StoryTab: React.FC<StoryTabProps> = ({
  decks,
  cards,
  stories,
  settings,
  onStoryCreated,
  onStoryUpdated,
  onStoryDeleted,
  onOpenSidebar,
  onNavigateToSettings,
}) => {
  // フラッシュカード式フローティングメニュー開閉状態
  const [isStoryMenuOpen, setIsStoryMenuOpen] = useState(false);
  const [isCreateSectionOpen, setIsCreateSectionOpen] = useState(
    () => stories.length === 0
  );

  // 生成設定ステート
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');
  const [selectedModel, setSelectedModel] =
    useState<StoryModelType>('gemini-4-hydrogen');
  const [selectedLength, setSelectedLength] =
    useState<StoryLengthType>('medium');

  // 現在選択中のストーリーID
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    () => stories[0]?.id ?? null
  );

  const story = useMemo(() => {
    if (stories.length === 0) return null;
    return stories.find((s) => s.id === selectedStoryId) || stories[0];
  }, [stories, selectedStoryId]);

  const [showTranslation, setShowTranslation] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreparingAudio, setIsPreparingAudio] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 音声再生ステート
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(-1);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedAudioStoryIdRef = useRef<string | null>(null);
  const usingWebSpeechRef = useRef<boolean>(false);
  const webSpeechTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const sentenceRefs = useRef<(HTMLDivElement | null)[]>([]);

  const closeMenu = useCallback(() => {
    setIsStoryMenuOpen(false);
  }, []);

  const targetCards = useMemo(() => {
    if (selectedDeckId === 'all') return cards;
    return cards.filter((c) => c.deckId === selectedDeckId);
  }, [cards, selectedDeckId]);

  const sentenceTimeline = useMemo(() => {
    if (!story || story.sentences.length === 0) return [];
    const totalChars =
      story.sentences.reduce((sum, s) => sum + s.en.length, 0) || 1;
    const totalSec =
      duration > 0 ? duration : totalChars / (13 * (settings.speechRate || 1.0));

    let acc = 0;
    return story.sentences.map((s) => {
      const ratio = s.en.length / totalChars;
      const segDuration = ratio * totalSec;
      const start = acc;
      const end = acc + segDuration;
      acc = end;
      return { start, end };
    });
  }, [story, duration, settings.speechRate]);

  const effectiveDuration = useMemo(() => {
    if (duration > 0) return duration;
    if (sentenceTimeline.length > 0) {
      return sentenceTimeline[sentenceTimeline.length - 1].end;
    }
    return 0;
  }, [duration, sentenceTimeline]);

  const stopAllPlayback = useCallback((resetPosition = false) => {
    isPlayingRef.current = false;
    setIsPlaying(false);

    if (audioRef.current) {
      audioRef.current.pause();
      if (resetPosition) {
        audioRef.current.currentTime = 0;
      }
    }

    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }

    if (webSpeechTimerRef.current) {
      window.clearInterval(webSpeechTimerRef.current);
      webSpeechTimerRef.current = null;
    }

    if (resetPosition) {
      setCurrentTime(0);
      setActiveSentenceIdx(-1);
    }
  }, []);

  useEffect(() => {
    stopAllPlayback(true);
    audioRef.current = null;
    loadedAudioStoryIdRef.current = null;
    setDuration(0);
  }, [story?.id, stopAllPlayback]);

  useEffect(() => {
    return () => {
      stopAllPlayback(true);
    };
  }, [stopAllPlayback]);

  useEffect(() => {
    if (activeSentenceIdx >= 0 && isPlaying) {
      const el = sentenceRefs.current[activeSentenceIdx];
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeSentenceIdx, isPlaying]);

  const findSentenceIndexAtTime = useCallback(
    (sec: number): number => {
      if (sentenceTimeline.length === 0) return -1;
      for (let i = 0; i < sentenceTimeline.length; i++) {
        if (sec >= sentenceTimeline[i].start && sec < sentenceTimeline[i].end) {
          return i;
        }
      }
      return sec >= sentenceTimeline[sentenceTimeline.length - 1].end
        ? sentenceTimeline.length - 1
        : 0;
    },
    [sentenceTimeline]
  );

  const playWebSpeechFromSentence = useCallback(
    (startIndex: number) => {
      if (!story || !window.speechSynthesis) return;
      if (startIndex >= story.sentences.length) {
        stopAllPlayback(true);
        return;
      }

      window.speechSynthesis.cancel();
      if (webSpeechTimerRef.current) {
        window.clearInterval(webSpeechTimerRef.current);
        webSpeechTimerRef.current = null;
      }

      usingWebSpeechRef.current = true;
      isPlayingRef.current = true;
      setIsPlaying(true);
      setActiveSentenceIdx(startIndex);

      const seg = sentenceTimeline[startIndex];
      if (seg) setCurrentTime(seg.start);

      const speakAt = (idx: number) => {
        if (!isPlayingRef.current || !story || idx >= story.sentences.length) {
          stopAllPlayback(true);
          return;
        }

        setActiveSentenceIdx(idx);
        const currentSeg = sentenceTimeline[idx];
        const segStart = currentSeg ? currentSeg.start : 0;
        const segEnd = currentSeg ? currentSeg.end : segStart + 3;
        setCurrentTime(segStart);

        const startedAt = Date.now();
        if (webSpeechTimerRef.current) {
          window.clearInterval(webSpeechTimerRef.current);
        }
        webSpeechTimerRef.current = window.setInterval(() => {
          const elapsed = (Date.now() - startedAt) / 1000;
          setCurrentTime(Math.min(segEnd, segStart + elapsed));
        }, 100);

        const utterance = new SpeechSynthesisUtterance(story.sentences[idx].en);
        utterance.lang = 'en-US';
        utterance.rate = settings.speechRate || 1.0;

        utterance.onend = () => {
          if (webSpeechTimerRef.current) {
            window.clearInterval(webSpeechTimerRef.current);
            webSpeechTimerRef.current = null;
          }
          if (isPlayingRef.current) {
            speakAt(idx + 1);
          }
        };

        utterance.onerror = () => {
          if (webSpeechTimerRef.current) {
            window.clearInterval(webSpeechTimerRef.current);
            webSpeechTimerRef.current = null;
          }
        };

        window.speechSynthesis.speak(utterance);
      };

      speakAt(startIndex);
    },
    [story, sentenceTimeline, settings.speechRate, stopAllPlayback]
  );

  const handleTogglePlay = async () => {
    if (!story) return;

    if (isPlaying) {
      stopAllPlayback(false);
      return;
    }

    if (
      audioRef.current &&
      loadedAudioStoryIdRef.current === story.id &&
      !usingWebSpeechRef.current
    ) {
      isPlayingRef.current = true;
      setIsPlaying(true);
      audioRef.current.playbackRate = settings.speechRate || 1.0;
      await audioRef.current.play();
      return;
    }

    if (story.audioUrl || settings.ttsProvider !== 'web-speech') {
      setIsPreparingAudio(true);
      const audioSrc = await getOrUploadStoryAudio(
        story,
        settings,
        onStoryUpdated
      );
      setIsPreparingAudio(false);

      if (audioSrc) {
        const audio = new Audio(audioSrc);
        audio.playbackRate = settings.speechRate || 1.0;

        audio.onloadedmetadata = () => {
          if (audio.duration && isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
        };

        audio.ontimeupdate = () => {
          const t = audio.currentTime;
          setCurrentTime(t);
          setActiveSentenceIdx(findSentenceIndexAtTime(t));
        };

        audio.onended = () => {
          stopAllPlayback(true);
        };

        audioRef.current = audio;
        loadedAudioStoryIdRef.current = story.id;
        usingWebSpeechRef.current = false;
        isPlayingRef.current = true;
        setIsPlaying(true);
        await audio.play();
        return;
      }
    }

    const resumeIdx = activeSentenceIdx >= 0 ? activeSentenceIdx : 0;
    playWebSpeechFromSentence(resumeIdx);
  };

  const handleSeekBy = (deltaSec: number) => {
    if (!story || effectiveDuration <= 0) return;

    const targetSec = Math.max(
      0,
      Math.min(effectiveDuration - 0.1, currentTime + deltaSec)
    );
    const targetIdx = findSentenceIndexAtTime(targetSec);

    if (audioRef.current && !usingWebSpeechRef.current) {
      audioRef.current.currentTime = targetSec;
      setCurrentTime(targetSec);
      setActiveSentenceIdx(targetIdx);
      return;
    }

    setCurrentTime(targetSec);
    setActiveSentenceIdx(targetIdx);
    if (isPlaying) {
      playWebSpeechFromSentence(Math.max(0, targetIdx));
    }
  };

  const handleSentenceClick = (idx: number) => {
    if (!story || !sentenceTimeline[idx]) return;
    const targetSec = sentenceTimeline[idx].start;

    if (audioRef.current && !usingWebSpeechRef.current) {
      audioRef.current.currentTime = targetSec;
      setCurrentTime(targetSec);
      setActiveSentenceIdx(idx);
      if (!isPlaying) {
        isPlayingRef.current = true;
        setIsPlaying(true);
        audioRef.current.play();
      }
      return;
    }

    playWebSpeechFromSentence(idx);
  };

  const handleGenerate = async () => {
    setErrorMsg(null);
    stopAllPlayback(true);

    setIsGenerating(true);
    try {
      const generated = await generateStoryFromCards(
        targetCards,
        selectedModel,
        selectedLength,
        settings
      );
      onStoryCreated(generated);
      setSelectedStoryId(generated.id);
      setIsCreateSectionOpen(false);
      closeMenu();
    } catch (err: any) {
      setErrorMsg(err?.message || 'ストーリーの生成に失敗しました。');
    } finally {
      setIsGenerating(false);
    }
  };

  const usedSet = useMemo(() => {
    return new Set((story?.usedTerms || []).map((t) => t.toLowerCase()));
  }, [story]);

  const renderHighlightedEnglish = (sentence: string) => {
    if (usedSet.size === 0) return sentence;
    const parts = sentence.split(/(\b[A-Za-z']+\b)/g);
    return parts.map((part, i) => {
      const lower = part.toLowerCase();
      const isTarget =
        usedSet.has(lower) ||
        Array.from(usedSet).some(
          (term) => lower.startsWith(term) && lower.length <= term.length + 3
        );
      return isTarget ? (
        <span
          key={i}
          className="underline decoration-blue-400/80 decoration-2 underline-offset-4 font-bold text-slate-950"
        >
          {part}
        </span>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      );
    });
  };

  const progressPct =
    effectiveDuration > 0
      ? Math.min(100, (currentTime / effectiveDuration) * 100)
      : 0;

  return (
    <div className="min-h-[100dvh] flex flex-col bg-slate-50 relative">
      {/* ドロップダウン展開時の背面タップ検知オーバーレイ */}
      {isStoryMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={closeMenu}
        />
      )}

      {/* 上部フル幅ミニマルバー（タイトルはドロップダウントリガーのみ） */}
      <header className="sticky top-0 z-40 bg-slate-50/90 backdrop-blur-md px-4 sm:px-8 pt-3 pb-2.5 border-b border-slate-200/60">
        <div className="max-w-4xl mx-auto w-full flex items-center justify-between gap-2 relative">
          {/* 左側：モバイル用サイドバー開閉 ＋ タイトル展開トリガー */}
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
              onClick={() => {
                if (isStoryMenuOpen) {
                  closeMenu();
                } else {
                  if (stories.length === 0) setIsCreateSectionOpen(true);
                  setIsStoryMenuOpen(true);
                }
              }}
              className={`flex items-center space-x-2 px-3 py-1.5 rounded-xl text-sm sm:text-base font-extrabold transition-all active:scale-[0.98] min-w-0 ${
                isStoryMenuOpen
                  ? 'bg-slate-200/80 text-slate-900'
                  : 'hover:bg-slate-200/60 text-slate-900'
              }`}
            >
              <span className="truncate max-w-[200px] sm:max-w-[440px]">
                {story ? story.titleEn : 'ストーリーを選択 / 生成'}
              </span>
              {stories.length > 0 && (
                <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-md flex-shrink-0 bg-slate-200/80 text-slate-700">
                  {stories.length}件
                </span>
              )}
              <ChevronDown
                className={`w-4 h-4 text-slate-400 flex-shrink-0 transition-transform duration-200 ${
                  isStoryMenuOpen ? 'rotate-180 text-slate-700' : ''
                }`}
              />
            </button>
          </div>

          {/* 右側：日本語訳トグルボタン */}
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

          {/* フラッシュカード式の大きめフローティングパネル */}
          {isStoryMenuOpen && (
            <div className="absolute left-0 sm:left-4 top-full mt-1.5 w-[320px] sm:w-[360px] bg-white border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
              {/* 1. 保存済みストーリー一覧 */}
              {stories.length > 0 && (
                <>
                  <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    ストーリー一覧
                  </div>
                  <div className="max-h-56 overflow-y-auto space-y-0.5">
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

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (confirm(`「${s.titleEn}」を削除しますか？`)) {
                                onStoryDeleted(s.id);
                              }
                            }}
                            className="p-2 text-slate-300 hover:text-rose-600 rounded-xl transition flex-shrink-0"
                            title="削除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="my-2 border-t border-slate-100" />
                </>
              )}

              {/* 2. 新しいストーリーを作成アコーディオン */}
              <button
                type="button"
                onClick={() => setIsCreateSectionOpen((prev) => !prev)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-xs font-extrabold text-slate-800 hover:bg-slate-100/80 transition"
              >
                <div className="flex items-center space-x-2">
                  <Plus className="w-4 h-4 text-blue-600" />
                  <span>新しいストーリーを生成</span>
                </div>
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                    isCreateSectionOpen ? 'rotate-180 text-slate-700' : ''
                  }`}
                />
              </button>

              {isCreateSectionOpen && (
                <div className="mt-2 pt-2.5 px-2 pb-1 border-t border-slate-100 space-y-3">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      生成モデル (Gemini)
                    </label>
                    <select
                      value={selectedModel}
                      onChange={(e) =>
                        setSelectedModel(e.target.value as StoryModelType)
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-slate-800"
                    >
                      <option value="gemini-3.5-flash-lite">
                        Gemini 3.5 Flash-Lite（最軽量・最速）
                      </option>
                      <option value="gemini-4-hydrogen">
                        Gemini 4 Hydrogen（軽量・標準）
                      </option>
                      <option value="gemini-4-neon">
                        Gemini 4 Neon（高性能・バランス）
                      </option>
                      <option value="gemini-4-carbon">
                        Gemini 4 Carbon（最上位・熟考）
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      使用する単語帳
                    </label>
                    <select
                      value={selectedDeckId}
                      onChange={(e) => setSelectedDeckId(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-slate-800"
                    >
                      <option value="all">
                        すべての単語帳 ({cards.length}語)
                      </option>
                      {decks.map((d) => {
                        const count = cards.filter(
                          (c) => c.deckId === d.id
                        ).length;
                        return (
                          <option key={d.id} value={d.id}>
                            {d.name} ({count}語)
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">
                      長文の長さ
                    </label>
                    <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-xl">
                      {(
                        [
                          { key: 'short', label: '短め' },
                          { key: 'medium', label: '標準' },
                          { key: 'long', label: '長め' },
                        ] as { key: StoryLengthType; label: string }[]
                      ).map((opt) => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setSelectedLength(opt.key)}
                          className={`py-1.5 rounded-lg text-xs transition-all ${
                            selectedLength === opt.key
                              ? 'bg-white text-slate-900 font-extrabold shadow-2xs'
                              : 'text-slate-600 font-semibold hover:text-slate-900'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {errorMsg && (
                    <div className="flex items-start justify-between gap-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl px-2.5 py-2 text-[11px]">
                      <div className="flex items-start space-x-1.5">
                        <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                        <span>{errorMsg}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          closeMenu();
                          onNavigateToSettings();
                        }}
                        className="flex items-center space-x-0.5 font-bold text-rose-800 hover:underline flex-shrink-0"
                      >
                        <Settings className="w-3 h-3" />
                        <span>設定</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleGenerate}
                    disabled={isGenerating || targetCards.length === 0}
                    className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs flex items-center justify-center space-x-1.5 transition active:scale-[0.99]"
                  >
                    {isGenerating ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>生成中...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>生成する</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* メインエリア：角丸カード枠なし・タブ内全体を使ったリーディングビュー */}
      <main className="flex-1 w-full max-w-4xl mx-auto px-5 sm:px-10 pt-5 pb-36">
        {!story ? (
          <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
            <BookOpen className="w-12 h-12 text-slate-300 mb-3" />
            <p className="text-base font-bold text-slate-700">
              ストーリーがまだありません
            </p>
            <p className="text-xs text-slate-400 mt-1 mb-6 max-w-xs leading-relaxed">
              上部のタイトルメニューからモデルと長さを選んで新しいストーリーを生成できます
            </p>
            <button
              type="button"
              onClick={() => {
                setIsCreateSectionOpen(true);
                setIsStoryMenuOpen(true);
              }}
              className="px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center space-x-2 transition active:scale-95"
            >
              <Sparkles className="w-4 h-4" />
              <span>ストーリーを作成する</span>
            </button>
          </div>
        ) : (
          <article className="space-y-8">
            {/* 日本語訳ON時のみ、日本語タイトルを本文最上部に表示 */}
            {showTranslation && (
              <p className="text-xs sm:text-sm font-bold text-slate-500 pb-3 border-b border-slate-200/70">
                {story.titleJa}
              </p>
            )}

            {/* 本文エリア（カード枠なしの広々としたテキストレイアウト） */}
            <div className="space-y-3">
              {story.sentences.map((sentence, idx) => {
                const isActive = idx === activeSentenceIdx;

                return (
                  <div
                    key={idx}
                    ref={(el) => {
                      sentenceRefs.current[idx] = el;
                    }}
                    onClick={() => handleSentenceClick(idx)}
                    title="タップしてこの文から再生"
                    className={`rounded-2xl px-3.5 py-2.5 -mx-3.5 transition-all cursor-pointer ${
                      isActive
                        ? 'bg-amber-100/80 text-slate-950'
                        : 'hover:bg-slate-200/50 text-slate-800'
                    }`}
                  >
                    <p className="text-base sm:text-lg leading-relaxed font-medium select-text">
                      {renderHighlightedEnglish(sentence.en)}
                    </p>

                    {showTranslation && (
                      <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed select-text">
                        {sentence.ja}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 使用単語一覧（一番下に配置） */}
            {story.usedTerms.length > 0 && (
              <div className="pt-6 border-t border-slate-200/80 space-y-2.5">
                <div className="text-[11px] font-bold text-slate-400">
                  使用された単語
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {story.usedTerms.map((term, idx) => (
                    <span
                      key={`${term}-${idx}`}
                      className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70"
                    >
                      {term}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </article>
        )}
      </main>

      {/* 下部オーバーレイオーディオプレイヤー（角丸フローティングカード） */}
      {story && (
        <div className="fixed bottom-4 left-4 right-4 md:left-80 md:right-8 z-30 pointer-events-none">
          <div className="pointer-events-auto max-w-xl mx-auto bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-3xl shadow-xl shadow-slate-900/10 px-5 py-3.5">
            <div className="mb-2.5">
              <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 rounded-full transition-all duration-150"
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
                aria-label="10秒戻す"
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
                aria-label="10秒進める"
              >
                <span className="text-xs font-mono font-bold">+10s</span>
                <RotateCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
