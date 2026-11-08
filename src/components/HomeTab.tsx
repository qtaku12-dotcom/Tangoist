// src/components/HomeTab.tsx
import React, { useState, useMemo } from 'react';
import { State } from 'ts-fsrs';
import {
  Play,
  BookOpen,
  Layers,
  ChevronRight,
  ChevronLeft,
  Calendar,
  Check,
} from 'lucide-react';
import type { Deck, Flashcard, AppSettings } from '../types';
import { isCardDue, getFSRSDueCards } from '../services/fsrsService';
import { getReviewLogs, getTodayNewCardsCount } from '../services/storageService';

interface HomeTabProps {
  decks: Deck[];
  cards: Flashcard[];
  settings: AppSettings;
  onStartStudy: (deckId?: string, isPractice?: boolean) => void;
  onSelectTab: (tab: 'library' | 'add' | 'settings') => void;
}

export const HomeTab: React.FC<HomeTabProps> = ({
  decks,
  cards,
  settings,
  onStartStudy,
  onSelectTab,
}) => {
  // 今日すでに学習した新規カード数を算出
  const todayNewCount = useMemo(() => getTodayNewCardsCount(cards), [cards]);

  // 設定された上限を考慮して今日のFSRS学習カードを抽出
  const { dueCards, newCards, learningCards, reviewCards } = useMemo(() => {
    return getFSRSDueCards(cards, settings.newCardsPerDay, todayNewCount);
  }, [cards, settings.newCardsPerDay, todayNewCount]);

  const dueByDeck = decks.map((deck) => {
    const deckCards = cards.filter((c) => c.deckId === deck.id);
    const dueCount = deckCards.filter((c) => isCardDue(c)).length;
    return {
      deck,
      totalCount: deckCards.length,
      dueCount,
    };
  });

  // --- カレンダー用の状態管理 ---
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => {
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  }, [today]);

  // 過去の学習記録がある日付のセット
  const activeDays = useMemo(() => {
    const days = new Set<string>();
    try {
      const logs = getReviewLogs();
      logs.forEach(log => {
        const d = new Date(log.reviewedAt);
        days.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      });
    } catch (e) {
      console.error(e);
    }
    return days;
  }, []);
  const [viewDate, setViewDate] = useState<Date>(new Date(today.getFullYear(), today.getMonth(), 1));

  // FSRSの次回期日(due)に基づき、日付別カード枚数を集計
  const dueCountByDate = useMemo(() => {
    const counts: Record<string, number> = {};
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();

    cards.forEach((card) => {
      if (card.fsrs.state === State.New) return;

      const dueDate = new Date(card.fsrs.due);
      const startOfDue = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();

      const targetDate = startOfDue <= startOfToday ? today : dueDate;
      const key = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;

      counts[key] = (counts[key] || 0) + 1;
    });

    return counts;
  }, [cards, today]);

  // カレンダーグリッドの日付配列を生成 (日曜始まり)
  const calendarDays = useMemo(() => {
    const year = viewDate.getFullYear();
    const month = viewDate.getMonth();

    const firstDayIndex = new Date(year, month, 1).getDay();
    const lastDate = new Date(year, month + 1, 0).getDate();
    const prevMonthLastDate = new Date(year, month, 0).getDate();

    const days: {
      key: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      count: number;
    }[] = [];

    // 前月
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevMonthLastDate - i;
      const date = new Date(year, month - 1, d);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({
        key,
        dayNumber: d,
        isCurrentMonth: false,
        isToday: false,
        count: dueCountByDate[key] || 0,
      });
    }

    // 当月
    for (let d = 1; d <= lastDate; d++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isToday =
        today.getFullYear() === year &&
        today.getMonth() === month &&
        today.getDate() === d;

      days.push({
        key,
        dayNumber: d,
        isCurrentMonth: true,
        isToday,
        count: dueCountByDate[key] || 0,
      });
    }

    // 翌月
    const remainingDays = 7 - (days.length % 7);
    if (remainingDays < 7) {
      for (let d = 1; d <= remainingDays; d++) {
        const date = new Date(year, month + 1, d);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        days.push({
          key,
          dayNumber: d,
          isCurrentMonth: false,
          isToday: false,
          count: dueCountByDate[key] || 0,
        });
      }
    }

    return days;
  }, [viewDate, dueCountByDate, today]);

  const handlePrevMonth = () => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1));
  };

  const handleGoToday = () => {
    setViewDate(new Date(today.getFullYear(), today.getMonth(), 1));
  };

  return (
    <div className="space-y-6 pb-36 pt-2 overflow-y-auto">
      {/* 1. メイン学習カード */}
      <div className="relative overflow-hidden rounded-3xl bg-white border border-slate-200 p-6 shadow-sm">
        <div className="mb-6">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
            {dueCards.length > 0 ? (
              <span>
                今日復習する単語: <span className="text-blue-600 font-mono">{dueCards.length}</span> 枚
              </span>
            ) : (
              <span className="text-slate-800">今日の復習はすべて完了！</span>
            )}
          </h2>
        </div>

        {/* 新規・学習中・復習の枚数 */}
        <div className="grid grid-cols-3 gap-2.5 mb-6">
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-blue-600 font-bold block mb-0.5">新規</span>
            <span className="text-xl font-bold font-mono text-slate-800">{newCards.length}</span>
            <span className="text-[9px] text-slate-400 block">枚</span>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-amber-600 font-semibold block mb-0.5">学習中</span>
            <span className="text-xl font-bold font-mono text-slate-800">{learningCards.length}</span>
            <span className="text-[9px] text-slate-400 block">枚</span>
          </div>

          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 text-center">
            <span className="text-[11px] text-slate-600 font-semibold block mb-0.5">復習</span>
            <span className="text-xl font-bold font-mono text-slate-800">{reviewCards.length}</span>
            <span className="text-[9px] text-slate-400 block">枚</span>
          </div>
        </div>

        {/* 開始ボタン */}
        {dueCards.length > 0 ? (
          <button
            onClick={() => onStartStudy(undefined, false)}
            className="w-full py-4 px-6 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-base shadow-lg shadow-blue-600/25 flex items-center justify-center space-x-2 transition-all active:scale-[0.98]"
          >
            <Play className="w-5 h-5 fill-white" />
            <span>学習を開始する ({dueCards.length}枚)</span>
          </button>
        ) : (
          <button
            onClick={() => onStartStudy(undefined, true)}
            className="w-full py-3.5 px-6 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-sm border border-slate-200 flex items-center justify-center space-x-2 transition-all"
          >
            <Layers className="w-4 h-4 text-slate-500" />
            <span>全カードを事前復習する ({cards.length}枚)</span>
          </button>
        )}
      </div>

      {/* 2. 復習予定カレンダー */}
      <div>
        <div className="flex items-center space-x-2 mb-3 px-1">
          <Calendar className="w-5 h-5 text-slate-700" />
          <h3 className="text-base font-bold text-slate-800">
            カレンダー
          </h3>
        </div>

        {/* カレンダー本体カード */}
        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 shadow-sm space-y-4">
          {/* 月操作・年月表示 */}
          <div className="flex items-center justify-between pb-1">
            <span className="text-base font-bold text-slate-800 font-mono px-1">
              {viewDate.getFullYear()}年 {viewDate.getMonth() + 1}月
            </span>
            <div className="flex items-center space-x-1">
              <button
                onClick={handleGoToday}
                className="px-2 py-1 text-xs font-bold text-blue-600 hover:bg-blue-50 rounded-lg transition"
              >
                今月
              </button>
              <button
                onClick={handlePrevMonth}
                className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                aria-label="前月"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                onClick={handleNextMonth}
                className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                aria-label="次月"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* 曜日ヘッダー */}
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
            <span className="text-rose-400">日</span>
            <span>月</span>
            <span>火</span>
            <span>水</span>
            <span>木</span>
            <span>金</span>
            <span className="text-blue-500">土</span>
          </div>

                      {/* 日付グリッド (7列) */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {calendarDays.map((day, index) => {
              // やるべきカードがゼロ（完了）した日の判定
              const isCompleted =
                day.count === 0 && (day.isToday || (day.key < todayKey && activeDays.has(day.key)));

              // 前後の日の完了判定
              const prevDay = index > 0 ? calendarDays[index - 1] : null;
              const nextDay = index < calendarDays.length - 1 ? calendarDays[index + 1] : null;

              const isPrevCompleted = prevDay
                ? prevDay.count === 0 && (prevDay.isToday || (prevDay.key < todayKey && activeDays.has(prevDay.key)))
                : false;
              const isNextCompleted = nextDay
                ? nextDay.count === 0 && (nextDay.isToday || (nextDay.key < todayKey && activeDays.has(nextDay.key)))
                : false;

              // 同じ週（同一行）の中で左右に繋がるか
              const connectsPrev = isCompleted && isPrevCompleted && index % 7 !== 0; // 日曜日は左と繋がない
              const connectsNext = isCompleted && isNextCompleted && index % 7 !== 6; // 土曜日は右と繋がない

              // 連続に応じた角丸
              const roundedClass = isCompleted
                ? connectsPrev && connectsNext
                  ? 'rounded-none'
                  : connectsPrev
                  ? 'rounded-r-xl rounded-l-none'
                  : connectsNext
                  ? 'rounded-l-xl rounded-r-none'
                  : 'rounded-xl'
                : 'rounded-xl';

              // 連続に応じた枠線（繋がっている内側の境界線を消す）
              const borderClass = isCompleted
                ? `border-t border-b border-emerald-300 bg-emerald-50 ${
                    connectsPrev ? 'border-l-0' : 'border-l border-emerald-300'
                  } ${connectsNext ? 'border-r-0' : 'border-r border-emerald-300'}`
                : day.isToday
                ? 'bg-blue-50/50 border-2 border-blue-600 shadow-xs'
                : day.isCurrentMonth
                ? 'bg-slate-50 text-slate-800 border-transparent hover:border-slate-200'
                : 'bg-slate-50/30 text-slate-300 border-transparent';

              return (
                <div
                  key={day.key}
                  className={`relative flex flex-col items-center justify-between p-1 sm:p-1.5 min-h-[58px] sm:min-h-[64px] border transition-all ${roundedClass} ${borderClass}`}
                >
                  {/* 右隣と繋がる場合、グリッドの隙間(gap)を埋めるブリッジ */}
                  {connectsNext && (
                    <div className="absolute -right-1 sm:-right-1.5 top-[-1px] bottom-[-1px] w-1 sm:w-1.5 bg-emerald-50 border-t border-b border-emerald-300 z-10 pointer-events-none" />
                  )}

                  {/* 日付 */}
                  <span
                    className={`text-[11px] font-mono font-bold leading-tight ${
                      isCompleted
                        ? day.isToday
                          ? 'text-emerald-900 font-extrabold underline decoration-2 decoration-emerald-500 underline-offset-2'
                          : 'text-emerald-700'
                        : day.isToday
                        ? 'text-blue-600'
                        : day.isCurrentMonth
                        ? 'text-slate-700'
                        : 'text-slate-300'
                    }`}
                  >
                    {day.dayNumber}
                  </span>

                  {/* 単語数バッジ または 完了チェックマーク */}
                  <div className="w-full flex justify-center mt-auto min-h-[18px]">
                    {day.count > 0 ? (
                      <span className="text-[9px] sm:text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md whitespace-nowrap leading-none bg-blue-600 text-white shadow-xs">
                        {day.count}個
                      </span>
                    ) : isCompleted ? (
                      <span className="text-emerald-600 drop-shadow-sm mb-0.5">
                        <Check className="w-4 h-4 sm:w-5 sm:h-5 stroke-[3]" />
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>


        </div>
      </div>

      {/* 3. フォルダ別学習 */}
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <h3 className="text-base font-bold text-slate-800">
            フォルダ別学習
          </h3>
          <button
            onClick={() => onSelectTab('library')}
            className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center space-x-0.5"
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
                <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 flex-shrink-0">
                  <BookOpen className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h4 className="font-semibold text-slate-900 text-sm truncate">{deck.name}</h4>
                  <p className="text-xs text-slate-500 truncate">{deck.description}</p>
                  <div className="flex items-center space-x-2 mt-1 text-[11px] text-slate-400">
                    <span>全 {totalCount} 語</span>
                    {dueCount > 0 && (
                      <span className="text-blue-600 font-semibold">• 復習待ち {dueCount} 語</span>
                    )}
                  </div>
                </div>
              </div>

              <button
                onClick={() => onStartStudy(deck.id, true)}
                disabled={totalCount === 0}
                className={`p-2.5 rounded-xl border flex items-center justify-center transition-all ${
                  totalCount === 0
                    ? 'border-slate-200 text-slate-300 bg-slate-50 cursor-not-allowed'
                    : 'bg-slate-100 hover:bg-blue-600 text-slate-700 hover:text-white hover:border-blue-600 border-slate-200 active:scale-95'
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



