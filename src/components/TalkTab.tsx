import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { State } from 'ts-fsrs';
import {
  Send,
  Loader2,
  AlertCircle,
  Settings,
  Plus,
  Languages,
  MessageCircle,
  RotateCcw,
} from 'lucide-react';
import type {
  AppSettings,
  Deck,
  Flashcard,
  StoryModelType,
  TalkRound,
} from '../types';
import {
  generateTalkQuestion,
  type PreviousTalkTurn,
} from '../services/talkService';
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

export const TalkTab: React.FC<TalkTabProps> = ({
  cards,
  decks,
  rounds,
  settings,
  onRoundCreated,
  onRoundAnswered,
  onAddWordToDeck,
  onOpenSidebar,
  onNavigateToSettings,
  onNavigateToAdd,
}) => {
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

  const hasInitializedRef = useRef<boolean>(false);
  const requestIdRef = useRef<number>(0);

  // 裏側で「学習済み（New以外）」の単語のみを抽出（未学習しかない場合は全単語にフォールバック）
  const learnedCardsPool = useMemo(() => {
    const learned = cards.filter(
      (c) => (c.fsrs?.state ?? State.New) !== State.New
    );
    return learned.length > 0 ? learned : cards;
  }, [cards]);

  useEffect(() => {
    if (isInitialScrollRef.current) {
      chatEndRef.current?.scrollIntoView({ behavior: 'instant' as ScrollBehavior });
      isInitialScrollRef.current = false;
    } else {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [rounds.length, isGenerating, errorMsg]);

  const loadNextQuestion = useCallback(
    async (previousTurn?: PreviousTalkTurn) => {
      const pool = learnedCardsPool;
      const reqId = ++requestIdRef.current;
      setErrorMsg(null);

      if (!settings.geminiApiKey?.trim()) {
        setIsGenerating(false);
        setErrorMsg('設定画面で Gemini APIキーを登録してください。');
        return;
      }

      if (pool.length === 0) {
        setIsGenerating(false);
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
          settings,
          previousTurn
        );
        if (reqId !== requestIdRef.current) return;

        const newRound: TalkRound = {
          id: question.id,
          question,
          selectedChoiceIdx: null,
          createdAt: question.createdAt,
        };

        onRoundCreated(newRound);
      } catch (err: any) {
        if (reqId !== requestIdRef.current) return;
        setErrorMsg(err?.message || 'Failed to load message.');
      } finally {
        if (reqId === requestIdRef.current) {
          setIsGenerating(false);
        }
      }
    },
    [learnedCardsPool, settings, onRoundCreated]
  );

  useEffect(() => {
    if (cards.length === 0 || hasInitializedRef.current) return;
    hasInitializedRef.current = true;

    const lastRound = roundsRef.current[roundsRef.current.length - 1];
    const hasPending = lastRound && lastRound.selectedChoiceIdx === null;
    if (!hasPending) {
      const prevTurn: PreviousTalkTurn | undefined =
        lastRound && lastRound.selectedChoiceIdx !== null
          ? {
              partnerEn: lastRound.question.partnerEn,
              userReplyEn:
                lastRound.question.choices[lastRound.selectedChoiceIdx]?.en || '',
              wasCorrect: Boolean(
                lastRound.question.choices[lastRound.selectedChoiceIdx]?.isCorrect
              ),
              prevTargetWord: lastRound.question.targetCard.term,
              prevTargetDefinition: lastRound.question.targetCard.definition,
            }
          : undefined;

      loadNextQuestion(prevTurn);
    }
  }, [cards.length, loadNextQuestion]);

  const activeRound = rounds.length > 0 ? rounds[rounds.length - 1] : null;
  const isWaitingReply =
    Boolean(activeRound) &&
    activeRound?.selectedChoiceIdx === null &&
    !isGenerating;

  const handleSelectChoice = (choiceIdx: number) => {
    if (!activeRound || activeRound.selectedChoiceIdx !== null) return;

    const chosen = activeRound.question.choices[choiceIdx];
    onRoundAnswered(activeRound.id, choiceIdx);

    loadNextQuestion({
      partnerEn: activeRound.question.partnerEn,
      userReplyEn: chosen.en,
      wasCorrect: chosen.isCorrect,
      prevTargetWord: activeRound.question.targetCard.term,
      prevTargetDefinition: activeRound.question.targetCard.definition,
    });
  };

  const toggleTranslation = (questionId: string) => {
    setShowTranslations((prev) => ({
      ...prev,
      [questionId]: !prev[questionId],
    }));
  };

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
          className={`cursor-pointer rounded px-0.5 -mx-0.5 hover:bg-blue-200/60 transition ${
            isHighlighted
              ? 'font-bold text-blue-600 underline decoration-blue-300 decoration-2 underline-offset-4'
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
      {/* モバイル用サイドバーボタンのみ */}
      <button
        type="button"
        onClick={onOpenSidebar}
        className="md:hidden absolute top-3.5 left-3.5 z-40 w-10 h-10 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-sm flex items-center justify-center text-slate-700 hover:text-slate-900 hover:bg-slate-50 transition active:scale-95"
        aria-label="サイドバーを開く"
      >
        <span className="flex flex-col space-y-1.5 w-4">
          <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
          <span className="block h-[2px] w-full bg-slate-700 rounded-full" />
        </span>
      </button>

      {/* 中央：対話タイムライン */}
      <main className="flex-1 overflow-y-auto bg-white px-3 sm:px-6 pt-16 md:pt-8 pb-6">
        <div className="max-w-2xl mx-auto space-y-3.5">
          {cards.length === 0 && rounds.length === 0 ? (
            <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-4">
              <MessageCircle className="w-12 h-12 text-blue-200 mb-3" />
              <p className="text-base font-bold text-slate-800">
                まずは単語を追加しましょう
              </p>
              <p className="text-xs text-slate-500 mt-1 mb-5 max-w-xs leading-relaxed">
                学習した単語を使って自然な英語チャットを楽しめます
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
              const showJa = Boolean(showTranslations[question.id]);

              return (
                <div key={round.id} className="space-y-3">
                  {/* 1. 相手の英語メッセージ ＋ 翻訳ボタン */}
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

                    {question.partnerJa && (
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

                  {/* 2. 自分の選択した英語メッセージ（相手と同じグレー）＋ 正誤リアクション */}
                  {isAnswered && chosen && (
                    <div className="flex flex-col items-end">
                      <div className="max-w-[85%] sm:max-w-[78%] bg-slate-100 text-slate-900 rounded-2xl rounded-tr-xs px-4 py-3 border border-slate-200/70">
                        <p className="text-sm sm:text-[15px] leading-relaxed font-medium select-text">
                          {renderInteractiveWords(chosen.en)}
                        </p>
                      </div>

                      <div className="-mt-2 mr-3 z-10 bg-white border border-slate-200 rounded-full px-2 py-0.5 shadow-2xs text-sm leading-none">
                        {chosen.isCorrect ? '👍' : '❌'}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* 相手が返信を入力中のタイピングインジケーター */}
          {isGenerating && (
            <div className="flex justify-start">
              <div className="bg-slate-100 rounded-2xl rounded-tl-xs px-4 py-3 border border-slate-200/70 flex items-center space-x-2 text-xs font-semibold text-slate-500">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                <span>Typing...</span>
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
              ) : learnedCardsPool.length > 0 ? (
                <button
                  type="button"
                  onClick={() => loadNextQuestion()}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold flex items-center space-x-1 flex-shrink-0 transition active:scale-95"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry</span>
                </button>
              ) : null}
            </div>
          )}

          <div ref={chatEndRef} />
        </div>
      </main>

      {/* 下部：英語4択リプライ */}
      {isWaitingReply && activeRound && (
        <footer className="bg-white border-t border-slate-200/80 px-3 sm:px-6 py-3 flex-shrink-0 z-20">
          <div className="max-w-2xl mx-auto w-full">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {activeRound.question.choices.map((choice, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectChoice(idx)}
                  className="group flex items-center justify-between text-left bg-white hover:bg-blue-50 border border-slate-200 hover:border-blue-600 rounded-2xl px-3.5 py-2.5 shadow-2xs transition active:scale-[0.99]"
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

      {/* 単語タップ時のみ開くAI辞書ボトムシート */}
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

