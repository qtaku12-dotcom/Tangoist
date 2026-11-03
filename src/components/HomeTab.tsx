import React from 'react';
import { State } from 'ts-fsrs';
import {
  Flame,
  Play,
  BookOpen,
  Calendar,
  Layers,
  ChevronRight,
} from 'lucide-react';
import type { Deck, Flashcard, AppSettings } from '../types';
import { isCardDue } from '../services/fsrsService';

interface HomeTabProps {
  decks: Deck[];
  cards: Flashcard[];
  streakDays: number;
  settings: AppSettings;
  onStartStudy: (deckId?: string) => void;
  onSelectTab: (tab: 'library' | 'add' | 'settings') => void;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  decks,
  cards,
  streakDays,
  onStartStudy,
  onSelectTab,
}) => {
  const dueCards = cards.filter((c) => isCardDue(c));
  const newCards = dueCards.filter((c) => c.fsrs.state === State.New);
  const learningCards = dueCards.filter(
    (c) => c.fsrs.state === State.Learning || c.fsrs.state === State.Relearning
  );
  const reviewCards = dueCards.filter((c) => c.fsrs.state === State.Review);

  // フォルダ別の復習枚数
  const dueByDeck = decks.map((deck) => {
    const deckCards = cards.filter((c) => c.deckId === deck.id);
    const dueCount = deckCards.filter((c) => isCardDue(c)).length;
    return {
      deck,
      totalCount: deckCards.length,
      dueCount,
    };
  });

  return (
    <div className="space-y-6 pb-24 pt-2">
      {/* メイン学習カード */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-900/50 via-slate-900 to-violet-950/60 border border-indigo-500/30 p-6 shadow-2xl">
        <div className="absolute top-0 right-0 -mt-6 -mr-6 w-36 h-36 bg-indigo-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex items-center justify-end mb-4">
          <div className="text-xs text-slate-400 flex items-center space-x-1">
            <Calendar className="w-3.5 h-3.5" />
            <span>
              {new Date().toLocaleDateString('ja-JP', {
                month: 'short',
                day: 'numeric',
                weekday: 'short',
              })}
            </span>
          </div>
        </div>

        <div className="mb-6">
          <h2 className="text-3xl font-extrabold text-white tracking-tight">
            {dueCards.length > 0 ? (
              <span>
                今日復習する単語: <span className="text-indigo-400 font-mono">{dueCards.length}</span> 枚
              </span>
            ) : (
              <span className="text-emerald-400">今日の復習はすべて完了！</span>
            )}
          </h2>
        </div>

        {/* 新規・学習中・復習の枚数 */}
        <div className="grid grid-cols-3 gap-2 mb-6">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-blue-400 font-semibold block mb-0.5">新規</span>
            <span className="text-xl font-bold font-mono text-white">{newCards.length}</span>
            <span className="text-[9px] text-slate-500 block">枚</span>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-amber-400 font-semibold block mb-0.5">学習中</span>
            <span className="text-xl font-bold font-mono text-white">{learningCards.length}</span>
            <span className="text-[9px] text-slate-500 block">枚</span>
          </div>

          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-emerald-400 font-semibold block mb-0.5">復習</span>
            <span className="text-xl font-bold font-mono text-white">{reviewCards.length}</span>
            <span className="text-[9px] text-slate-500 block">枚</span>
          </div>
        </div>

        {/* 開始ボタン */}
        {dueCards.length > 0 ? (
          <button
            onClick={() => onStartStudy()}
            className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-indigo-500 via-indigo-600 to-violet-600 hover:from-indigo-600 hover:to-violet-700 text-white font-bold text-base shadow-lg shadow-indigo-600/30 flex items-center justify-center space-x-2 transition-all active:scale-[0.98]"
          >
            <Play className="w-5 h-5 fill-white" />
            <span>学習を開始する ({dueCards.length}枚)</span>
          </button>
        ) : (
          <button
            onClick={() => onStartStudy()}
            className="w-full py-3.5 px-6 rounded-2xl bg-slate-800 hover:bg-slate-750 text-slate-200 font-medium text-sm border border-slate-700 flex items-center justify-center space-x-2 transition-all"
          >
            <Layers className="w-4 h-4 text-slate-400" />
            <span>全カードを事前復習する ({cards.length}枚)</span>
          </button>
        )}
      </div>

      {/* 統計バー */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-400 border border-amber-500/20">
            <Flame className="w-5 h-5 fill-amber-400" />
          </div>
          <div>
            <div className="text-xs text-slate-400">連続学習日数</div>
            <div className="text-lg font-bold text-white font-mono">{streakDays} 日</div>
          </div>
        </div>

        <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 flex items-center space-x-3">
          <div className="p-2.5 rounded-xl bg-indigo-500/10 text-indigo-400 border border-indigo-500/20">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-slate-400">登録単語数</div>
            <div className="text-lg font-bold text-white font-mono">{cards.length} 語</div>
          </div>
        </div>
      </div>

      {/* フォルダ一覧 */}
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <h3 className="text-base font-bold text-slate-200 flex items-center space-x-2">
            <span>フォルダ別学習</span>
          </h3>
          <button
            onClick={() => onSelectTab('library')}
            className="text-xs text-indigo-400 hover:text-indigo-300 flex items-center space-x-0.5"
          >
            <span>すべて見る</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-2.5">
          {dueByDeck.map(({ deck, totalCount, dueCount }) => (
            <div
              key={deck.id}
              className="bg-slate-900/70 hover:bg-slate-850 border border-slate-800 rounded-2xl p-4 transition-all flex items-center justify-between"
            >
              <div className="flex items-center space-x-3.5 flex-1 min-w-0 pr-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 flex-shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="font-semibold text-white text-sm truncate">{deck.name}</h4>
                  <p className="text-xs text-slate-400 truncate">{deck.description}</p>
                  <div className="flex items-center space-x-2 mt-1 text-[11px] text-slate-500">
                    <span>全 {totalCount} 語</span>
                    {dueCount > 0 && (
                      <span className="text-rose-400 font-semibold">• 復習待ち {dueCount} 語</span>
                    )}
                  </div>
                </div>
              </div>

              <button
                onClick={() => onStartStudy(deck.id)}
                disabled={totalCount === 0}
                className={`p-2.5 rounded-xl border flex items-center justify-center transition-all ${
                  totalCount === 0
                    ? 'border-slate-800 text-slate-600 cursor-not-allowed'
                    : 'bg-indigo-600/15 hover:bg-indigo-600 text-indigo-400 hover:text-white border-indigo-500/30'
                }`}
                aria-label={`${deck.name}を学習`}
              >
                <Play className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
