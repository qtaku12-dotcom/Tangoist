// src/components/TalkTab.tsx
import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { State } from 'ts-fsrs';
import {
  Menu,
  ChevronDown,
  Check,
  Volume2,
  Send,
  Loader2,
  AlertCircle,
  Settings,
  Plus,
  Layers,
  BookOpen,
  Bot,
  CheckCircle2,
  XCircle,
  Languages,
  MessageCircle,
} from 'lucide-react';
import type {
  AppSettings,
  Deck,
  Flashcard,
  StoryModelType,
  TalkQuestion,
} from '../types';
import { generateTalkQuestion } from '../services/talkService';
import { playWebSpeech } from '../services/ttsService';

interface TalkTabProps {
  cards: Flashcard[];
  decks: Deck[];
  settings: AppSettings;
  onOpenSidebar: () => void;
  onNavigateToSettings: () => void;
  onNavigateToAdd: () => void;
}

interface ChatRound {
  question: TalkQuestion;
  selectedChoiceIdx: number | null;
  answeredAt?: string;
}

const MODEL_OPTIONS: { value: StoryModelType; label: string; shortLabel: string }[] = [
  {
    value: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    shortLabel: '3.5 Flash-Lite',
  },
  {
    value: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    shortLabel: '4 Hydrogen',
  },
  {
    value: 'gemini-4-neon',
    label: 'Gemini 4 Neon',
    shortLabel: '4 Neon',
  },
  {
    value: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    shortLabel: '4 Carbon',
  },
];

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
  settings,
  onOpenSidebar,
  onNavigateToSettings,
  onNavigateToAdd,
}) => {
  // 左ドロップダウン：Geminiモデル選定
  const [selectedModel, setSelectedModel] =
    useState<StoryModelType>('gemini-4-hydrogen');
  const [isModelMenuOpen, setIsModelMenuOpen] = useState(false);

  // 右ドロップダウン：フォルダ選定 ＆ 内部ドロップダウン（ステータス選定）
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [selectedState, setSelectedState] = useState<State>(State.New);
  const [useAllStates, setUseAllStates] = useState<boolean>(false);
  const [isFolderMenuOpen, setIsFolderMenuOpen] = useState(false);
  const [isStateSubMenuOpen, setIsStateSubMenuOpen] = useState(false);

  // チャット進行管理
  const [rounds, setRounds] = useState<ChatRound[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showTranslations, setShowTranslations] = useState<Record<string, boolean>>({});

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const lastPickedCardIdRef = useRef<string | null>(null);
  const initialLoadedRef = useRef<boolean>(false);

  const closeAllMenus = useCallback(() => {
    setIsModelMenuOpen(false);
    setIsFolderMenuOpen(false);
    setIsStateSubMenuOpen(false);
  }, []);

  // 現在のフォルダ＆ステータス条件に合致する単語一覧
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

  // フォルダごとの該当単語数カウント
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

  // 選択中フォルダ内での各ステータスの単語数カウント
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

  const currentModelOption = useMemo(
    () =>
      MODEL_OPTIONS.find((m) => m.value === selectedModel) || MODEL_OPTIONS[1],
    [selectedModel]
  );

  // 最新のメッセージへ自動スクロール
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [rounds, isGenerating]);

  // ランダムに単語を1つ選んで新しいトークメッセージを生成
  const loadNextQuestion = useCallback(
    async (customPool?: Flashcard[]) => {
      const pool = customPool ?? filteredCards;
      setErrorMsg(null);

      if (!settings.geminiApiKey?.trim()) {
        setErrorMsg('設定画面で Gemini APIキーを登録してください。');
        return;
      }

      if (pool.length === 0) {
        setErrorMsg(
          `「${selectedDeckName}（${currentStateLabel}）」に該当する単語がありません。右上のドロップダウンから別のフォルダまたはステータスを選択してください。`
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
          selectedModel,
          settings
        );
        setRounds((prev) => {
          const hasUnanswered =
            prev.length > 0 && prev[prev.length - 1].selectedChoiceIdx === null;
          const base = hasUnanswered ? prev.slice(0, -1) : prev;
          return [...base, { question, selectedChoiceIdx: null }];
        });
      } catch (err: any) {
        setErrorMsg(err?.message || 'メッセージの生成に失敗しました。');
      } finally {
        setIsGenerating(false);
      }
    },
    [
      filteredCards,
      settings,
      selectedModel,
      selectedDeckName,
      currentStateLabel,
    ]
  );

  // 初回表示時に条件を満たしていれば自動で最初のトークを開始
  useEffect(() => {
    if (initialLoadedRef.current) return;
    if (cards.length > 0 && settings.geminiApiKey?.trim()) {
      initialLoadedRef.current = true;
      if (filteredCards.length > 0) {
        loadNextQuestion(filteredCards);
      }
    }
  }, [cards.length, filteredCards, settings.geminiApiKey, loadNextQuestion]);

  const activeRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
  const isWaitingReply =
    Boolean(activeRound) &&
    activeRound?.selectedChoiceIdx === null &&
    !isGenerating;

  const handleSelectChoice = (choiceIdx: number) => {
    if (!activeRound || activeRound.selectedChoiceIdx !== null) return;
    const nowTime = new Date().toLocaleTimeString('ja-JP', {
      hour: '2-digit',
      minute: '2-digit',
    });

    setRounds((prev) =>
      prev.map((r, idx) =>
        idx === prev.length - 1
          ? { ...r, selectedChoiceIdx: choiceIdx, answeredAt: nowTime }
          : r
      )
    );
  };

  const toggleTranslation = (questionId: string) => {
    setShowTranslations((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

  // 文中のターゲット単語をハイライト表示
  const renderHighlightedMessage = (text: string, targetTerm: string) => {
    const cleanTerm = targetTerm.trim();
    if (!cleanTerm) return text;
    const escaped = cleanTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stem =
      cleanTerm.length > 4 ? escaped.slice(0, escaped.length - 1) : escaped;
    const regex = new RegExp(`(\\b${stem}[a-zA-Z']*\\b)`, 'gi');
    const parts = text.split(regex);

    return parts.map((part, i) =>
      regex.test(part) ? (
        <span
          key={i}
          className="font-extrabold text-blue-600 underline decoration-blue-400 decoration-2 underline-offset-4"
        >
          {part}
        </span>
      ) : (
        <React.Fragment key={i}>{part}</React.Fragment>
      )
    );
  };

  return (
    <div className="h-[100dvh] flex flex-col bg-white select-none overflow-hidden relative">
      {/* ドロップダウン展開時のオーバーレイ */}
      {(isModelMenuOpen || isFolderMenuOpen) && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={closeAllMenus}
        />
      )}

      {/* 上部ヘッダー（左：Geminiモデル選定ドロップダウン / 右：フォルダ＆ステータス選定ドロップダウン） */}
      <header className="relative z-40 bg-white border-b border-slate-200/80 px-3 sm:px-6 py-2.5 flex-shrink-0">
        <div className="max-w-3xl mx-auto w-full flex items-center justify-between gap-2 relative">
          {/* 左側：モバイルメニューボタン ＋ Geminiモデル選定ドロップダウン */}
          <div className="flex items-center space-x-1 min-w-0">
            <button
              type="button"
              onClick={() => {
                closeAllMenus();
                onOpenSidebar();
              }}
              className="md:hidden p-2 -ml-1.5 rounded-xl text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition active:scale-95 flex-shrink-0"
              aria-label="サイドバーを開く"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setIsModelMenuOpen((prev) => !prev);
                  setIsFolderMenuOpen(false);
                  setIsStateSubMenuOpen(false);
                }}
                className={`flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-extrabold border transition active:scale-[0.98] ${
                  isModelMenuOpen
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-white hover:bg-blue-50 text-slate-800 border-slate-200 hover:border-blue-200'
                }`}
              >
                <span className="truncate max-w-[110px] sm:max-w-[180px]">
                  {currentModelOption.shortLabel}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${
                    isModelMenuOpen ? 'rotate-180 text-white' : 'text-slate-400'
                  }`}
                />
              </button>

              {isModelMenuOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl shadow-slate-900/10 p-1.5 z-50 animate-fade-in">
                  <div className="px-3 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                    Gemini モデルを選択
                  </div>
                  {MODEL_OPTIONS.map((opt) => {
                    const isSelected = selectedModel === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setSelectedModel(opt.value);
                          setIsModelMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs transition ${
                          isSelected
                            ? 'bg-blue-600 text-white font-bold'
                            : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700 font-medium'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* 右側：対象フォルダ選定ドロップダウン（内部にステータス選択ドロップダウンを内蔵） */}
          <div className="relative min-w-0">
            <button
              type="button"
              onClick={() => {
                setIsFolderMenuOpen((prev) => !prev);
                setIsModelMenuOpen(false);
              }}
              className={`flex items-center space-x-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl text-xs sm:text-sm font-extrabold border transition active:scale-[0.98] max-w-full ${
                isFolderMenuOpen
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-white hover:bg-blue-50 text-slate-800 border-slate-200 hover:border-blue-200'
              }`}
            >
              <span className="truncate max-w-[95px] sm:max-w-[170px]">
                {selectedDeckName}
              </span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md flex-shrink-0 ${
                  isFolderMenuOpen
                    ? 'bg-white/20 text-white'
                    : 'bg-blue-50 text-blue-600 border border-blue-200/60'
                }`}
              >
                {currentStateLabel}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 flex-shrink-0 transition-transform duration-200 ${
                  isFolderMenuOpen ? 'rotate-180 text-white' : 'text-slate-400'
                }`}
              />
            </button>

            {isFolderMenuOpen && (
              <div className="absolute right-0 top-full mt-1.5 w-[290px] sm:w-[320px] bg-white border border-slate-200 rounded-3xl shadow-xl shadow-slate-900/10 p-3 z-50 animate-fade-in">
                {/* 右ドロップダウン内の「もう一つのドロップダウン」（新規 / 学習中 / 復習 / 再学習） */}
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

                {/* 対象フォルダ一覧 */}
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
        </div>
      </header>

      {/* 中央：対話タイムライン（背景：白） */}
      <main className="flex-1 overflow-y-auto bg-white px-3 sm:px-6 py-4">
        <div className="max-w-2xl mx-auto space-y-5">
          {cards.length === 0 ? (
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
          ) : rounds.length === 0 && !isGenerating && !errorMsg ? (
            <div className="min-h-[50vh] flex flex-col items-center justify-center text-center px-4">
              <div className="w-14 h-14 rounded-full bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 mb-3">
                <MessageCircle className="w-7 h-7" />
              </div>
              <p className="text-base font-extrabold text-slate-900">
                英会話トークを始めましょう
              </p>
              <p className="text-xs text-slate-500 mt-1 mb-5">
                対象: {selectedDeckName}（{currentStateLabel}：{filteredCards.length}
                語）
              </p>
              <button
                type="button"
                onClick={() => loadNextQuestion()}
                className="px-6 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-extrabold shadow-md shadow-blue-600/20 transition active:scale-95"
              >
                メッセージを受信する
              </button>
            </div>
          ) : (
            rounds.map((round) => {
              const { question, selectedChoiceIdx, answeredAt } = round;
              const isAnswered = selectedChoiceIdx !== null;
              const chosen =
                selectedChoiceIdx !== null
                  ? question.choices[selectedChoiceIdx]
                  : null;
              const correctChoice = question.choices.find((c) => c.isCorrect);
              const showJa =
                isAnswered || Boolean(showTranslations[question.id]);

              return (
                <div key={question.id} className="space-y-4">
                  {/* 相手（AIパートナー）の吹き出し（左側・白ベース＋枠線） */}
                  <div className="flex items-start space-x-2.5">
                    <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center flex-shrink-0 shadow-xs mt-0.5">
                      <Bot className="w-5 h-5" />
                    </div>

                    <div className="max-w-[82%] sm:max-w-[75%]">
                      <div className="text-[11px] font-bold text-slate-500 mb-1 ml-1">
                        AI Partner
                      </div>
                      <div className="flex items-end space-x-1.5">
                        <div className="bg-white text-slate-900 rounded-2xl rounded-tl-xs px-4 py-3 shadow-xs border border-slate-200">
                          <p className="text-sm sm:text-[15px] leading-relaxed font-medium select-text">
                            {renderHighlightedMessage(
                              question.partnerEn,
                              question.targetCard.term
                            )}
                          </p>
                          {showJa && question.partnerJa && (
                            <p className="text-xs text-slate-500 mt-2 pt-2 border-t border-slate-100 leading-relaxed select-text">
                              {question.partnerJa}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-col items-start space-y-1 flex-shrink-0 pb-0.5">
                          <div className="flex items-center space-x-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                playWebSpeech(
                                  question.partnerEn,
                                  settings.speechRate || 1.0
                                )
                              }
                              className="p-1 rounded-full text-blue-600 hover:bg-blue-50 transition"
                              title="英文を読み上げ"
                            >
                              <Volume2 className="w-3.5 h-3.5" />
                            </button>
                            {!isAnswered && (
                              <button
                                type="button"
                                onClick={() => toggleTranslation(question.id)}
                                className={`p-1 rounded-full transition ${
                                  showJa
                                    ? 'bg-blue-600 text-white'
                                    : 'text-blue-600 hover:bg-blue-50'
                                }`}
                                title="日本語訳を表示"
                              >
                                <Languages className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {question.createdAt}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 自分の返答吹き出し（右側・ブルーに統一） */}
                  {isAnswered && chosen && (
                    <>
                      <div className="flex justify-end items-end space-x-1.5">
                        <div className="flex flex-col items-end text-[10px] text-slate-400 leading-tight pb-0.5 flex-shrink-0">
                          <span className="font-bold text-blue-600">既読</span>
                          <span className="font-mono">{answeredAt}</span>
                        </div>

                        <div className="max-w-[82%] sm:max-w-[75%] bg-blue-600 text-white rounded-2xl rounded-tr-xs px-4 py-3 shadow-sm shadow-blue-600/15">
                          <p className="text-sm sm:text-[15px] leading-relaxed font-semibold select-text">
                            {chosen.en}
                          </p>
                          {chosen.ja && (
                            <p className="text-xs text-blue-100 mt-1.5 pt-1.5 border-t border-white/20 leading-relaxed select-text">
                              {chosen.ja}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* 正誤判定＆解説カード（白背景ベース） */}
                      <div
                        className={`mx-auto max-w-lg bg-white rounded-2xl px-4 py-3 border text-xs space-y-1.5 shadow-xs ${
                          chosen.isCorrect
                            ? 'border-blue-200 text-slate-900'
                            : 'border-rose-200 text-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center space-x-1.5 font-extrabold text-sm">
                            {chosen.isCorrect ? (
                              <>
                                <CheckCircle2 className="w-4 h-4 text-blue-600" />
                                <span className="text-blue-700">
                                  正解！自然な返答です
                                </span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-4 h-4 text-rose-600" />
                                <span className="text-rose-600">
                                  おしい！不自然な返答です
                                </span>
                              </>
                            )}
                          </div>
                          <span className="font-bold bg-blue-50 px-2.5 py-0.5 rounded-full border border-blue-200/70 text-blue-700 truncate">
                            {question.targetCard.term}：{question.targetCard.definition}
                          </span>
                        </div>

                        {!chosen.isCorrect && correctChoice && (
                          <div className="pt-1 text-slate-800">
                            <span className="font-bold text-blue-600">
                              最適な返答:{' '}
                            </span>
                            <span className="font-semibold">{correctChoice.en}</span>
                            <span className="text-slate-500 ml-1">
                              （{correctChoice.ja}）
                            </span>
                          </div>
                        )}

                        {question.explanationJa && (
                          <p className="text-slate-600 leading-relaxed pt-0.5">
                            {question.explanationJa}
                          </p>
                        )}
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}

          {/* ローディング中の相手タイピング風吹き出し */}
          {isGenerating && (
            <div className="flex items-start space-x-2.5">
              <div className="w-9 h-9 rounded-full bg-blue-600 text-white flex items-center justify-center flex-shrink-0 shadow-xs">
                <Bot className="w-5 h-5" />
              </div>
              <div className="bg-white rounded-2xl rounded-tl-xs px-4 py-3 shadow-xs border border-slate-200 flex items-center space-x-2 text-xs font-bold text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                <span>メッセージを入力中...</span>
              </div>
            </div>
          )}

          {/* エラー表示 */}
          {errorMsg && (
            <div className="bg-white border border-rose-200 rounded-2xl p-4 shadow-xs flex items-start justify-between gap-3 text-xs text-rose-700">
              <div className="flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span className="leading-relaxed">{errorMsg}</span>
              </div>
              {!settings.geminiApiKey?.trim() && (
                <button
                  type="button"
                  onClick={onNavigateToSettings}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center space-x-1 flex-shrink-0 transition active:scale-95"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>設定へ</span>
                </button>
              )}
            </div>
          )}

          <div ref={chatEndRef} />
        </div>
      </main>

      {/* 下部：自分のメッセージ欄（4択の返答パネル・白背景＆青ボタン） */}
      <footer className="bg-white border-t border-slate-200/80 px-3 sm:px-6 py-3 flex-shrink-0 z-20">
        <div className="max-w-2xl mx-auto w-full">
          {isWaitingReply && activeRound ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-bold text-slate-500">
                  自分のメッセージ欄（返答を4択から選択）
                </span>
                <span className="text-[11px] font-bold text-blue-600">
                  出題語: {activeRound.question.targetCard.term}
                </span>
              </div>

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
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs text-slate-500 truncate pl-1">
                {selectedDeckName} • {currentStateLabel}（{filteredCards.length}語）
              </div>
              <button
                type="button"
                onClick={() => loadNextQuestion()}
                disabled={isGenerating || cards.length === 0}
                className="px-5 py-2.5 rounded-full bg-blue-600 hover:bg-blue-700 disabled:bg-blue-200 disabled:text-white text-white text-xs sm:text-sm font-extrabold flex items-center space-x-1.5 shadow-md shadow-blue-600/20 transition active:scale-95 flex-shrink-0"
              >
                {isGenerating ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>生成中...</span>
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    <span>次のトークへ</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </footer>
    </div>
  );
};
