import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { State } from 'ts-fsrs';
import {
  X,
  Send,
  Loader2,
  AlertCircle,
  Settings,
  PenLine,
  RotateCcw,
  RefreshCw,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Hash,
} from 'lucide-react';
import { createNewFSRSCard } from '../services/fsrsService';
import type {
  AppSettings,
  Deck,
  Flashcard,
  GeneratedStory,
  StoryModelType,
  WritingFeedback,
  WritingPrompt,
  WritingWordLimitType,
} from '../types';
import {
  evaluateWritingAnswer,
  generateWritingPrompt,
  WORD_LIMIT_LABELS,
} from '../services/writingService';
import { DictionarySheet } from './DictionarySheet';

interface WritingSheetProps {
  isOpen: boolean;
  story: GeneratedStory | null;
  cards: Flashcard[];
  decks: Deck[];
  settings: AppSettings;
  onClose: () => void;
  onAddWordToDeck: (term: string, definition: string, deckId?: string) => void;
  onNavigateToSettings: () => void;
}

const WRITING_MODEL: StoryModelType = 'gemini-4-hydrogen';
const LONG_PRESS_DELAY_MS = 400;

const CATEGORY_BADGES: Record<string, { label: string; className: string }> = {
  grammar: {
    label: '文法・語法',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  vocabulary: {
    label: '語彙選択',
    className: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  naturalness: {
    label: '自然な表現',
    className: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  structure: {
    label: '構成・論理',
    className: 'bg-purple-50 text-purple-700 border-purple-200',
  },
};

function buildTermRegex(term: string): RegExp | null {
  const clean = term.trim();
  if (!clean) return null;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const stem =
    clean.length > 4 && !clean.includes(' ')
      ? escaped.slice(0, escaped.length - 1)
      : escaped;
  return new RegExp(`\\b${stem}[a-zA-Z'-]*\\b`, 'i');
}

export const WritingSheet: React.FC<WritingSheetProps> = ({
  isOpen,
  story,
  cards,
  decks,
  settings,
  onClose,
  onAddWordToDeck,
  onNavigateToSettings,
}) => {
  const [wordLimit, setWordLimit] = useState<WritingWordLimitType>('30-50');
  const [currentPrompt, setCurrentPrompt] = useState<WritingPrompt | null>(null);
  const [userDraft, setUserDraft] = useState('');
  const [feedback, setFeedback] = useState<WritingFeedback | null>(null);

  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [dictTarget, setDictTarget] = useState<{
    word: string;
    sentence: string;
  } | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef<number>(0);
  const loadedForStoryIdRef = useRef<string | null>(null);

  // 長押し辞書判定用Ref
  const longPressTimerRef = useRef<number | null>(null);
  const pressStartPosRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearLongPressTimer();
  }, [clearLongPressTimer]);

  // シート表示中の背景スクロール固定
  useEffect(() => {
    if (!isOpen) return;

    const scrollY = window.scrollY;
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;

    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
      window.scrollTo(0, scrollY);
    };
  }, [isOpen]);

  // ストーリーが切り替わったらライティング状態もリセット
  useEffect(() => {
    if (story?.id !== loadedForStoryIdRef.current) {
      setCurrentPrompt(null);
      setUserDraft('');
      setFeedback(null);
      setErrorMsg(null);
      loadedForStoryIdRef.current = null;
    }
  }, [story?.id]);

  // 出題候補カードの抽出（1. ストーリーの usedTerms に一致するカード優先 → 2. 学習済みカード → 3. 全カード）
  const candidatePool = useMemo((): Flashcard[] => {
    if (story && story.usedTerms.length > 0) {
      const usedLower = new Set(story.usedTerms.map((t) => t.toLowerCase()));
      const matchedCards = cards.filter((c) =>
        usedLower.has(c.term.trim().toLowerCase())
      );

      if (matchedCards.length > 0) {
        return matchedCards;
      }

      // カードが削除されていた場合でも usedTerms から仮カードを構成して出題可能にする
      return story.usedTerms.map((term, idx) => ({
        id: `story-term-${idx}`,
        deckId: decks[0]?.id || 'story',
        term,
        definition: 'ストーリー内の重要語彙',
        ttsProvider: 'web-speech',
        fsrs: createNewFSRSCard(),
        createdAt: story.createdAt,
      }));
    }

    const learned = cards.filter(
      (c) => (c.fsrs?.state ?? State.New) !== State.New
    );
    return learned.length > 0 ? learned : cards;
  }, [story, cards, decks]);

  const pickRandomTargetCards = useCallback((pool: Flashcard[]): Flashcard[] => {
    if (pool.length === 0) return [];
    const maxPick = Math.min(2, pool.length);
    const count = Math.floor(Math.random() * maxPick) + 1;
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, count);
  }, []);

  const handleCreateNewPrompt = useCallback(
    async (overrideLimit?: WritingWordLimitType) => {
      const reqId = ++requestIdRef.current;
      setErrorMsg(null);
      setFeedback(null);
      setUserDraft('');

      if (!settings.geminiApiKey?.trim()) {
        setErrorMsg('設定画面で Gemini APIキーを登録してください。');
        return;
      }

      if (candidatePool.length === 0) {
        setCurrentPrompt(null);
        return;
      }

      const picked = pickRandomTargetCards(candidatePool);
      const activeLimit = overrideLimit ?? wordLimit;
      const modelToUse = story?.model || WRITING_MODEL;

      setIsGeneratingPrompt(true);
      try {
        const prompt = await generateWritingPrompt(
          picked,
          activeLimit,
          modelToUse,
          settings
        );
        if (reqId !== requestIdRef.current) return;
        setCurrentPrompt(prompt);
        loadedForStoryIdRef.current = story?.id ?? '__default__';
      } catch (err: any) {
        if (reqId !== requestIdRef.current) return;
        setErrorMsg(err?.message || '問題文の生成に失敗しました。');
      } finally {
        if (reqId === requestIdRef.current) {
          setIsGeneratingPrompt(false);
        }
      }
    },
    [candidatePool, pickRandomTargetCards, settings, story, wordLimit]
  );

  // シートを開いたとき、まだ問題が未生成なら自動で生成する（既に生成済みなら下書きを維持）
  useEffect(() => {
    if (!isOpen) return;
    const targetStoryKey = story?.id ?? '__default__';
    if (
      !currentPrompt &&
      !isGeneratingPrompt &&
      loadedForStoryIdRef.current !== targetStoryKey &&
      candidatePool.length > 0
    ) {
      handleCreateNewPrompt();
    }
  }, [
    isOpen,
    story?.id,
    currentPrompt,
    isGeneratingPrompt,
    candidatePool.length,
    handleCreateNewPrompt,
  ]);

  const handleWordPointerDown = (
    e: React.PointerEvent,
    wordText: string,
    sentenceText: string
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    clearLongPressTimer();
    pressStartPosRef.current = { x: e.clientX, y: e.clientY };

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      setDictTarget({ word: wordText, sentence: sentenceText });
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

  const currentWordCount = useMemo(() => {
    const trimmed = userDraft.trim();
    if (!trimmed) return 0;
    return trimmed.split(/\s+/).filter(Boolean).length;
  }, [userDraft]);

  const wordCountStatus = useMemo(() => {
    const limitMeta = WORD_LIMIT_LABELS[wordLimit];
    if (wordLimit === 'none') {
      return {
        color: 'text-slate-500',
        badgeBg: 'bg-slate-100 text-slate-700',
        hint: '語数制限なし',
      };
    }
    const min = limitMeta.min ?? 0;
    const max = limitMeta.max ?? 9999;

    if (currentWordCount === 0) {
      return {
        color: 'text-slate-500',
        badgeBg: 'bg-slate-100 text-slate-600',
        hint: `目標: ${min}〜${max}語`,
      };
    }
    if (currentWordCount < min) {
      return {
        color: 'text-amber-600',
        badgeBg: 'bg-amber-50 text-amber-700 border border-amber-200',
        hint: `あと ${min - currentWordCount}語 以上`,
      };
    }
    if (currentWordCount > max) {
      return {
        color: 'text-rose-600',
        badgeBg: 'bg-rose-50 text-rose-700 border border-rose-200',
        hint: `${currentWordCount - max}語 オーバー`,
      };
    }
    return {
      color: 'text-emerald-600',
      badgeBg: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
      hint: '指定語数内 OK',
    };
  }, [currentWordCount, wordLimit]);

  const handleSubmitWriting = async () => {
    if (!currentPrompt || !userDraft.trim() || isEvaluating) return;
    setErrorMsg(null);
    setIsEvaluating(true);

    try {
      const promptWithLatestLimit: WritingPrompt = {
        ...currentPrompt,
        wordLimit,
      };
      const result = await evaluateWritingAnswer(
        promptWithLatestLimit,
        userDraft,
        story?.model || WRITING_MODEL,
        settings
      );
      setFeedback(result);
      setTimeout(() => {
        scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }, 100);
    } catch (err: any) {
      setErrorMsg(err?.message || '添削中にエラーが発生しました。');
    } finally {
      setIsEvaluating(false);
    }
  };

  const renderInteractiveText = (text: string, highlightTerms: string[] = []) => {
    const regexList = highlightTerms
      .map((term) => buildTermRegex(term))
      .filter((re): re is RegExp => re !== null);

    const tokens = text.split(/(\s+)/);
    return tokens.map((token, idx) => {
      if (/^\s+$/.test(token)) {
        return <React.Fragment key={idx}>{token}</React.Fragment>;
      }
      const pureWord = token.replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '');
      const isHighlighted =
        Boolean(pureWord) && regexList.some((re) => re.test(pureWord));

      return (
        <span
          key={idx}
          onPointerDown={(e) => {
            if (pureWord) {
              handleWordPointerDown(e, pureWord, text);
            }
          }}
          onPointerMove={handleWordPointerMove}
          onPointerUp={handleWordPointerUpOrCancel}
          onPointerCancel={handleWordPointerUpOrCancel}
          onContextMenu={(e) => e.preventDefault()}
          title="長押しでAI辞書"
          className={`inline cursor-pointer select-none transition ${
            isHighlighted
              ? 'bg-blue-100 text-blue-800 font-bold px-1.5 py-0.5 rounded-md border-b-2 border-blue-500 mx-0.5 hover:bg-blue-200'
              : 'rounded px-0.5 -mx-0.5 hover:bg-slate-200/70'
          }`}
        >
          {token}
        </span>
      );
    });
  };

  const targetTermsList = useMemo(
    () => currentPrompt?.targetWords.map((w) => w.term) || [],
    [currentPrompt]
  );

  if (!isOpen) return null;

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-2xs p-0 sm:p-4 animate-fade-in"
        onClick={onClose}
      >
        <div
          className="w-full max-w-2xl bg-slate-50 border border-slate-200 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* シート上部ハンドル（モバイル向け視覚ガイド） */}
          <div className="sm:hidden pt-2.5 pb-1 flex justify-center bg-white">
            <div className="w-10 h-1 rounded-full bg-slate-200" />
          </div>

          {/* 固定ヘッダー */}
          <header className="bg-white border-b border-slate-200/80 px-4 sm:px-6 py-3 flex items-center justify-between gap-2 flex-shrink-0">
            <div className="flex items-center space-x-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
                <PenLine className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-black text-slate-900 truncate">
                  ライティング演習
                </h2>
                {story && (
                  <p className="text-[11px] text-slate-400 truncate">
                    {story.titleEn} の単語から出題
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center space-x-1.5 flex-shrink-0">
              {/* 語数指定ピル */}
              <div className="relative flex items-center">
                <Hash className="w-3.5 h-3.5 text-blue-600 absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="語数指定"
                  value={wordLimit}
                  onChange={(e) => {
                    const nextLimit = e.target.value as WritingWordLimitType;
                    setWordLimit(nextLimit);
                    if (currentPrompt) {
                      setCurrentPrompt({ ...currentPrompt, wordLimit: nextLimit });
                    }
                  }}
                  className="bg-blue-50 hover:bg-blue-100/80 border border-blue-200 rounded-xl pl-7 pr-2.5 py-1.5 text-xs font-bold text-blue-800 outline-none transition cursor-pointer"
                >
                  {(Object.keys(WORD_LIMIT_LABELS) as WritingWordLimitType[]).map(
                    (key) => (
                      <option key={key} value={key}>
                        {WORD_LIMIT_LABELS[key].label}
                      </option>
                    )
                  )}
                </select>
              </div>

              {/* 別の問題ボタン */}
              {candidatePool.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleCreateNewPrompt()}
                  disabled={isGeneratingPrompt || isEvaluating}
                  title="別の問題を生成"
                  className="flex items-center space-x-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold transition active:scale-95"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      isGeneratingPrompt ? 'animate-spin' : ''
                    }`}
                  />
                  <span className="hidden sm:inline">別の問題</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 transition"
                aria-label="ライティングを閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </header>

          {/* スクロール可能なコンテンツ領域 */}
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4"
          >
            {errorMsg && (
              <div className="bg-white border border-rose-200 rounded-2xl p-4 shadow-xs flex items-start justify-between gap-3 text-xs text-rose-700">
                <div className="flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{errorMsg}</span>
                </div>
                {!settings.geminiApiKey?.trim() ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigateToSettings();
                    }}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center space-x-1 flex-shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>設定へ</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleCreateNewPrompt()}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center space-x-1 flex-shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>再試行</span>
                  </button>
                )}
              </div>
            )}

            {/* 1. Questionカード */}
            <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-800">
                  Question
                </span>
                <span className="text-[10px] font-medium text-slate-400">
                  単語長押しでAI辞書
                </span>
              </div>

              {isGeneratingPrompt ? (
                <div className="py-8 flex flex-col items-center justify-center space-y-2 text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                  <span className="text-xs font-bold">
                    問題文を作成しています...
                  </span>
                </div>
              ) : currentPrompt ? (
                <>
                  <p className="text-sm sm:text-base leading-[1.85] font-semibold text-slate-900">
                    {renderInteractiveText(currentPrompt.promptEn)}
                  </p>

                  {currentPrompt.targetWords.length > 0 && (
                    <p className="text-xs text-slate-600 pt-2.5 border-t border-slate-100 leading-relaxed">
                      <span>使用必須の単語：</span>
                      {currentPrompt.targetWords.map((tw, idx) => (
                        <React.Fragment key={tw.id}>
                          <span
                            onPointerDown={(e) =>
                              handleWordPointerDown(
                                e,
                                tw.term,
                                currentPrompt.promptEn
                              )
                            }
                            onPointerMove={handleWordPointerMove}
                            onPointerUp={handleWordPointerUpOrCancel}
                            onPointerCancel={handleWordPointerUpOrCancel}
                            onContextMenu={(e) => e.preventDefault()}
                            title="長押しでAI辞書"
                            className="font-bold text-blue-700 underline decoration-blue-500 decoration-2 underline-offset-4 cursor-pointer select-none px-0.5 hover:bg-blue-50 rounded transition"
                          >
                            {tw.term}
                          </span>
                          {idx < currentPrompt.targetWords.length - 1
                            ? '、'
                            : ''}
                        </React.Fragment>
                      ))}
                    </p>
                  )}
                </>
              ) : null}
            </section>

            {/* 2. Opinion入力エリア */}
            {currentPrompt && !isGeneratingPrompt && (
              <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800">
                    Opinion
                  </span>

                  <div className="flex items-center space-x-2">
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${wordCountStatus.badgeBg}`}
                    >
                      {wordCountStatus.hint}
                    </span>
                    <span
                      className={`text-xs font-mono font-extrabold ${wordCountStatus.color}`}
                    >
                      {currentWordCount} words
                    </span>
                  </div>
                </div>

                <textarea
                  value={userDraft}
                  onChange={(e) => setUserDraft(e.target.value)}
                  disabled={isEvaluating}
                  rows={4}
                  placeholder="Write your opinion in English here..."
                  className="w-full bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-600 rounded-2xl p-3.5 text-sm sm:text-base leading-relaxed text-slate-900 placeholder-slate-400 outline-none transition resize-y select-text"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSubmitWriting}
                    disabled={!userDraft.trim() || isEvaluating}
                    className="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs sm:text-sm font-bold flex items-center space-x-2 shadow-md shadow-blue-600/20 transition active:scale-95"
                  >
                    {isEvaluating ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>AIが添削中...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>{feedback ? '再添削する' : '添削してもらう'}</span>
                      </>
                    )}
                  </button>
                </div>
              </section>
            )}

            {/* 3. AI添削結果レポート */}
            {feedback && (
              <section className="space-y-3.5 animate-fade-in pb-4">
                <div className="bg-white border border-blue-200/80 rounded-3xl p-4 sm:p-5 shadow-sm space-y-3.5">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
                    <div className="flex items-center space-x-2.5">
                      <div className="w-9 h-9 rounded-2xl bg-blue-600 text-white flex items-center justify-center">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900">
                          AIライティング添削レポート
                        </h3>
                        <div className="flex items-center space-x-2 text-xs text-slate-500 mt-0.5">
                          <span className="font-mono font-bold">
                            語数: {feedback.wordCount} words
                          </span>
                          {wordLimit !== 'none' && (
                            <span
                              className={`font-bold ${
                                feedback.isWithinWordLimit
                                  ? 'text-emerald-600'
                                  : 'text-amber-600'
                              }`}
                            >
                              ({feedback.isWithinWordLimit ? '語数クリア' : '語数範囲外'})
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-[10px] font-bold text-slate-400 uppercase">
                        Score
                      </div>
                      <div className="text-2xl sm:text-3xl font-black font-mono text-blue-600 leading-none">
                        {feedback.score}
                        <span className="text-xs text-slate-400 font-bold ml-0.5">
                          /100
                        </span>
                      </div>
                    </div>
                  </div>

                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed select-text">
                    {feedback.overallCommentJa}
                  </p>
                </div>

                <div className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-2.5">
                  <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>添削後の英文</span>
                  </span>

                  <p className="text-sm sm:text-base leading-[1.85] font-medium text-slate-900 bg-slate-50/80 border border-slate-100 rounded-2xl p-3.5">
                    {renderInteractiveText(
                      feedback.correctedFullText,
                      targetTermsList
                    )}
                  </p>
                </div>

                {feedback.corrections.length > 0 && (
                  <div className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-3">
                    <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">
                      改善ポイント詳細（{feedback.corrections.length}件）
                    </h4>

                    <div className="space-y-2.5">
                      {feedback.corrections.map((item, idx) => {
                        const cat =
                          CATEGORY_BADGES[item.category] ||
                          CATEGORY_BADGES.naturalness;
                        return (
                          <div
                            key={idx}
                            className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-3.5 space-y-2"
                          >
                            <span
                              className={`inline-block text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${cat.className}`}
                            >
                              {cat.label}
                            </span>

                            <div className="space-y-1 text-xs sm:text-sm select-text">
                              <div className="text-rose-600/90 line-through decoration-rose-300">
                                {item.original}
                              </div>
                              <div className="flex items-start space-x-1.5 text-emerald-700 font-bold">
                                <ArrowRight className="w-4 h-4 flex-shrink-0 mt-0.5" />
                                <span>{item.corrected}</span>
                              </div>
                            </div>

                            <p className="text-xs text-slate-600 pt-1.5 border-t border-slate-200/60 leading-relaxed select-text">
                              {item.explanationJa}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {feedback.modelAnswerEn && (
                  <div className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-5 shadow-2xs space-y-2.5">
                    <span className="inline-block text-xs font-extrabold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full">
                      模範解答（Model Answer）
                    </span>

                    <p className="text-sm sm:text-base leading-[1.85] font-medium text-slate-900">
                      {renderInteractiveText(
                        feedback.modelAnswerEn,
                        targetTermsList
                      )}
                    </p>

                    {feedback.modelAnswerJa && (
                      <p className="text-xs text-slate-500 pt-2 border-t border-slate-100 leading-relaxed select-text">
                        {feedback.modelAnswerJa}
                      </p>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>

      {/* ライティングシートの上に重ねて表示できるAI辞書 */}
      <DictionarySheet
        targetWord={dictTarget?.word ?? null}
        contextSentence={dictTarget?.sentence}
        settings={settings}
        decks={decks}
        cards={cards}
        onClose={() => setDictTarget(null)}
        onAddWordToDeck={onAddWordToDeck}
        zIndexClass="z-[60]"
      />
    </>
  );
};
