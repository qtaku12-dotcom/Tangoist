import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { State } from 'ts-fsrs';
import {
  ChevronDown,
  Check,
  Send,
  Loader2,
  AlertCircle,
  Settings,
  Plus,
  Layers,
  BookOpen,
  Languages,
  MessageCircle,
  RotateCcw,
  Bot,
} from 'lucide-react';
import type {
  AppSettings,
  Deck,
  Flashcard,
  StoryModelType,
  TalkRound,
} from '../types';
import { generateTalkQuestion } from '../services/talkService';
import { DictionarySheet } from './DictionarySheet';

interface TalkTabProps {
  cards: Flashcard[];
  decks: Deck[];
  rounds: TalkRound[];
  settings: AppSettings;
  onRoundCreated: (newRound: TalkRound, replacedRoundId?: string) => void;
  onRoundAnswered: (roundId: string, choiceIdx: number) => void;
  onRemoveUnansweredRound: (roundId: string) => void;
  onAddWordToDeck: (term: string, definition: string, deckId?: string) => void;
  onOpenSidebar: () => void;
  onNavigateToSettings: () => void;
  onNavigateToAdd: () => void;
}

const FIXED_TALK_MODEL: StoryModelType = 'gemini-3.5-flash-lite';

const STATE_OPTIONS: { value: State | 'all'; label: string }[] = [
  { value: 'all', label: 'すべて' },
  { value: State.New, label: '新規' },
  { value: State.Learning, label: '学習中' },
  { value: State.Review, label: '復習' },
  { value: State.Relearning, label: '再学習' },
];

