import React, { useMemo, useState, useEffect, useRef } from 'react';
import { State } from 'ts-fsrs';
import {
  Menu,
  Flame,
  BookOpen,
  CheckCircle2,
} from 'lucide-react';
import type { Flashcard, ReviewHistory, GeneratedStory } from '../types';
import { getReviewLogs } from '../services/storageService';
import { countTotalWordsInSentences } from '../services/storyService';

interface CalendarTabProps {
  cards: Flashcard[];
  reviewLogs?: ReviewHistory[];
  stories?: GeneratedStory[];
  onOpenSidebar: () => void;
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(date.getDate()).padStart(2, '0')}`;
}

// 復習枚数に応じた青の5段階濃淡
function getHeatmapColorClass(count: number): string {
  if (count <= 0) return 'bg-slate-100 border-slate-200/70';
  if (count <= 49) return 'bg-blue-200 border-blue-300/60';
  if (count <= 74) return 'bg-blue-400 border-blue-500/60';
  if (count <= 99) return 'bg-blue-600 border-blue-700/60';
  return 'bg-blue-800 border-blue-900/60';
}

export const CalendarTab: React.FC<CalendarTabProps> = ({
  cards,
  reviewLogs,
  stories = [],
  onOpenSidebar,
}) => {
  const heatmapScrollRef = useRef<HTMLDivElement | null>(null);
  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayKey = useMemo(() => formatDateKey(today), [today]);

  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  // 日別の復習回数（カードスワイプ回数）を集計
  const reviewCountByDate = useMemo(() => {
    const counts: Record<string, number> = {};
    try {
      const logs = reviewLogs ?? getReviewLogs();
      logs.forEach((log) => {
        const key = formatDateKey(new Date(log.reviewedAt));
        counts[key] = (counts[key] || 0) + 1;
      });
    } catch (e) {
      console.error(e);
    }
    return counts;
  }, [reviewLogs]);

  // 日別のストーリー読解語数・本数と、累計読解語数を集計
  const { wordsByDate, storiesCountByDate, totalStoryWords } = useMemo(() => {
    const wMap: Record<string, number> = {};
    const sMap: Record<string, number> = {};
    let total = 0;

    stories.forEach((story) => {
      const wordCount =
        typeof story.totalWordCount === 'number' && story.totalWordCount > 0
          ? story.totalWordCount
          : countTotalWordsInSentences(story.sentences);

      total += wordCount;

      const key = formatDateKey(new Date(story.createdAt));
      wMap[key] = (wMap[key] || 0) + wordCount;
      sMap[key] = (sMap[key] || 0) + 1;
    });

    return {
      wordsByDate: wMap,
      storiesCountByDate: sMap,
      totalStoryWords: total,
    };
  }, [stories]);

  // 初回表示時、ヒートマップの右端（最新日）へ自動スクロール
  useEffect(() => {
    if (heatmapScrollRef.current) {
      heatmapScrollRef.current.scrollLeft = heatmapScrollRef.current.scrollWidth;
    }
  }, []);

  // 過去53週間（約1年分）のGitHub風グリッドデータを生成（日曜始まり×週列）
  const { weeks, monthLabels, yearTotalReviews } = useMemo(() => {
    const totalWeeks = 53;
    const endDay = new Date(today);
    const dayOfWeek = endDay.getDay();

    const currentWeekSunday = new Date(endDay);
    currentWeekSunday.setDate(endDay.getDate() - dayOfWeek);

    const startDate = new Date(currentWeekSunday);
    startDate.setDate(currentWeekSunday.getDate() - (totalWeeks - 1) * 7);

    const generatedWeeks: {
      date: Date;
      key: string;
      count: number;
      isFuture: boolean;
    }[][] = [];

    const labels: { weekIndex: number; label: string }[] = [];
    let lastMonth = -1;
    let totalInPeriod = 0;

    const cursor = new Date(startDate);
    for (let w = 0; w < totalWeeks; w++) {
      const weekCol: {
        date: Date;
        key: string;
        count: number;
        isFuture: boolean;
      }[] = [];

      for (let d = 0; d < 7; d++) {
        const cellDate = new Date(cursor);
        const key = formatDateKey(cellDate);
        const isFuture = cellDate.getTime() > today.getTime();
        const count = isFuture ? 0 : reviewCountByDate[key] || 0;

        if (!isFuture) {
          totalInPeriod += count;
        }

        if (d === 0) {
          const m = cellDate.getMonth();
          if (m !== lastMonth) {
            if (w === 0 || w - (labels[labels.length - 1]?.weekIndex ?? -10) >= 3) {
              labels.push({ weekIndex: w, label: `${m + 1}月` });
            }
            lastMonth = m;
          }
        }

        weekCol.push({ date: cellDate, key, count, isFuture });
        cursor.setDate(cursor.getDate() + 1);
      }
      generatedWeeks.push(weekCol);
    }

    return {
      weeks: generatedWeeks,
      monthLabels: labels,
      yearTotalReviews: totalInPeriod,
    };
  }, [today, reviewCountByDate]);

  // 連続学習日数（現在ストリーク ＆ 最高連続日数）の計算（復習 or ストーリー読解のどちらかで継続）
  const { currentStreak, maxStreak } = useMemo(() => {
    const activeKeySet = new Set<string>();
    Object.keys(reviewCountByDate).forEach((k) => {
      if (reviewCountByDate[k] > 0) activeKeySet.add(k);
    });
    Object.keys(storiesCountByDate).forEach((k) => {
      if (storiesCountByDate[k] > 0) activeKeySet.add(k);
    });

    const activeKeys = Array.from(activeKeySet).sort();

    if (activeKeys.length === 0) {
      return { currentStreak: 0, maxStreak: 0 };
    }

    let best = 1;
    let temp = 1;
    for (let i = 1; i < activeKeys.length; i++) {
      const prev = new Date(activeKeys[i - 1] + 'T00:00:00');
      const curr = new Date(activeKeys[i] + 'T00:00:00');
      const diffDays = Math.round(
        (curr.getTime() - prev.getTime()) / (1000 * 60 * 60 * 24)
      );
      if (diffDays === 1) {
        temp++;
        if (temp > best) best = temp;
      } else if (diffDays > 1) {
        temp = 1;
      }
    }

    let current = 0;
    const checkCursor = new Date(today);
    if (!activeKeySet.has(formatDateKey(checkCursor))) {
      checkCursor.setDate(checkCursor.getDate() - 1);
    }
    while (activeKeySet.has(formatDateKey(checkCursor))) {
      current++;
      checkCursor.setDate(checkCursor.getDate() - 1);
    }

    return { currentStreak: current, maxStreak: best };
  }, [reviewCountByDate, storiesCountByDate, today]);

  // 復習に回った（習得フェーズ State.Review に入った）単語数
  const reviewStateCount = useMemo(() => {
    let reviewCnt = 0;
    cards.forEach((c) => {
      if (c.fsrs.state === State.Review) {
        reviewCnt++;
      }
    });
    return reviewCnt;
  }, [cards]);

  const selectedDayReviews = reviewCountByDate[selectedDateKey] || 0;
  const selectedDayWords = wordsByDate[selectedDateKey] || 0;

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 select-none pb-24">
      {/* モバイル用ヘッダー */}
      <header className="md:hidden sticky top-0 z-30 bg-slate-50/90 backdrop-blur-md px-4 py-2.5 flex items-center space-x-2 border-b border-slate-200/60">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="p-2 -ml-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition active:scale-95 flex-shrink-0"
          aria-label="サイドバーを開く"
        >
          <Menu className="w-5 h-5" />
        </button>
        <h1 className="text-base font-extrabold text-slate-900 tracking-tight">
          アクティビティ
        </h1>
      </header>

      <div className="max-w-3xl mx-auto px-4 pt-3 md:pt-7 space-y-5">
        {/* PC用タイトル */}
        <div className="hidden md:flex items-baseline justify-between px-1">
          <h2 className="text-2xl font-black text-slate-900 tracking-tight">
            アクティビティ
          </h2>
          <span className="text-xs font-bold text-slate-400 font-mono">
            過去1年間の復習: {yearTotalReviews.toLocaleString()} 回
          </span>
        </div>

        {/* 1. ヒートマップカード */}
        <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-6 shadow-2xs space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                学習ヒートマップ
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 md:hidden">
                過去1年間の復習: {yearTotalReviews.toLocaleString()} 回
              </p>
            </div>

            {/* 濃淡＋虹色枠の凡例 */}
            <div className="flex items-center space-x-2 text-[10px] font-bold text-slate-400">
              <div className="flex items-center space-x-1">
                <span>少</span>
                <span className="w-3 h-3 rounded-[3px] bg-slate-100 border border-slate-200/70" />
                <span className="w-3 h-3 rounded-[3px] bg-blue-200 border border-blue-300/60" />
                <span className="w-3 h-3 rounded-[3px] bg-blue-600 border border-blue-700/60" />
                <span>多</span>
              </div>
              <span className="text-slate-300">|</span>
              <div className="flex items-center space-x-1">
                <span className="w-3 h-3 rounded-[3px] story-rainbow-cell story-rainbow-0" />
                <span>読了</span>
              </div>
            </div>
          </div>

          {/* ヒートマップ横スクロール領域（曜日ラベルなし） */}
          <div
            ref={heatmapScrollRef}
            className="w-full overflow-x-auto pb-1.5"
          >
            <div className="inline-block min-w-max">
              {/* 月ラベル行 */}
              <div className="relative h-5 text-[10px] font-bold text-slate-400">
                {monthLabels.map((m) => (
                  <span
                    key={`${m.weekIndex}-${m.label}`}
                    className="absolute top-0 whitespace-nowrap"
                    style={{ left: `${m.weekIndex * 22}px` }}
                  >
                    {m.label}
                  </span>
                ))}
              </div>

              {/* 正方形タイル群（週ごとの列 × 7日） */}
              <div className="flex gap-[4px]">
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-[4px]">
                    {week.map((day) => {
                      if (day.isFuture) {
                        return (
                          <div
                            key={day.key}
                            className="w-[18px] h-[18px] rounded-[5px] bg-transparent"
                          />
                        );
                      }

                      const isSelected = selectedDateKey === day.key;
                      const hasStory = (storiesCountByDate[day.key] || 0) > 0;
                      const level =
                        day.count <= 0
                          ? 0
                          : day.count <= 49
                          ? 1
                          : day.count <= 74
                          ? 2
                          : day.count <= 99
                          ? 3
                          : 4;

                      const cellStyleClass = hasStory
                        ? `story-rainbow-cell story-rainbow-${level}`
                        : `${getHeatmapColorClass(day.count)} border-2`;

                      return (
                        <button
                          key={day.key}
                          type="button"
                          onClick={() => setSelectedDateKey(day.key)}
                          title={`${day.key}: 復習 ${day.count}回 / 読解 ${
                            wordsByDate[day.key] || 0
                          }語`}
                          aria-label={`${day.key} 復習${day.count}回 読解${
                            wordsByDate[day.key] || 0
                          }語`}
                          className={`w-[18px] h-[18px] rounded-[5px] transition-transform ${cellStyleClass} ${
                            isSelected
                              ? 'ring-2 ring-slate-900 ring-offset-1 scale-110 z-10'
                              : 'hover:scale-110'
                          }`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 選択した日のサマリーバー */}
          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-bold text-slate-600">
              {selectedDateKey.replace(/-/g, '/')}
              {selectedDateKey === todayKey ? ' (今日)' : ''}
            </span>
            <div className="flex items-center space-x-3 text-slate-600">
              <span>
                復習:{' '}
                <strong className="font-mono text-blue-600">
                  {selectedDayReviews}
                </strong>{' '}
                枚
              </span>
              <span className="text-slate-300">•</span>
              <span>
                読解:{' '}
                <strong className="font-mono text-slate-900">
                  {selectedDayWords.toLocaleString()}
                </strong>{' '}
                語
              </span>
            </div>
          </div>
        </section>

        {/* 2. 統計カードグリッド */}
        <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {/* 現在の連続日数（最高連続記録をサブ表示） */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-500">
                現在の連続日数
              </span>
              <Flame className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <div className="text-2xl font-black font-mono text-slate-900 tracking-tight">
                {currentStreak}
                <span className="text-xs font-bold text-slate-500 ml-1">日</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                最高 {maxStreak}日 連続
              </p>
            </div>
          </div>

          {/* 習得した単語（復習フェーズ突入数） */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-500">
                習得した単語
              </span>
              <CheckCircle2 className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <div className="text-2xl font-black font-mono text-slate-900 tracking-tight">
                {reviewStateCount}
                <span className="text-xs font-bold text-slate-500 ml-1">語</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                全{cards.length}語中
              </p>
            </div>
          </div>

          {/* ストーリー累計読解語数 */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between col-span-2 sm:col-span-1">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-500">
                累計読解語数
              </span>
              <BookOpen className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <div className="text-2xl font-black font-mono text-slate-900 tracking-tight">
                {totalStoryWords.toLocaleString()}
                <span className="text-xs font-bold text-slate-500 ml-1">語</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                全{stories.length}本のストーリー
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
