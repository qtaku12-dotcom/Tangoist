import React, { useMemo, useState, useEffect, useRef } from 'react';
import { State } from 'ts-fsrs';
import {
  Menu,
  Flame,
  Award,
  Clock,
  TrendingUp,
  MousePointerClick,
  CheckCircle2,
} from 'lucide-react';
import type { Flashcard, ReviewHistory, DailyUsageStat } from '../types';
import { getReviewLogs } from '../services/storageService';

interface CalendarTabProps {
  cards: Flashcard[];
  reviewLogs?: ReviewHistory[];
  usageStats?: Record<string, DailyUsageStat>;
  onOpenSidebar: () => void;
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(date.getDate()).padStart(2, '0')}`;
}

function formatDurationJa(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  if (sec < 60) return `${sec}秒`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}分`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours}時間${remMins}分` : `${hours}時間`;
}

// 復習枚数に応じた青の5段階濃淡
function getHeatmapColorClass(count: number): string {
  if (count <= 0) return 'bg-slate-100 border-slate-200/70';
  if (count <= 9) return 'bg-blue-200 border-blue-300/60';
  if (count <= 24) return 'bg-blue-400 border-blue-500/60';
  if (count <= 49) return 'bg-blue-600 border-blue-700/60';
  return 'bg-blue-800 border-blue-900/60';
}

export const CalendarTab: React.FC<CalendarTabProps> = ({
  cards,
  reviewLogs,
  usageStats = {},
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
    const dayOfWeek = endDay.getDay(); // 0: Sun ~ 6: Sat

    // 今週の日曜日を算出してから 52週前 の日曜日を開始日にする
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

        // 月の切り替わり（週の先頭付近）で月ラベルを記録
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

  // 連続学習日数（現在ストリーク ＆ 最高連続日数）の計算
  const { currentStreak, maxStreak } = useMemo(() => {
    const activeKeys = Object.keys(reviewCountByDate)
      .filter((k) => reviewCountByDate[k] > 0)
      .sort();

    if (activeKeys.length === 0) {
      return { currentStreak: 0, maxStreak: 0 };
    }

    // 最高連続日数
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

    // 現在の連続日数（今日または昨日学習していれば継続中）
    let current = 0;
    const checkCursor = new Date(today);
    if (!reviewCountByDate[formatDateKey(checkCursor)]) {
      checkCursor.setDate(checkCursor.getDate() - 1);
    }
    while (reviewCountByDate[formatDateKey(checkCursor)] > 0) {
      current++;
      checkCursor.setDate(checkCursor.getDate() - 1);
    }

    return { currentStreak: current, maxStreak: best };
  }, [reviewCountByDate, today]);

  // 復習に回った（習得フェーズ State.Review に入った）単語数
  const { reviewStateCount, learningStateCount } = useMemo(() => {
    let reviewCnt = 0;
    let learningCnt = 0;
    cards.forEach((c) => {
      if (c.fsrs.state === State.Review) {
        reviewCnt++;
      } else if (
        c.fsrs.state === State.Learning ||
        c.fsrs.state === State.Relearning
      ) {
        learningCnt++;
      }
    });
    return { reviewStateCount: reviewCnt, learningStateCount: learningCnt };
  }, [cards]);

  // アプリ利用時間・起動回数・1日平均の計算
  const { totalSeconds, avgSecondsPerDay, totalOpens } = useMemo(() => {
    const entries = Object.entries(usageStats);
    let secSum = 0;
    let openSum = 0;

    entries.forEach(([, stat]) => {
      secSum += stat.seconds || 0;
      openSum += stat.opens || 0;
    });

    // 計測開始日（または全利用日数）から今日までの経過日数で1日平均を算出
    const allRecordedDates = [
      ...Object.keys(usageStats),
      ...Object.keys(reviewCountByDate),
    ].sort();

    let spanDays = 1;
    if (allRecordedDates.length > 0) {
      const firstDate = new Date(allRecordedDates[0] + 'T00:00:00');
      const diff = Math.floor(
        (today.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24)
      );
      spanDays = Math.max(1, diff + 1);
    }

    // usageStats 記録開始後の日数ベース（まだ記録日が浅い場合に極端に薄まらないよう調整）
    const usageRecordedDays = Math.max(1, entries.filter(([, s]) => s.seconds > 0 || s.opens > 0).length);
    const divisor = Math.min(spanDays, Math.max(1, usageRecordedDays));

    return {
      totalSeconds: secSum,
      avgSecondsPerDay: Math.round(secSum / divisor),
      totalOpens: openSum,
    };
  }, [usageStats, reviewCountByDate, today]);

  const selectedDayReviews = reviewCountByDate[selectedDateKey] || 0;
  const selectedDayUsage = usageStats[selectedDateKey];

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

        {/* 1. GitHub風 草ヒートマップカード */}
        <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-6 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                学習ヒートマップ
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 md:hidden">
                過去1年間の復習: {yearTotalReviews.toLocaleString()} 回
              </p>
            </div>

            {/* 濃淡の凡例（Less -> More） */}
            <div className="flex items-center space-x-1.5 text-[10px] font-bold text-slate-400">
              <span>少</span>
              <span className="w-3 h-3 rounded-[3px] bg-slate-100 border border-slate-200/70" />
              <span className="w-3 h-3 rounded-[3px] bg-blue-200 border border-blue-300/60" />
              <span className="w-3 h-3 rounded-[3px] bg-blue-400 border border-blue-500/60" />
              <span className="w-3 h-3 rounded-[3px] bg-blue-600 border border-blue-700/60" />
              <span className="w-3 h-3 rounded-[3px] bg-blue-800 border border-blue-900/60" />
              <span>多</span>
            </div>
          </div>

          {/* ヒートマップ横スクロール領域 */}
          <div className="flex items-start">
            {/* 左端の曜日ラベル */}
            <div className="grid grid-rows-7 gap-[3px] pr-2 pt-5 text-[10px] font-bold text-slate-400 leading-[13px] flex-shrink-0">
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">月</span>
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">水</span>
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">金</span>
              <span className="h-[13px]" />
            </div>

            {/* 53週分のグリッド */}
            <div
              ref={heatmapScrollRef}
              className="flex-1 overflow-x-auto pb-1.5"
            >
              <div className="inline-block min-w-max">
                {/* 月ラベル行 */}
                <div className="relative h-5 text-[10px] font-bold text-slate-400">
                  {monthLabels.map((m) => (
                    <span
                      key={`${m.weekIndex}-${m.label}`}
                      className="absolute top-0 whitespace-nowrap"
                      style={{ left: `${m.weekIndex * 16}px` }}
                    >
                      {m.label}
                    </span>
                  ))}
                </div>

                {/* 正方形タイル群（週ごとの列 × 7曜日） */}
                <div className="flex gap-[3px]">
                  {weeks.map((week, wIdx) => (
                    <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                      {week.map((day) => {
                        if (day.isFuture) {
                          return (
                            <div
                              key={day.key}
                              className="w-[13px] h-[13px] rounded-[3px] bg-transparent"
                            />
                          );
                        }

                        const isSelected = selectedDateKey === day.key;
                        const colorClass = getHeatmapColorClass(day.count);

                        return (
                          <button
                            key={day.key}
                            type="button"
                            onClick={() => setSelectedDateKey(day.key)}
                            title={`${day.key}: ${day.count}回 復習`}
                            aria-label={`${day.key} ${day.count}回復習`}
                            className={`w-[13px] h-[13px] rounded-[3px] border transition-transform ${colorClass} ${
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
                利用:{' '}
                <strong className="font-mono text-slate-900">
                  {formatDurationJa(selectedDayUsage?.seconds || 0)}
                </strong>
              </span>
            </div>
          </div>
        </section>

        {/* 2. 統計カードグリッド */}
        <section className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {/* 最高連続日数 */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-500">
                最高連続日数
              </span>
              <Award className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <div className="text-2xl font-black font-mono text-slate-900 tracking-tight">
                {maxStreak}
                <span className="text-xs font-bold text-slate-500 ml-1">日</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 flex items-center space-x-1">
                <Flame className="w-3 h-3 text-blue-500 inline" />
                <span>現在 {currentStreak}日 連続</span>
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
                全 {cards.length}語 中（学習中 {learningStateCount}語）
              </p>
            </div>
          </div>

          {/* 総利用時間 */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-500">
                総オープン時間
              </span>
              <Clock className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black font-mono text-slate-900 tracking-tight">
                {formatDurationJa(totalSeconds)}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                累計アクティブ時間
              </p>
            </div>
          </div>

          {/* 1日平均時間 */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-500">
                1日平均時間
              </span>
              <TrendingUp className="w-4 h-4 text-blue-600" />
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black font-mono text-slate-900 tracking-tight">
                {formatDurationJa(avgSecondsPerDay)}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                今日: {formatDurationJa(usageStats[todayKey]?.seconds || 0)}
              </p>
            </div>
          </div>

          {/* アプリを開いた回数 */}
          <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between col-span-2 sm:col-span-2">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span className="text-xs font-bold text-slate-500">
                アプリを開いた回数
              </span>
              <MousePointerClick className="w-4 h-4 text-blue-600" />
            </div>
            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-2xl font-black font-mono text-slate-900 tracking-tight">
                  {totalOpens.toLocaleString()}
                </span>
                <span className="text-xs font-bold text-slate-500 ml-1">回</span>
              </div>
              <span className="text-xs font-bold text-blue-600 bg-blue-50 px-2.5 py-1 rounded-full font-mono">
                今日 {usageStats[todayKey]?.opens || 0} 回
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};



