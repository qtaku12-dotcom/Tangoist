import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { State } from 'ts-fsrs';
import {
  Send,
  Loader2,
  AlertCircle,
  Settings,
  Plus,
  Languages,
  PenLine,
  RotateCcw,
  RefreshCw,
  Volume2,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Folder,
  Hash,
} from 'lucide-react';
import type {
  AppSettings,
  Deck,
  Flashcard,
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
import { playWebSpeech } from '../services/ttsService';
import { DictionarySheet } from './DictionarySheet';

interface WritingTabProps {
  cards: Flashcard[];
  decks: Deck[];
  settings: AppSettings;
  onAddWordToDeck: (term: string, definition: string, deckId?: string) => void;
  onOpenSidebar: () => void;
  onNavigateToSettings: () => void;
  onNavigateToAdd: () => void;
}

const WRITING_MODEL: StoryModelType = 'gemini-4-hydrogen';

const CATEGORY_BADGES: Record<
  string,
  { label: string; className: string }
> = {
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

export const WritingTab: React.FC<WritingTabProps> = ({
  cards,
  decks,
  settings,
  onAddWordToDeck,
  onOpenSidebar,
  onNavigateToSettings,
  onNavigateToAdd,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string>('all');
  const [wordLimit, setWordLimit] = useState<WritingWordLimitType>('30-50');

  const [currentPrompt, setCurrentPrompt] = useState<WritingPrompt | null>(null);
  const [showPromptJa, setShowPromptJa] = useState(false);

  const [userDraft, setUserDraft] = useState('');
  const [feedback, setFeedback] = useState<WritingFeedback | null>(null);

  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState(false);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [dictTarget, setDictTarget] = useState<{
    word: string;
    sentence: string;
  } | null>(null);

  const topScrollRef = useRef<HTMLDivElement | null>(null);
  const requestIdRef = useRef<number>(0);
  const hasAutoLoadedRef = useRef<boolean>(false);

  // 選択されたフォルダ内の「学習済み（New以外）」単語を抽出（なければフォルダ内の全単語にフォールバック）
  const { candidateCards, isFallbackToUnlearned } = useMemo(() => {
    const deckCards =
      selectedDeckId === 'all'
        ? cards
        : cards.filter((c) => c.deckId === selectedDeckId);

    const learned = deckCards.filter(
      (c) => (c.fsrs?.state ?? State.New) !== State.New
    );

    if (learned.length > 0) {
      return { candidateCards: learned, isFallbackToUnlearned: false };
    }
    return { candidateCards: deckCards, isFallbackToUnlearned: true };
  }, [cards, selectedDeckId]);

  // ランダムに1〜3個の単語をピックアップ
  const pickRandomTargetCards = useCallback((pool: Flashcard[]): Flashcard[] => {
    if (pool.length === 0) return [];
    const maxPick = Math.min(3, pool.length);
    const count = Math.floor(Math.random() * maxPick) + 1; // 1 〜 maxPick
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, count);
  }, []);

  // 新しい英語問題文を生成
  const handleCreateNewPrompt = useCallback(
    async (overrideLimit?: WritingWordLimitType) => {
      const reqId = ++requestIdRef.current;
      setErrorMsg(null);
      setFeedback(null);
      setUserDraft('');
      setShowPromptJa(false);

      if (!settings.geminiApiKey?.trim()) {
        setErrorMsg('設定画面で Gemini APIキーを登録してください。');
        return;
      }

      if (candidateCards.length === 0) {
        setCurrentPrompt(null);
        return;
      }

      const picked = pickRandomTargetCards(candidateCards);
      const activeLimit = overrideLimit ?? wordLimit;

      setIsGeneratingPrompt(true);
      try {
        const prompt = await generateWritingPrompt(
          picked,
          activeLimit,
          WRITING_MODEL,
          settings
        );
        if (reqId !== requestIdRef.current) return;
        setCurrentPrompt(prompt);
      } catch (err: any) {
        if (reqId !== requestIdRef.current) return;
        setErrorMsg(err?.message || '問題文の生成に失敗しました。');
      } finally {
        if (reqId === requestIdRef.current) {
          setIsGeneratingPrompt(false);
        }
      }
    },
    [candidateCards, pickRandomTargetCards, settings, wordLimit]
  );

  // 初回表示時に自動で1問目を作成
  useEffect(() => {
    if (cards.length === 0 || hasAutoLoadedRef.current) return;
    hasAutoLoadedRef.current = true;
    handleCreateNewPrompt();
  }, [cards.length, handleCreateNewPrompt]);

  // リアルタイム語数カウント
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

  // 英文を提出してAI添削を実行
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
        WRITING_MODEL,
        settings
      );
      setFeedback(result);
      setTimeout(() => {
        topScrollRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } catch (err: any) {
      setErrorMsg(err?.message || '添削中にエラーが発生しました。');
    } finally {
      setIsEvaluating(false);
    }
  };

  // 問題文・模範解答内のターゲット単語に青いハイライトを適用してレンダリング
  const renderHighlightedText = (
    text: string,
    targetTerms: string[]
  ) => {
    const regexList = targetTerms
      .map((term) => term.trim())
      .filter(Boolean)
      .map((term) => {
        const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const stem =
          term.length > 4 ? escaped.slice(0, escaped.length - 1) : escaped;
        return new RegExp(`^${stem}[a-zA-Z'-]*$`, 'i');
      });

    const tokens = text.split(/(\s+)/);
    return tokens.map((token, idx) => {
      if (/^\s+$/.test(token)) {
        return <React.Fragment key={idx}>{token}</React.Fragment>;
      }
      const pureWord = token.replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '');
      const isTarget =
        Boolean(pureWord) && regexList.some((re) => re.test(pureWord));

      return (
        <span
          key={idx}
          onClick={() => {
            if (pureWord) {
              setDictTarget({ word: pureWord, sentence: text });
            }
          }}
          title="タップしてAI辞書を開く"
          className={`cursor-pointer transition ${
            isTarget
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

  return (
    <div className="h-[100dvh] flex flex-col bg-slate-50 select-none overflow-hidden">
      {/* ヘッダー：フォルダ選択・語数指定・問題更新 */}
      <header className="bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3 sm:px-6 py-2.5 flex-shrink-0 z-30">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2 min-w-0">
            <button
              type="button"
              onClick={onOpenSidebar}
              className="md:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition active:scale-95 flex-shrink-0"
              aria-label="サイドバーを開く"
            >
              <span className="flex flex-col space-y-1.5 w-4">
                <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
                <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
              </span>
            </button>

            <h1 className="hidden md:flex items-center space-x-2 text-base font-black text-slate-900 tracking-tight pr-2">
              <PenLine className="w-4 h-4 text-blue-600" />
              <span>ライティング</span>
            </h1>

            {/* フォルダ選択ピル */}
            <div className="relative flex items-center">
              <Folder className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="出題フォルダ"
                value={selectedDeckId}
                onChange={(e) => {
                  setSelectedDeckId(e.target.value);
                  setTimeout(() => handleCreateNewPrompt(), 0);
                }}
                className="bg-slate-100 hover:bg-slate-200/70 border border-slate-200/80 rounded-xl pl-7 pr-2.5 py-1.5 text-xs font-bold text-slate-800 outline-none max-w-[140px] sm:max-w-[180px] truncate transition cursor-pointer"
              >
                <option value="all">すべてのフォルダ</option>
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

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
          </div>

          {/* 次の問題ボタン */}
          {cards.length > 0 && (
            <button
              type="button"
              onClick={() => handleCreateNewPrompt()}
              disabled={isGeneratingPrompt || isEvaluating}
              className="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold shadow-2xs transition active:scale-95 flex-shrink-0"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  isGeneratingPrompt ? 'animate-spin' : ''
                }`}
              />
              <span>別の問題</span>
            </button>
          )}
        </div>
      </header>

      {/* メインコンテンツ領域 */}
      <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 sm:py-6 pb-24">
        <div ref={topScrollRef} className="max-w-3xl mx-auto space-y-5">
          {cards.length === 0 ? (
            <div className="min-h-[60vh] flex flex-col items-center justify-center text-center bg-white border border-slate-200/80 rounded-3xl p-8">
              <PenLine className="w-12 h-12 text-blue-200 mb-3" />
              <p className="text-base font-bold text-slate-800">
                まずは単語を追加しましょう
              </p>
              <p className="text-xs text-slate-500 mt-1 mb-5 max-w-xs leading-relaxed">
                学習した単語を含む英語ライティング問題を作成し、AIが丁寧に添削します
              </p>
              <button
                type="button"
                onClick={onNavigateToAdd}
                className="px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center space-x-2 shadow-md shadow-blue-600/20 transition active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>新規作成で単語を追加</span>
              </button>
            </div>
          ) : (
            <>
              {/* エラー表示 */}
              {errorMsg && (
                <div className="bg-white border border-rose-200 rounded-2xl p-4 shadow-xs flex items-start justify-between gap-3 text-xs text-rose-700">
                  <div className="flex items-start space-x-2">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{errorMsg}</span>
                  </div>
                  {!settings.geminiApiKey?.trim() ? (
                    <button
                      type="button"
                      onClick={onNavigateToSettings}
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

              {/* 1. 問題文カード（すべて英語 ＋ 学習済み単語1〜3語の青ハイライト） */}
              <section className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                    <span className="text-[11px] font-extrabold text-blue-700 bg-blue-50 border border-blue-200/80 px-2.5 py-0.5 rounded-full">
                      {currentPrompt?.topicType || 'Writing Prompt'}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      {WORD_LIMIT_LABELS[wordLimit].label}
                    </span>
                    {isFallbackToUnlearned && (
                      <span className="text-[10px] font-medium text-amber-600">
                        ※学習済み単語がないため未学習単語から出題中
                      </span>
                    )}
                  </div>

                  {currentPrompt && (
                    <div className="flex items-center space-x-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          playWebSpeech(
                            currentPrompt.promptEn,
                            settings.speechRate
                          )
                        }
                        className="p-2 rounded-full border border-slate-200 text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition"
                        title="問題文を読み上げる"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      {currentPrompt.promptJa && (
                        <button
                          type="button"
                          onClick={() => setShowPromptJa((prev) => !prev)}
                          className={`p-2 rounded-full border transition ${
                            showPromptJa
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                          }`}
                          title="問題文の和訳を表示"
                        >
                          <Languages className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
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
                    {/* 英語問題文（ターゲット単語を青ハイライト） */}
                    <p className="text-base sm:text-lg leading-[1.85] font-semibold text-slate-900 select-text">
                      {renderHighlightedText(
                        currentPrompt.promptEn,
                        targetTermsList
                      )}
                    </p>

                    {showPromptJa && currentPrompt.promptJa && (
                      <p className="text-xs sm:text-sm text-slate-600 pt-3 border-t border-slate-100 leading-relaxed select-text">
                        {currentPrompt.promptJa}
                      </p>
                    )}

                    {/* 出題に含まれた単語チップ一覧 */}
                    <div className="pt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-bold text-slate-400 mr-1">
                        含まれる単語:
                      </span>
                      {currentPrompt.targetWords.map((tw) => (
                        <button
                          key={tw.id}
                          type="button"
                          onClick={() =>
                            setDictTarget({
                              word: tw.term,
                              sentence: currentPrompt.promptEn,
                            })
                          }
                          className="inline-flex items-center space-x-1 text-xs font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 px-2.5 py-1 rounded-lg transition"
                        >
                          <span>{tw.term}</span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
              </section>

              {/* 2. 英文ライティング入力エリア */}
              {currentPrompt && !isGeneratingPrompt && (
                <section className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-slate-800">
                      あなたの回答（英語）
                    </span>

                    {/* リアルタイム語数カウンター */}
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
                    rows={5}
                    placeholder="Write your response in English here..."
                    className="w-full bg-slate-50 focus:bg-white border border-slate-200 focus:border-blue-600 rounded-2xl p-4 text-sm sm:text-base leading-relaxed text-slate-900 placeholder-slate-400 outline-none transition resize-y select-text"
                  />

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-slate-400">
                      ※ 問題文中の青い単語をタップすると意味を確認できます
                    </span>

                    <button
                      type="button"
                      onClick={handleSubmitWriting}
                      disabled={!userDraft.trim() || isEvaluating}
                      className="px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs sm:text-sm font-bold flex items-center space-x-2 shadow-md shadow-blue-600/20 transition active:scale-95"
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

              {/* 3. AI添削結果セクション（添削に注力した詳細レポート） */}
              {feedback && (
                <section className="space-y-4 animate-fade-in">
                  {/* 3-1. スコア＆総評カード */}
                  <div className="bg-white border border-blue-200/80 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                      <div className="flex items-center space-x-2.5">
                        <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center">
                          <Sparkles className="w-5 h-5" />
                        </div>
                        <div>
                          <h2 className="text-sm sm:text-base font-black text-slate-900">
                            AIライティング添削レポート
                          </h2>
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
                        <div className="text-3xl font-black font-mono text-blue-600 leading-none">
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

                  {/* 3-2. 添削後の自然な英文（フルテキスト） */}
                  <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center space-x-1.5 text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>添削後の英文（自然な表現に修正）</span>
                      </span>

                      <button
                        type="button"
                        onClick={() =>
                          playWebSpeech(
                            feedback.correctedFullText,
                            settings.speechRate
                          )
                        }
                        className="p-2 rounded-full border border-slate-200 text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition"
                        title="添削後の英文を読み上げる"
                      >
                        <Volume2 className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-sm sm:text-base leading-[1.85] font-medium text-slate-900 bg-slate-50/80 border border-slate-100 rounded-2xl p-4 select-text">
                      {renderHighlightedText(
                        feedback.correctedFullText,
                        targetTermsList
                      )}
                    </p>
                  </div>

                  {/* 3-3. 個別の添削ポイント（Before → After ＋ 解説） */}
                  {feedback.corrections.length > 0 && (
                    <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-3.5">
                      <h3 className="text-xs sm:text-sm font-extrabold text-slate-900">
                        改善ポイント詳細（{feedback.corrections.length}件）
                      </h3>

                      <div className="space-y-3">
                        {feedback.corrections.map((item, idx) => {
                          const cat =
                            CATEGORY_BADGES[item.category] ||
                            CATEGORY_BADGES.naturalness;
                          return (
                            <div
                              key={idx}
                              className="bg-slate-50/80 border border-slate-200/70 rounded-2xl p-4 space-y-2"
                            >
                              <div className="flex items-center justify-between">
                                <span
                                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${cat.className}`}
                                >
                                  {cat.label}
                                </span>
                              </div>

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

                  {/* 3-4. ネイティブ模範解答 */}
                  {feedback.modelAnswerEn && (
                    <div className="bg-white border border-slate-200/80 rounded-3xl p-5 sm:p-6 shadow-2xs space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-extrabold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full">
                          模範解答（Model Answer）
                        </span>

                        <button
                          type="button"
                          onClick={() =>
                            playWebSpeech(
                              feedback.modelAnswerEn,
                              settings.speechRate
                            )
                          }
                          className="p-2 rounded-full border border-slate-200 text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition"
                          title="模範解答を読み上げる"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </div>

                      <p className="text-sm sm:text-base leading-[1.85] font-medium text-slate-900 select-text">
                        {renderHighlightedText(
                          feedback.modelAnswerEn,
                          targetTermsList
                        )}
                      </p>

                      {feedback.modelAnswerJa && (
                        <p className="text-xs text-slate-500 pt-2.5 border-t border-slate-100 leading-relaxed select-text">
                          {feedback.modelAnswerJa}
                        </p>
                      )}
                    </div>
                  )}

                  {/* 次の問題へ進むアクション */}
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={() => handleCreateNewPrompt()}
                      className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold flex items-center justify-center space-x-2 shadow-md transition active:scale-95"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>次の問題に挑戦する</span>
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      {/* 単語タップ時のAI辞書ボトムシート */}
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