export const TalkTab: React.FC<TalkTabProps> = ({
  cards,
  decks,
  rounds,
  settings,
  onRoundCreated,
  onRoundAnswered,
  onRemoveUnansweredRound,
  onAddWordToDeck,
  onOpenSidebar,
  onNavigateToSettings,
  onNavigateToAdd,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [selectedState, setSelectedState] = useState<State>(State.New);
  const [useAllStates, setUseAllStates] = useState<boolean>(false);
  const [isFilterMenuOpen, setIsFilterMenuOpen] = useState(false);
  const [isStateSubMenuOpen, setIsStateSubMenuOpen] = useState(false);

  // 辞書ポップアップ用ステート
  const [dictTarget, setDictTarget] = useState<{
    word: string;
    sentence: string;
  } | null>(null);

  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTranslations, setShowTranslations] = useState<Record<string, boolean>>({});

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const isInitialScrollRef = useRef<boolean>(true);
  const lastPickedCardIdRef = useRef<string | null>(
    rounds.length > 0 ? rounds[rounds.length - 1].question.targetCard.id : null
  );
  const roundsRef = useRef<TalkRound[]>(rounds);
  roundsRef.current = rounds;

  const prevFilterKeyRef = useRef<string | null>(null);
  const requestIdRef = useRef<number>(0);

  const closeAllMenus = useCallback(() => {
    setIsFilterMenuOpen(false);
    setIsStateSubMenuOpen(false);
  }, []);

  const filteredCards = useMemo(() => {
    return cards.filter((card) => {
      const matchDeck =
        selectedDeckId === null || card.deckId === selectedDeckId;
      if (!matchDeck) return false;
      if (useAllStates) return true;
      const cardState = card.fsrs?.state ?? State.New;
      return cardState === selectedState;
    });
  }, [cards, selectedDeckId, selectedState, useAllStates]);

  const getMatchingCountForDeck = useCallback(
    (deckId: string | null) => {
      return cards.filter((c) => {
        const matchDeck = deckId === null || c.deckId === deckId;
        if (!matchDeck) return false;
        if (useAllStates) return true;
        return (c.fsrs?.state ?? State.New) === selectedState;
      }).length;
    },
    [cards, selectedState, useAllStates]
  );

  const getMatchingCountForState = useCallback(
    (stateVal: State | 'all') => {
      return cards.filter((c) => {
        const matchDeck = selectedDeckId === null || c.deckId === selectedDeckId;
        if (!matchDeck) return false;
        if (stateVal === 'all') return true;
        return (c.fsrs?.state ?? State.New) === stateVal;
      }).length;
    },
    [cards, selectedDeckId]
  );

  const selectedDeckName = useMemo(() => {
    if (selectedDeckId === null) return 'すべての単語帳';
    return decks.find((d) => d.id === selectedDeckId)?.name || 'すべての単語帳';
  }, [decks, selectedDeckId]);

  const currentStateLabel = useMemo(() => {
    if (useAllStates) return 'すべて';
    return (
      STATE_OPTIONS.find((s) => s.value === selectedState)?.label || '新規'
    );
  }, [selectedState, useAllStates]);

  useEffect(() => {
    if (isInitialScrollRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
      isInitialScrollRef.current = false;
    } else {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [rounds.length, isGenerating, errorMsg]);

  const loadNextQuestion = useCallback(
    async (customPool?: Flashcard[], replacePending = false) => {
      const pool = customPool ?? filteredCards;
      const reqId = ++requestIdRef.current;
      setErrorMsg(null);

      const currentRounds = roundsRef.current;
      const pendingRound =
        replacePending &&
        currentRounds.length > 0 &&
        currentRounds[currentRounds.length - 1].selectedChoiceIdx === null
          ? currentRounds[currentRounds.length - 1]
          : undefined;

      if (!settings.geminiApiKey?.trim()) {
        setIsGenerating(false);
        setErrorMsg('設定画面で Gemini APIキーを登録してください。');
        return;
      }

      if (pool.length === 0) {
        setIsGenerating(false);
        if (pendingRound) {
          onRemoveUnansweredRound(pendingRound.id);
        }
        setErrorMsg(
          `「${selectedDeckName}（${currentStateLabel}）」に該当する単語がありません。右上の設定ボタンから別のフォルダまたはステータスを選択してください。`
        );
        return;
      }

      const candidates =
        pool.length > 1
          ? pool.filter((c) => c.id !== lastPickedCardIdRef.current)
          : pool;
      const randomCard =
        candidates[Math.floor(Math.random() * candidates.length)];
      lastPickedCardIdRef.current = randomCard.id;

      setIsGenerating(true);
      try {
        const question = await generateTalkQuestion(
          randomCard,
          FIXED_TALK_MODEL,
          settings
        );
        if (reqId !== requestIdRef.current) return;

        const newRound: TalkRound = {
          id: question.id,
          question,
          selectedChoiceIdx: null,
          createdAt: question.createdAt,
        };

        onRoundCreated(newRound, pendingRound?.id);
      } catch (err: any) {
        if (reqId !== requestIdRef.current) return;
        setErrorMsg(err?.message || 'メッセージの生成に失敗しました。');
      } finally {
        if (reqId === requestIdRef.current) {
          setIsGenerating(false);
        }
      }
    },
    [
      filteredCards,
      settings,
      selectedDeckName,
      currentStateLabel,
      onRoundCreated,
      onRemoveUnansweredRound,
    ]
  );

  const filterKey = `${selectedDeckId ?? 'all'}-${
    useAllStates ? 'all' : selectedState
  }`;

  useEffect(() => {
    if (cards.length === 0) return;

    if (prevFilterKeyRef.current === null) {
      prevFilterKeyRef.current = filterKey;
      const lastRound = roundsRef.current[roundsRef.current.length - 1];
      const hasPending = lastRound && lastRound.selectedChoiceIdx === null;
      if (!hasPending) {
        loadNextQuestion(filteredCards, false);
      }
      return;
    }

    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey;
      loadNextQuestion(filteredCards, true);
    }
  }, [cards.length, filterKey, filteredCards, loadNextQuestion]);

  const activeRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
  const isWaitingReply =
    Boolean(activeRound) &&
    activeRound?.selectedChoiceIdx === null &&
    !isGenerating;

  const handleSelectChoice = (choiceIdx: number) => {
    if (!activeRound || activeRound.selectedChoiceIdx !== null) return;

    onRoundAnswered(activeRound.id, choiceIdx);
    loadNextQuestion(undefined, false);
  };

  const toggleTranslation = (questionId: string) => {
    setShowTranslations((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

  // 文中の各単語をタップ可能にしつつ、ターゲット単語をハイライト表示
  const renderInteractiveWords = (text: string, targetTerm?: string) => {
    const cleanTerm = targetTerm?.trim() || '';
    let highlightRegex: RegExp | null = null;
    if (cleanTerm) {
      const escaped = cleanTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const stem =
        cleanTerm.length > 4 ? escaped.slice(0, escaped.length - 1) : escaped;
      highlightRegex = new RegExp(`^${stem}[a-zA-Z']*$`, 'i');
    }

    const parts = text.split(/(\s+)/);
    return parts.map((part, i) => {
      if (/^\s+$/.test(part)) {
        return <React.Fragment key={i}>{part}</React.Fragment>;
      }
      const pureWord = part.replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '');
      const isHighlighted = Boolean(
        highlightRegex && pureWord && highlightRegex.test(pureWord)
      );

      return (
        <span
          key={i}
          onClick={(e) => {
            e.stopPropagation();
            if (pureWord) {
              setDictTarget({ word: pureWord, sentence: text });
            }
          }}
          title="タップしてAI辞書を開く"
          className={`cursor-pointer rounded px-0.5 -mx-0.5 hover:bg-blue-200/60 transition ${
            isHighlighted
              ? 'font-extrabold text-blue-600 underline decoration-blue-400 decoration-2 underline-offset-4'
              : ''
          }`}
        >
          {part}
        </span>
      );
    });
  };

  return (
    <div className="h-[100dvh] flex flex-col bg-white select-none overflow-hidden relative">
      {isFilterMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={closeAllMenus}
        />
      )}

      <div className="pointer-events-none absolute top-0 left-0 right-0 h-28 bg-gradient-to-b from-white via-white/80 to-transparent z-20" />

      <div className="pointer-events-none absolute top-3.5 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center">
        <div className="w-14 h-14 rounded-full bg-gradient-to-br from-blue-600 to-indigo-600 border-2 border-white shadow-lg shadow-slate-900/12 flex items-center justify-center text-white">
          <Bot className="w-7 h-7 stroke-[2.1]" />
        </div>
        <span className="-mt-2 px-2.5 py-0.5 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-2xs text-[11px] font-extrabold text-slate-800 tracking-tight">
          AI Tutor
        </span>
      </div>

      <button
        type="button"
        onClick={() => {
          closeAllMenus();
          onOpenSidebar();
        }}
        className="md:hidden absolute top-3.5 left-3.5 sm:left-5 z-40 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-md shadow-slate-900/8 flex items-center justify-center text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition active:scale-95"
        aria-label="サイドバーを開く"
      >
        <span className="flex flex-col space-y-1.5 w-4">
          <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
          <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
        </span>
      </button>

      <div className="absolute top-3.5 right-3.5 sm:right-5 z-40">
        <button
          type="button"
          onClick={() => {
            setIsFilterMenuOpen((prev) => !prev);
          }}
          className={`w-11 h-11 rounded-full backdrop-blur-md border shadow-md shadow-slate-900/8 flex items-center justify-center transition active:scale-95 ${
            isFilterMenuOpen
              ? 'bg-blue-600 text-white border-blue-600'
              : 'bg-white/95 text-slate-700 border-slate-200/80 hover:text-blue-600 hover:bg-blue-50/90'
          }`}
          aria-label="出題ステータスと対象フォルダを設定"
          title="出題ステータス・対象フォルダ"
        >
          <Settings className="w-5 h-5" />
        </button>

        {isFilterMenuOpen && (
          <div className="absolute right-0 top-full mt-2 w-[290px] sm:w-[320px] bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-900/12 p-3 z-50 animate-fade-in">
            <div className="mb-2.5">
              <div className="px-2 pb-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                出題ステータス
              </div>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsStateSubMenuOpen((prev) => !prev)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-xs font-extrabold transition ${
                    isStateSubMenuOpen
                      ? 'bg-blue-50 border-blue-200 text-blue-700'
                      : 'bg-white hover:bg-blue-50/60 border-slate-200 text-slate-800'
                  }`}
                >
                  <div className="flex items-center space-x-2">
                    <span>ステータス: {currentStateLabel}</span>
                    <span className="text-[11px] font-mono font-semibold text-slate-400">
                      ({filteredCards.length}語)
                    </span>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-200 ${
                      isStateSubMenuOpen
                        ? 'rotate-180 text-blue-600'
                        : 'text-slate-400'
                    }`}
                  />
                </button>

                {isStateSubMenuOpen && (
                  <div className="mt-1.5 bg-white border border-slate-200 rounded-2xl p-1.5 space-y-0.5 shadow-sm">
                    {STATE_OPTIONS.map((st) => {
                      const isSelected =
                        st.value === 'all'
                          ? useAllStates
                          : !useAllStates && selectedState === st.value;
                      const count = getMatchingCountForState(st.value);

                      return (
                        <button
                          key={String(st.value)}
                          type="button"
                          onClick={() => {
                            if (st.value === 'all') {
                              setUseAllStates(true);
                            } else {
                              setUseAllStates(false);
                              setSelectedState(st.value);
                            }
                            setIsStateSubMenuOpen(false);
                          }}
                          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs transition ${
                            isSelected
                              ? 'bg-blue-600 text-white font-bold'
                              : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700 font-medium'
                          }`}
                        >
                          <span>{st.label}</span>
                          <div className="flex items-center space-x-2">
                            <span
                              className={`text-[11px] font-mono ${
                                isSelected ? 'text-blue-100' : 'text-slate-400'
                              }`}
                            >
                              {count}語
                            </span>
                            {isSelected && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="my-2 border-t border-slate-100" />

            <div className="px-2 pb-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              対象フォルダ
            </div>
            <div className="max-h-56 overflow-y-auto space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setSelectedDeckId(null);
                  closeAllMenus();
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left transition ${
                  selectedDeckId === null
                    ? 'bg-blue-50 text-blue-700'
                    : 'hover:bg-blue-50/60 text-slate-800'
                }`}
              >
                <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                  <span className="w-4 flex items-center justify-center flex-shrink-0">
                    {selectedDeckId === null && (
                      <Check className="w-4 h-4 text-blue-600 stroke-[2.5]" />
                    )}
                  </span>
                  <Layers className="w-4 h-4 text-blue-500 flex-shrink-0" />
                  <span className="text-xs font-bold truncate">
                    すべての単語帳
                  </span>
                </div>
                <span className="text-xs font-mono text-slate-400 flex-shrink-0">
                  {getMatchingCountForDeck(null)}語
                </span>
              </button>

              {decks.map((d) => {
                const isSelected = selectedDeckId === d.id;
                const count = getMatchingCountForDeck(d.id);
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setSelectedDeckId(d.id);
                      closeAllMenus();
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left transition ${
                      isSelected
                        ? 'bg-blue-50 text-blue-700'
                        : 'hover:bg-blue-50/60 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center space-x-2.5 min-w-0 pr-2">
                      <span className="w-4 flex items-center justify-center flex-shrink-0">
                        {isSelected && (
                          <Check className="w-4 h-4 text-blue-600 stroke-[2.5]" />
                        )}
                      </span>
                      <BookOpen className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      <span className="text-xs font-medium truncate">
                        {d.name}
                      </span>
                    </div>
                    <span className="text-xs font-mono text-slate-400 flex-shrink-0">
                      {count}語
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 中央：対話タイムライン */}
      <main className="flex-1 overflow-y-auto bg-white px-3 sm:px-6 pt-28 pb-6">
        <div className="max-w-2xl mx-auto space-y-5">
          {cards.length === 0 && rounds.length === 0 ? (
            <div className="min-h-[50vh] flex flex-col items-center justify-center text-center px-4">
              <MessageCircle className="w-12 h-12 text-blue-200 mb-3" />
              <p className="text-base font-bold text-slate-800">
                まずは単語を追加しましょう
              </p>
              <p className="text-xs text-slate-500 mt-1 mb-5 max-w-xs leading-relaxed">
                登録した単語を使ってチャット形式の英会話クイズを行えます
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
            rounds.map((round) => {
              const { question, selectedChoiceIdx } = round;
              const isAnswered = selectedChoiceIdx !== null;
              const chosen =
                selectedChoiceIdx !== null
                  ? question.choices[selectedChoiceIdx]
                  : null;
              const correctChoice = question.choices.find((c) => c.isCorrect);
              const showJa = Boolean(showTranslations[question.id]);

              return (
                <div key={round.id} className="space-y-3.5">
                  {/* 1. 相手の出題メッセージ */}
                  <div className="flex items-end justify-start space-x-1.5">
                    <div className="max-w-[85%] sm:max-w-[78%] bg-slate-100 text-slate-900 rounded-2xl rounded-tl-xs px-4 py-3 border border-slate-200/70">
                      <p className="text-sm sm:text-[15px] leading-relaxed font-medium select-text">
                        {renderInteractiveWords(
                          question.partnerEn,
                          question.targetCard.term
                        )}
                      </p>
                      {showJa && question.partnerJa && (
                        <p className="text-xs text-slate-600 mt-2 pt-2 border-t border-slate-200/80 leading-relaxed select-text">
                          {question.partnerJa}
                        </p>
                      )}
                    </div>

                    {isAnswered && (
                      <button
                        type="button"
                        onClick={() => toggleTranslation(question.id)}
                        className={`p-1.5 rounded-full border transition flex-shrink-0 ${
                          showJa
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-blue-600 border-blue-200 hover:bg-blue-50'
                        }`}
                        title="日本語訳を表示"
                      >
                        <Languages className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {/* 2. 自分の返答メッセージ */}
                  {isAnswered && chosen && (
                    <>
                      <div className="flex flex-col items-end">
                        <div className="max-w-[85%] sm:max-w-[78%] bg-blue-100/75 text-slate-900 rounded-2xl rounded-tr-xs px-4 py-3 border border-blue-200/80">
                          <p className="text-sm sm:text-[15px] leading-relaxed font-semibold select-text">
                            {renderInteractiveWords(chosen.en)}
                          </p>
                          {showJa && chosen.ja && (
                            <p className="text-xs text-slate-600 mt-1.5 pt-1.5 border-t border-blue-200/70 leading-relaxed select-text">
                              {chosen.ja}
                            </p>
                          )}
                        </div>

                        <div className="-mt-2 mr-3 z-10 bg-white border border-slate-200 rounded-full px-2 py-0.5 shadow-2xs text-sm leading-none">
                          {chosen.isCorrect ? '👍' : '❌'}
                        </div>
                      </div>

                      {/* 3. 解説メッセージ */}
                      <div className="flex justify-start">
                        <div className="max-w-[85%] sm:max-w-[78%] bg-slate-100 text-slate-900 rounded-2xl rounded-tl-xs px-4 py-3 border border-slate-200/70 space-y-2 text-xs sm:text-[13px]">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold text-slate-900">
                              {chosen.isCorrect
                                ? '👍 正解！自然な返答です。'
                                : '❌ おしい！文脈に合わない返答です。'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setDictTarget({
                                  word: question.targetCard.term,
                                  sentence: question.partnerEn,
                                })
                              }
                              className="text-[11px] font-bold bg-white hover:bg-blue-50 text-blue-700 border border-blue-200/80 px-2.5 py-0.5 rounded-full transition"
                            >
                              {question.targetCard.term}：{question.targetCard.definition}
                            </button>
                          </div>

                          {!chosen.isCorrect && correctChoice && (
                            <div className="pt-1.5 border-t border-slate-200/80 text-slate-800 leading-relaxed select-text">
                              <span className="font-bold text-blue-600">
                                最適な返答:{' '}
                              </span>
                              <span className="font-semibold">
                                {renderInteractiveWords(correctChoice.en)}
                              </span>
                              {showJa && correctChoice.ja && (
                                <span className="text-slate-600 block sm:inline sm:ml-1">
                                  （{correctChoice.ja}）
                                </span>
                              )}
                            </div>
                          )}

                          {question.explanationJa && (
                            <p className="text-slate-600 leading-relaxed pt-1 border-t border-slate-200/80 select-text">
                              {question.explanationJa}
                            </p>
                          )}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}

          {isGenerating && (
            <div className="flex justify-start">
              <div className="bg-slate-100 rounded-2xl rounded-tl-xs px-4 py-3 border border-slate-200/70 flex items-center space-x-2 text-xs font-bold text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>メッセージを入力中...</span>
              </div>
            </div>
          )}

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
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center space-x-1 flex-shrink-0 transition active:scale-95"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>設定へ</span>
                </button>
              ) : filteredCards.length > 0 ? (
                <button
                  type="button"
                  onClick={() => loadNextQuestion()}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center space-x-1 flex-shrink-0 transition active:scale-95"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>再試行</span>
                </button>
              ) : null}
            </div>
          )}

          <div ref={chatEndRef} />
        </div>
      </main>

      {isWaitingReply && activeRound && (
        <footer className="bg-white border-t border-slate-200/80 px-3 sm:px-6 py-3 flex-shrink-0 z-20">
          <div className="max-w-2xl mx-auto w-full">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeRound.question.choices.map((choice, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectChoice(idx)}
                  className="group flex items-center justify-between text-left bg-white hover:bg-blue-50 border border-blue-200 hover:border-blue-600 rounded-2xl px-3.5 py-2.5 shadow-2xs transition active:scale-[0.99]"
                >
                  <span className="text-xs sm:text-[13px] font-semibold text-slate-800 group-hover:text-blue-700 leading-snug pr-2">
                    {choice.en}
                  </span>
                  <span className="w-6 h-6 rounded-full bg-blue-600 group-hover:bg-blue-700 text-white flex items-center justify-center flex-shrink-0 transition">
                    <Send className="w-3 h-3" />
                  </span>
                </button>
              ))}
            </div>
          </div>
        </footer>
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

