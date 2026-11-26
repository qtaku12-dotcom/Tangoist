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
import { generateStoryAudioBlob } from '../services/ttsService';

interface StoryTabProps {
  decks: Deck[];
  cards: Flashcard[];
  settings: AppSettings;
  onNavigateToSettings: () => void;
}

const STORED_STORY_KEY = 'tangoist_last_story';

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export const StoryTab: React.FC<StoryTabProps> = ({
  decks,
  cards,
  settings,
  onNavigateToSettings,
}) => {
  // 生成設定ステート
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');
    const [selectedModel, setSelectedModel] =
    useState<StoryModelType>('gemini-4-hydrogen');

  const [selectedLength, setSelectedLength] = useState<StoryLengthType>('medium');

  // ストーリー本体とUIステート
  const [story, setStory] = useState<GeneratedStory | null>(() => {
    try {
      const saved = localStorage.getItem(STORED_STORY_KEY);
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });
  const [showTranslation, setShowTranslation] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreparingAudio, setIsPreparingAudio] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // 音声再生ステート
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [activeSentenceIdx, setActiveSentenceIdx] = useState<number>(-1);

  // HTMLAudioElement（有料TTS用）と Web Speech API（無料TTS用）の参照
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const usingWebSpeechRef = useRef<boolean>(false);
  const webSpeechTimerRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const sentenceRefs = useRef<(HTMLDivElement | null)[]>([]);

  const targetCards = useMemo(() => {
    if (selectedDeckId === 'all') return cards;
    return cards.filter((c) => c.deckId === selectedDeckId);
  }, [cards, selectedDeckId]);

  // 各文の文字数比率から推定タイムライン（開始秒・終了秒）を算出
  const sentenceTimeline = useMemo(() => {
    if (!story || story.sentences.length === 0) return [];
    const totalChars = story.sentences.reduce((sum, s) => sum + s.en.length, 0) || 1;
    // 実音声のdurationが確定していればそれを使い、未確定時は文字数と速度から推定（約13文字/秒）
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

  // 推定合計時間（初期表示用）
  const effectiveDuration = useMemo(() => {
    if (duration > 0) return duration;
    if (sentenceTimeline.length > 0) {
      return sentenceTimeline[sentenceTimeline.length - 1].end;
    }
    return 0;
  }, [duration, sentenceTimeline]);

  // 再生停止クリーンアップ関数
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
    return () => {
      stopAllPlayback(true);
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
      }
    };
  }, [stopAllPlayback]);

  // アクティブ文が変わった際、画面外にあればスムーズにスクロール追従
  useEffect(() => {
    if (activeSentenceIdx >= 0 && isPlaying) {
      const el = sentenceRefs.current[activeSentenceIdx];
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeSentenceIdx, isPlaying]);

  // 秒数から該当する文インデックスを計算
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

  // Web Speech API での指定文からの連続読み上げ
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
      if (seg) {
        setCurrentTime(seg.start);
      }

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

  // 再生 / 一時停止ボタン処理
  const handleTogglePlay = async () => {
    if (!story) return;

    // 再生中なら一時停止
    if (isPlaying) {
      stopAllPlayback(false);
      return;
    }

    // 既に生成済みの HTMLAudioElement がある場合はそのまま再開
    if (audioRef.current && !usingWebSpeechRef.current) {
      isPlayingRef.current = true;
      setIsPlaying(true);
      audioRef.current.playbackRate = settings.speechRate || 1.0;
      await audioRef.current.play();
      return;
    }

    // 有料TTSプロバイダーが設定されている場合は初回再生時に音声Blobを取得
    if (settings.ttsProvider !== 'web-speech' && !audioUrlRef.current) {
      setIsPreparingAudio(true);
      const fullText = story.sentences.map((s) => s.en).join(' ');
      const blob = await generateStoryAudioBlob(fullText, settings);
      setIsPreparingAudio(false);

      if (blob) {
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        const audio = new Audio(url);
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
        usingWebSpeechRef.current = false;
        isPlayingRef.current = true;
        setIsPlaying(true);
        await audio.play();
        return;
      }
    }

    // Web Speech API で現在位置の文から再生
    const resumeIdx = activeSentenceIdx >= 0 ? activeSentenceIdx : 0;
    playWebSpeechFromSentence(resumeIdx);
  };

  // 10秒戻し・10秒送り処理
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

    // Web Speech 使用時：目標秒数に対応する文へジャンプ
    setCurrentTime(targetSec);
    setActiveSentenceIdx(targetIdx);
    if (isPlaying) {
      playWebSpeechFromSentence(Math.max(0, targetIdx));
    }
  };

  // 文をタップしてその文から再生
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

  // ストーリー新規生成
  const handleGenerate = async () => {
    setErrorMsg(null);
    stopAllPlayback(true);

    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    audioRef.current = null;
    setDuration(0);

    setIsGenerating(true);
    try {
      const generated = await generateStoryFromCards(
        targetCards,
        selectedModel,
        selectedLength,
        settings
      );
      setStory(generated);
      localStorage.setItem(STORED_STORY_KEY, JSON.stringify(generated));
    } catch (err: any) {
      setErrorMsg(err?.message || 'ストーリーの生成に失敗しました。');
    } finally {
      setIsGenerating(false);
    }
  };

  const usedSet = useMemo(() => {
    return new Set((story?.usedTerms || []).map((t) => t.toLowerCase()));
  }, [story]);

  // 文中の登録単語をさりげなく太字装飾するヘルパー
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
      <div className="hidden md:block px-1">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          ストーリー
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          登録した単語から長文と音声を生成し、リーディングやシャドーイングができます
        </p>
      </div>

      {/* 1. 生成設定パネル（モデル選定・長さ設定・対象フォルダ） */}
      <div className="bg-white border border-slate-200/90 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1.5 px-0.5">
              生成モデル (Gemini)
            </label>
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value as StoryModelType)}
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


          {/* 対象フォルダ選択 */}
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

        {/* 長文の長さ設定 */}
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

        {/* エラー表示 */}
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

        {/* 生成実行ボタン */}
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

      {/* 2. ストーリー本文エリア */}
      {!story ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-slate-200 p-6">
          <BookOpen className="w-10 h-10 text-slate-300 mx-auto mb-2.5" />
          <p className="text-sm font-bold text-slate-700">
            まだストーリーがありません
          </p>
          <p className="text-xs text-slate-400 mt-1">
            モデルと長さを選んで「新しいストーリーを生成」を押してください
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200/90 rounded-3xl p-5 sm:p-7 shadow-2xs space-y-5">
          {/* タイトル ＆ 日本語訳トグルボタン */}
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

            <button
              type="button"
              onClick={() => setShowTranslation((prev) => !prev)}
              aria-pressed={showTranslation}
              className={`flex items-center space-x-1.5 px-3.5 py-2 rounded-full text-xs font-bold border transition flex-shrink-0 active:scale-95 ${
                showTranslation
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Languages className="w-3.5 h-3.5" />
              <span>日本語訳</span>
            </button>
          </div>

          {/* 使用単語チップ */}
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

          {/* 本文リスト（文単位でハイライト＆直下に日本語訳を展開） */}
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

      {/* 3. 下部固定オーディオプレイヤー（再生 / 10秒戻し・送り / シークバー） */}
      {story && (
        <div className="fixed bottom-4 left-4 right-4 md:left-80 md:right-8 z-30 pointer-events-none">
          <div className="pointer-events-auto max-w-xl mx-auto bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-3xl shadow-xl shadow-slate-900/10 px-5 py-3.5">
            {/* プログレスバー＆時間表示 */}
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

            {/* コントロールボタン（10秒戻し / 再生・一時停止 / 10秒送り） */}
            <div className="flex items-center justify-center space-x-6">
              <button
                type="button"
                onClick={() => handleSeekBy(-10)}
                className="flex items-center space-x-1 px-3 py-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition active:scale-95"
                aria-label="10秒戻す"
                title="10秒戻す"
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
                title="10秒進める"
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
