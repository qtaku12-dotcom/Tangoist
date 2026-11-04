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
    <div className="space-y-5 pb-24 pt-2">
      {/* メイン学習カード */}
      <div className="relative overflow-hidden rounded-3xl bg-white border border-slate-200 p-6 shadow-sm">
        <div className="absolute top-0 right-0 -mt-6 -mr-6 w-36 h-36 bg-emerald-500/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex items-center justify-end mb-4">
          <div className="text-xs text-slate-500 flex items-center space-x-1 font-medium">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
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
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {dueCards.length > 0 ? (
              <span>
                今日復習する単語: <span className="text-emerald-600 font-mono">{dueCards.length}</span> 枚
              </span>
            ) : (
              <span className="text-emerald-600">今日の復習はすべて完了！</span>
            )}
          </h2>
        </div>

        {/* 新規・学習中・復習の枚数 */}
        <div className="grid grid-cols-3 gap-2.5 mb-6">
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-blue-600 font-semibold block mb-0.5">新規</span>
            <span className="text-xl font-bold font-mono text-slate-800">{newCards.length}</span>
            <span className="text-[9px] text-slate-400 block">枚</span>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-amber-600 font-semibold block mb-0.5">学習中</span>
            <span className="text-xl font-bold font-mono text-slate-800">{learningCards.length}</span>
            <span className="text-[9px] text-slate-400 block">枚</span>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-emerald-600 font-semibold block mb-0.5">復習</span>
            <span className="text-xl font-bold font-mono text-slate-800">{reviewCards.length}</span>
            <span className="text-[9px] text-slate-400 block">枚</span>
          </div>
        </div>

        {/* 開始ボタン */}
        {dueCards.length > 0 ? (
          <button
            onClick={() => onStartStudy()}
            className="w-full py-3.5 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-base shadow-lg shadow-emerald-600/25 flex items-center justify-center space-x-2 transition-all active:scale-[0.98]"
          >
            <Play className="w-5 h-5 fill-white" />
            <span>学習を開始する ({dueCards.length}枚)</span>
          </button>
        ) : (
          <button
            onClick={() => onStartStudy()}
            className="w-full py-3.5 px-6 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-sm border border-slate-200 flex items-center justify-center space-x-2 transition-all"
          >
            <Layers className="w-4 h-4 text-slate-500" />
            <span>全カードを事前復習する ({cards.length}枚)</span>
          </button>
        )}
      </div>

      {/* 統計バー */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center space-x-3 shadow-sm">
          <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-500 border border-amber-500/20">
            <Flame className="w-5 h-5 fill-amber-500" />
          </div>
          <div>
            <div className="text-xs text-slate-500">連続学習日数</div>
            <div className="text-lg font-bold text-slate-900 font-mono">{streakDays} 日</div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center space-x-3 shadow-sm">
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs text-slate-500">登録単語数</div>
            <div className="text-lg font-bold text-slate-900 font-mono">{cards.length} 語</div>
          </div>
        </div>
      </div>

      {/* フォルダ一覧 */}
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <h3 className="text-base font-bold text-slate-800">
            フォルダ別学習
          </h3>
          <button
            onClick={() => onSelectTab('library')}
            className="text-xs font-semibold text-emerald-600 hover:text-emerald-700 flex items-center space-x-0.5"
          >
            <span>すべて見る</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="space-y-2.5">
          {dueByDeck.map(({ deck, totalCount, dueCount }) => (
            <div
              key={deck.id}
              className="bg-white hover:bg-slate-50/80 border border-slate-200 rounded-2xl p-4 transition-all flex items-center justify-between shadow-sm"
            >
              <div className="flex items-center space-x-3.5 flex-1 min-w-0 pr-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 flex-shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="font-semibold text-slate-900 text-sm truncate">{deck.name}</h4>
                  <p className="text-xs text-slate-500 truncate">{deck.description}</p>
                  <div className="flex items-center space-x-2 mt-1 text-[11px] text-slate-400">
                    <span>全 {totalCount} 語</span>
                    {dueCount > 0 && (
                      <span className="text-rose-500 font-semibold">• 復習待ち {dueCount} 語</span>
                    )}
                  </div>
                </div>
              </div>

              <button
                onClick={() => onStartStudy(deck.id)}
                disabled={totalCount === 0}
                className={`p-2.5 rounded-xl border flex items-center justify-center transition-all ${
                  totalCount === 0
                    ? 'border-slate-200 text-slate-300 bg-slate-50 cursor-not-allowed'
                    : 'bg-emerald-50 hover:bg-emerald-600 text-emerald-600 hover:text-white border-emerald-200 active:scale-95'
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

