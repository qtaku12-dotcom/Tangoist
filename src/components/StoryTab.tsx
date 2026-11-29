import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Languages,
  Loader2,
  BookOpen,
  Trash2,
  ChevronDown,
  Check,
  Plus,
  Menu,
} from 'lucide-react';
import type {
  AppSettings,
  GeneratedStory,
} from '../types';
import { getOrUploadStoryAudio } from '../services/ttsService';

interface StoryTabProps {
  stories: GeneratedStory[];
  settings: AppSettings;
  initialStoryId?: string | null;
  onStoryUpdated: (story: GeneratedStory) => void;
  onStoryDeleted: (storyId: string) => void;
  onOpenSidebar: () => void;
  onNavigateToCreateStory: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export const StoryTab: React.FC<StoryTabProps> = ({
  stories,
  settings,
  initialStoryId,
  onStoryUpdated,
  onStoryDeleted,
  onOpenSidebar,
  onNavigateToCreateStory,
}) => {
  const [isStoryMenuOpen, setIsStoryMenuOpen] = useState(false);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(
    () => initialStoryId ?? stories[0]?.id ?? null
  );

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
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(-1);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedAudioStoryIdRef = useRef<string | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const webSpeechCancelRef = useRef<boolean>(false);
  const sentenceRefs = useRef<(HTMLDivElement | null)[]>([]);

  const closeMenu = useCallback(() => {
    setIsStoryMenuOpen(false);
  }, []);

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
    webSpeechCancelRef.current = true;
    setIsPlaying(false);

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

  // 標準音声（web-speech）で作成されたストーリーの文単位シーケンシャル再生
  const playWebSpeechStoryFrom = useCallback(
    (startIndex: number) => {
      if (!story || typeof window === 'undefined' || !window.speechSynthesis) return;
      window.speechSynthesis.cancel();
      webSpeechCancelRef.current = false;
      isPlayingRef.current = true;
      setIsPlaying(true);

      const speakSentence = (idx: number) => {
        if (webSpeechCancelRef.current || !isPlayingRef.current) return;
        if (idx >= story.sentences.length) {
          stopAllPlayback(true);
          return;
        }
        setActiveSentenceIdx(idx);
        if (sentenceTimeline[idx]) {
          setCurrentTime(sentenceTimeline[idx].start);
        }

        const uttr = new SpeechSynthesisUtterance(story.sentences[idx].en);
        uttr.lang = 'en-US';
        uttr.rate = settings.speechRate || 1.0;
        uttr.onend = () => {
          if (!webSpeechCancelRef.current && isPlayingRef.current) {
            speakSentence(idx + 1);
          }
        };
        uttr.onerror = () => {
          stopAllPlayback(false);
        };
        window.speechSynthesis.speak(uttr);
      };

      speakSentence(Math.max(0, startIndex));
    },
    [story, sentenceTimeline, settings.speechRate, stopAllPlayback]
  );

  const loadAndPlayAudio = useCallback(
    async (startSec?: number, explicitSentenceIdx?: number) => {
      if (!story) return;

      // 標準音声で作成されたストーリーは常にWeb Speechで再生（有料TTSで上書きしない）
      if (story.ttsProvider === 'web-speech') {
        const startIdx =
          explicitSentenceIdx !== undefined
            ? explicitSentenceIdx
            : activeSentenceIdx >= 0
            ? activeSentenceIdx
            : 0;
        playWebSpeechStoryFrom(startIdx);
        return;
      }

      if (audioRef.current && loadedAudioStoryIdRef.current === story.id) {
        if (typeof startSec === 'number') {
          audioRef.current.currentTime = startSec;
          setCurrentTime(startSec);
          setActiveSentenceIdx(findSentenceIndexAtTime(startSec));
        }
        isPlayingRef.current = true;
        setIsPlaying(true);
        audioRef.current.playbackRate = settings.speechRate || 1.0;
        await audioRef.current.play();
        return;
      }

      setIsPreparingAudio(true);
      try {
        const audioSrc = await getOrUploadStoryAudio(
          story,
          settings,
          onStoryUpdated
        );

        const audio = new Audio(audioSrc);
        audio.playbackRate = settings.speechRate || 1.0;

        audio.onloadedmetadata = () => {
          if (audio.duration && isFinite(audio.duration)) {
            setDuration(audio.duration);
          }
          if (typeof startSec === 'number') {
            audio.currentTime = startSec;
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
        isPlayingRef.current = true;
        setIsPlaying(true);

        if (typeof startSec === 'number') {
          setCurrentTime(startSec);
          setActiveSentenceIdx(findSentenceIndexAtTime(startSec));
        }

        await audio.play();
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
      activeSentenceIdx,
      onStoryUpdated,
      findSentenceIndexAtTime,
      playWebSpeechStoryFrom,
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
      const nextIdx = Math.max(
        0,
        Math.min(
          story.sentences.length - 1,
          (activeSentenceIdx < 0 ? 0 : activeSentenceIdx) + (deltaSec > 0 ? 1 : -1)
        )
      );
      if (isPlaying) {
        playWebSpeechStoryFrom(nextIdx);
      } else {
        setActiveSentenceIdx(nextIdx);
        if (sentenceTimeline[nextIdx]) setCurrentTime(sentenceTimeline[nextIdx].start);
      }
      return;
    }

    if (effectiveDuration <= 0 || !audioRef.current) return;
    const targetSec = Math.max(
      0,
      Math.min(effectiveDuration - 0.1, currentTime + deltaSec)
    );
    const targetIdx = findSentenceIndexAtTime(targetSec);

    audioRef.current.currentTime = targetSec;
    setCurrentTime(targetSec);
    setActiveSentenceIdx(targetIdx);
  };

  const handleSentenceClick = async (idx: number) => {
    if (!story || !sentenceTimeline[idx]) return;
    const targetSec = sentenceTimeline[idx].start;
    await loadAndPlayAudio(targetSec, idx);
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
                    ストーリー一覧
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

              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  onNavigateToCreateStory();
                }}
                className="w-full flex items-center space-x-2 px-3.5 py-2.5 rounded-2xl text-xs font-extrabold text-blue-600 hover:bg-blue-50 transition"
              >
                <Plus className="w-4 h-4" />
                <span>「新規追加」タブでストーリーを生成</span>
              </button>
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
              「新規追加」タブからモデルと音声を選んで新しいストーリーを生成できます
            </p>
            <button
              type="button"
              onClick={onNavigateToCreateStory}
              className="px-5 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center space-x-2 transition active:scale-95"
            >
              <Plus className="w-4 h-4" />
              <span>新規追加でストーリーを作成</span>
            </button>
          </div>
        ) : (
          <article className="space-y-8">
            {showTranslation && (
              <p className="text-xs sm:text-sm font-bold text-slate-500 pb-3 border-b border-slate-200/70">
                {story.titleJa}
              </p>
            )}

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
    </div>
  );
};

