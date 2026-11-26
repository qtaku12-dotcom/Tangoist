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
  Plus,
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
  onNavigateToSettings,
}) => {
  const hasGeminiKey = Boolean(settings.geminiApiKey?.trim());

  // スマホ（APIキー未設定）かつ既存ストーリーがある場合は生成パネルを閉じておく
  const [isGeneratorOpen, setIsGeneratorOpen] = useState<boolean>(
    () => hasGeminiKey || stories.length === 0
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

  // 表示するストーリーが切り替わったら音声状態をリセット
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

    // クラウド保存済み音声がある、または有料TTSが設定されている場合は音声URLを取得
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
          className="underline decoration-blue-400/70 decoration-2 underline-offset-4 font-bold"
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
    <div className="space-y-4 pb-36 pt-1">
      {/* PC用ヘッダー */}
      <div className="hidden md:flex items-center justify-between px-1">
        <div>
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            ストーリー
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            登録した単語から長文と音声を生成し、PC・スマホ間で同期して学習できます
          </p>
        </div>
      </div>

      {/* 保存済みストーリー切り替えバー（1件以上ある場合） */}
      {stories.length > 0 && (
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <select
              aria-label="保存済みストーリーを選択"
              value={story?.id || ''}
              onChange={(e) => setSelectedStoryId(e.target.value)}
              className="w-full appearance-none bg-white border border-slate-200/90 rounded-2xl pl-4 pr-9 py-2.5 text-xs font-bold text-slate-900 shadow-2xs focus:outline-none focus:border-slate-800 truncate"
            >
              {stories.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.titleEn}（{s.titleJa}）
                </option>
              ))}
            </select>
            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <button
            type="button"
            onClick={() => setIsGeneratorOpen((prev) => !prev)}
            className={`px-3.5 py-2.5 rounded-2xl text-xs font-bold border flex items-center space-x-1 flex-shrink-0 transition ${
              isGeneratorOpen
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新規生成</span>
          </button>
        </div>
      )}

      {/* 1. 生成設定パネル（スマホ閲覧時は折りたたみ可能） */}
      {isGeneratorOpen && (
        <div className="bg-white border border-slate-200/90 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1.5 px-0.5">
                生成モデル (Gemini)
              </label>
              <select
                value={selectedModel}
                onChange={(e) =>
                  setSelectedModel(e.target.value as StoryModelType)
                }
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:outline-none focus:border-slate-800"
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
              <label className="block text-[11px] font-bold text-slate-500 mb-1.5 px-0.5">
                使用する単語帳
              </label>
              <select
                value={selectedDeckId}
                onChange={(e) => setSelectedDeckId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-900 focus:outline-none focus:border-slate-800"
              >
                <option value="all">すべての単語帳 ({cards.length}語)</option>
                {decks.map((d) => {
                  const count = cards.filter((c) => c.deckId === d.id).length;
                  return (
                    <option key={d.id} value={d.id}>
                      {d.name} ({count}語)
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1.5 px-0.5">
              長文の長さ
            </label>
            <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-2xl">
              {(
                [
                  { key: 'short', label: '短め', sub: '約80語' },
                  { key: 'medium', label: '標準', sub: '約160語' },
                  { key: 'long', label: '長め', sub: '約260語' },
                ] as { key: StoryLengthType; label: string; sub: string }[]
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSelectedLength(opt.key)}
                  className={`py-2 px-2 rounded-xl text-xs transition-all flex items-center justify-center space-x-1 ${
                    selectedLength === opt.key
                      ? 'bg-white text-slate-900 font-extrabold shadow-xs'
                      : 'text-slate-600 font-semibold hover:text-slate-900'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span className="text-[10px] text-slate-400 font-normal">
                    ({opt.sub})
                  </span>
                </button>
              ))}
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-start justify-between gap-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl px-3.5 py-2.5 text-xs">
              <div className="flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={onNavigateToSettings}
                className="flex items-center space-x-1 font-bold text-rose-800 hover:underline flex-shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>設定</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating || targetCards.length === 0}
            className="w-full py-3.5 px-4 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-xs sm:text-sm flex items-center justify-center space-x-2 transition active:scale-[0.99] shadow-sm"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>ストーリーを生成中...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>新しいストーリーを生成</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* 2. ストーリー本文エリア */}
      {!story ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-slate-200 p-6">
          <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-2.5" />
          <p className="text-sm font-bold text-slate-700">
            まだストーリーがありません
          </p>
          <p className="text-xs text-slate-400 mt-1">
            PCまたはAPIキー設定済みの端末でストーリーを生成すると、ここにも自動同期されます
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-7 shadow-2xs space-y-5">
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-slate-100">
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-black text-slate-900 leading-snug">
                {story.titleEn}
              </h3>
              {showTranslation && (
                <p className="text-xs font-bold text-slate-500 mt-1">
                  {story.titleJa}
                </p>
              )}
            </div>

            <div className="flex items-center space-x-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={() => setShowTranslation((prev) => !prev)}
                aria-pressed={showTranslation}
                className={`flex items-center space-x-1.5 px-3.5 py-2 rounded-full text-xs font-bold border transition active:scale-95 ${
                  showTranslation
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Languages className="w-3.5 h-3.5" />
                <span>日本語訳</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (confirm(`「${story.titleEn}」を削除しますか？`)) {
                    onStoryDeleted(story.id);
                  }
                }}
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-full transition"
                title="このストーリーを削除"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {story.usedTerms.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {story.usedTerms.map((term, idx) => (
                <span
                  key={`${term}-${idx}`}
                  className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100"
                >
                  {term}
                </span>
              ))}
            </div>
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
                  className={`rounded-2xl px-3.5 py-2.5 transition-all cursor-pointer ${
                    isActive
                      ? 'bg-amber-50/90 ring-2 ring-amber-300/80 text-slate-950 shadow-2xs'
                      : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <p className="text-[15px] sm:text-base leading-relaxed font-medium select-text">
                    {renderHighlightedEnglish(sentence.en)}
                  </p>

                  {showTranslation && (
                    <p className="text-xs text-slate-500 mt-1.5 pt-1.5 border-t border-slate-200/60 leading-relaxed select-text">
                      {sentence.ja}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. 下部固定オーディオプレイヤー */}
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

