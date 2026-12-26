import React, { useMemo, useState, useEffect, useRef } from 'react';
import { State } from 'ts-fsrs';
import {
  Menu,
  Flame,
  BookOpen,
  CheckCircle2,
  Zap,
  Gauge,
} from 'lucide-react';
import type { Flashcard, ReviewHistory, GeneratedStory } from '../types';
import { getReviewLogs } from '../services/storageService';
import { countTotalWordsInSentences } from '../services/storyService';
import {
  buildDailyXpMap,
  buildXpComparison,
  type XpComparePeriod,
} from '../services/xpService';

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

// フラッシュカード：復習枚数に応じた青の5段階濃淡
function getBlueHeatmapColorClass(count: number): string {
  if (count <= 0) return 'bg-slate-100 border-slate-200/70';
  if (count <= 49) return 'bg-blue-200 border-blue-300/60';
  if (count <= 74) return 'bg-blue-400 border-blue-500/60';
  if (count <= 99) return 'bg-blue-600 border-blue-700/60';
  return 'bg-blue-800 border-blue-900/60';
}

// ストーリー：読解語数に応じた緑（emerald）の5段階濃淡
function getEmeraldHeatmapColorClass(words: number): string {
  if (words <= 0) return 'bg-slate-100 border-slate-200/70';
  if (words <= 199) return 'bg-emerald-200 border-emerald-300/60';
  if (words <= 499) return 'bg-emerald-400 border-emerald-500/60';
  if (words <= 999) return 'bg-emerald-600 border-emerald-700/60';
  return 'bg-emerald-800 border-emerald-900/60';
}

export const CalendarTab: React.FC<CalendarTabProps> = ({
  cards,
  reviewLogs,
  stories = [],
  onOpenSidebar,
}) => {
  const reviewHeatmapScrollRef = useRef<HTMLDivElement | null>(null);
  const storyHeatmapScrollRef = useRef<HTMLDivElement | null>(null);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);
  const todayKey = useMemo(() => formatDateKey(today), [today]);

  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [xpPeriod, setXpPeriod] = useState<XpComparePeriod>('week');
  const [wpmRange, setWpmRange] = useState<10 | 20>(10);

  // 日別XP・累計XPの集計
  const { dailyXp, totalXp } = useMemo(() => {
    const logs = reviewLogs ?? getReviewLogs();
    return buildDailyXpMap(logs, stories);
  }, [reviewLogs, stories]);

  // 期間別の今期 vs 前期 XP比較データ
  const xpComparison = useMemo(
    () => buildXpComparison(dailyXp, xpPeriod, today),
    [dailyXp, xpPeriod, today]
  );

  // WPM測定済みストーリーを時系列（古い順）に並べる
  const wpmHistory = useMemo(() => {
    return stories
      .filter((s) => typeof s.measuredWpm === 'number' && s.measuredWpm > 0)
      .sort((a, b) => {
        const timeA = new Date(a.readAt ?? a.createdAt).getTime();
        const timeB = new Date(b.readAt ?? b.createdAt).getTime();
        return timeA - timeB;
      })
      .map((s) => {
        const d = new Date(s.readAt ?? s.createdAt);
        return {
          id: s.id,
          wpm: s.measuredWpm as number,
          label: `${d.getMonth() + 1}/${d.getDate()}`,
          title: s.titleEn,
        };
      });
  }, [stories]);

  // 直近5件の平均WPM・直近の推移データ・最高WPM
  const { recentAvgWpm, maxWpm, displayedWpmPoints } = useMemo(() => {
    if (wpmHistory.length === 0) {
      return {
        recentAvgWpm: null as number | null,
        maxWpm: null as number | null,
        displayedWpmPoints: [] as typeof wpmHistory,
      };
    }
    const last5 = wpmHistory.slice(-5);
    const avg = Math.round(
      last5.reduce((acc, item) => acc + item.wpm, 0) / last5.length
    );
    const max = Math.max(...wpmHistory.map((item) => item.wpm));
    return {
      recentAvgWpm: avg,
      maxWpm: max,
      displayedWpmPoints: wpmHistory.slice(-wpmRange),
    };
  }, [wpmHistory, wpmRange]);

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

  // 日別のストーリー読解語数・本数と、累計読解語数を集計（読了ボタンが押されたもののみ）
  const { wordsByDate, storiesCountByDate, totalStoryWords } = useMemo(() => {
    const wMap: Record<string, number> = {};
    const sMap: Record<string, number> = {};
    let total = 0;

    stories.forEach((story) => {
      if (!story.readAt) return; // 未読了のストーリーは集計から除外

      const wordCount =
        typeof story.totalWordCount === 'number' && story.totalWordCount > 0
          ? story.totalWordCount
          : countTotalWordsInSentences(story.sentences);

      total += wordCount;

      const key = formatDateKey(new Date(story.readAt));
      wMap[key] = (wMap[key] || 0) + wordCount;
      sMap[key] = (sMap[key] || 0) + 1;
    });

    return {
      wordsByDate: wMap,
      storiesCountByDate: sMap,
      totalStoryWords: total,
    };
  }, [stories]);

  // 初回表示時、両方のヒートマップの右端（最新日）へ自動スクロール
  useEffect(() => {
    if (reviewHeatmapScrollRef.current) {
      reviewHeatmapScrollRef.current.scrollLeft =
        reviewHeatmapScrollRef.current.scrollWidth;
    }
    if (storyHeatmapScrollRef.current) {
      storyHeatmapScrollRef.current.scrollLeft =
        storyHeatmapScrollRef.current.scrollWidth;
    }
  }, []);

  // 過去53週間（約1年分）のグリッドデータを生成（日曜始まり×週列）
  const { weeks, monthLabels, yearTotalReviews, yearTotalWords } = useMemo(() => {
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
      reviewCount: number;
      wordCount: number;
      isFuture: boolean;
    }[][] = [];

    const labels: { weekIndex: number; label: string }[] = [];
    let lastMonth = -1;
    let totalReviews = 0;
    let totalWords = 0;

    const cursor = new Date(startDate);
    for (let w = 0; w < totalWeeks; w++) {
      const weekCol: {
        date: Date;
        key: string;
        reviewCount: number;
        wordCount: number;
        isFuture: boolean;
      }[] = [];

      for (let d = 0; d < 7; d++) {
        const cellDate = new Date(cursor);
        const key = formatDateKey(cellDate);
        const isFuture = cellDate.getTime() > today.getTime();
        const reviewCount = isFuture ? 0 : reviewCountByDate[key] || 0;
        const wordCount = isFuture ? 0 : wordsByDate[key] || 0;

        if (!isFuture) {
          totalReviews += reviewCount;
          totalWords += wordCount;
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

        weekCol.push({ date: cellDate, key, reviewCount, wordCount, isFuture });
        cursor.setDate(cursor.getDate() + 1);
      }
      generatedWeeks.push(weekCol);
    }

    return {
      weeks: generatedWeeks,
      monthLabels: labels,
      yearTotalReviews: totalReviews,
      yearTotalWords: totalWords,
    };
  }, [today, reviewCountByDate, wordsByDate]);

  // 連続学習日数（現在ストリーク ＆ 最高連続日数）の計算（復習 or ストーリー読了のどちらかで継続）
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
            過去1年間: {yearTotalReviews.toLocaleString()} 回 /{' '}
            {yearTotalWords.toLocaleString()} 語
          </span>
        </div>

        {/* 1. 連続記録バナー（オレンジ背景＋炎のイラスト） */}
        <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-orange-400 via-orange-500 to-amber-500 p-6 sm:p-8 text-white shadow-sm">
          <div className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 rounded-full bg-yellow-300/25 blur-2xl" />
          <div className="pointer-events-none absolute -left-8 -bottom-12 h-36 w-36 rounded-full bg-amber-300/20 blur-2xl" />

          <div className="relative flex items-center justify-between gap-4">
            <div className="space-y-2">
              <span className="inline-flex items-center rounded-md bg-white/90 px-2.5 py-0.5 text-xs font-extrabold tracking-wide text-orange-600 shadow-xs">
                連続記録
              </span>
              <div className="flex items-baseline gap-2">
                <span className="text-6xl sm:text-7xl font-black leading-none tracking-tight font-mono drop-shadow-sm">
                  {currentStreak}
                </span>
                <span className="text-xl sm:text-2xl font-extrabold text-white/95">
                  日連続！
                </span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-white/90">
                最高 {maxStreak}日 連続
              </p>
            </div>

            <div className="relative flex-shrink-0 flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28">
              <Flame
                className="w-24 h-24 sm:w-28 sm:h-28 text-yellow-300 fill-yellow-300 drop-shadow-[0_4px_12px_rgba(255,255,255,0.45)]"
                strokeWidth={2.5}
                style={{
                  filter: 'drop-shadow(0 0 0 white)',
                }}
              />
              <div className="pointer-events-none absolute inset-0 rounded-full border-4 border-white/25 scale-90 opacity-0" />
            </div>
          </div>
        </section>

        {/* 2. 統計カードグリッド（2×2：累計XP / 習得した単語 / 累計読解語数 / 平均WPM） */}
        <section className="grid grid-cols-2 gap-2.5">
          {/* 累計XP */}
          <div className="bg-white border border-slate-200/80 rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-start gap-2.5">
            <Zap className="w-5 h-5 text-amber-500 fill-amber-400 flex-shrink-0 mt-0.5" />
            <div className="min-w-0 leading-tight">
              <div className="text-lg font-black font-mono text-slate-900 tracking-tight truncate">
                {totalXp.toLocaleString()}
                <span className="text-xs font-bold text-slate-500 ml-0.5">XP</span>
              </div>
              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                累計XP
              </div>
            </div>
          </div>

          {/* 習得した単語 */}
          <div className="bg-white border border-slate-200/80 rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <div className="min-w-0 leading-tight">
              <div className="text-lg font-black font-mono text-slate-900 tracking-tight truncate">
                {reviewStateCount.toLocaleString()}
                <span className="text-xs font-bold text-slate-500 ml-0.5">語</span>
              </div>
              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                習得した単語
              </div>
            </div>
          </div>

          {/* 累計読解語数 */}
          <div className="bg-white border border-slate-200/80 rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-start gap-2.5">
            <BookOpen className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
            <div className="min-w-0 leading-tight">
              <div className="text-lg font-black font-mono text-slate-900 tracking-tight truncate">
                {totalStoryWords.toLocaleString()}
                <span className="text-xs font-bold text-slate-500 ml-0.5">語</span>
              </div>
              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                累計読解語数
              </div>
            </div>
          </div>

          {/* 平均WPM（直近5件） */}
          <div className="bg-white border border-slate-200/80 rounded-2xl px-3.5 py-2.5 shadow-2xs flex items-start gap-2.5">
            <Gauge className="w-5 h-5 text-violet-600 flex-shrink-0 mt-0.5" />
            <div className="min-w-0 leading-tight">
              <div className="text-lg font-black font-mono text-slate-900 tracking-tight truncate">
                {recentAvgWpm !== null ? (
                  <>
                    {recentAvgWpm}
                    <span className="text-xs font-bold text-slate-500 ml-0.5">
                      WPM
                    </span>
                  </>
                ) : (
                  <span className="text-slate-300">--</span>
                )}
              </div>
              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                平均WPM（直近5件）
              </div>
            </div>
          </div>
        </section>

        {/* 3. フラッシュカード ヒートマップ（青） */}
        <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-6 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                フラッシュカード
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                過去1年間の復習: {yearTotalReviews.toLocaleString()} 回
              </p>
            </div>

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

          <div className="flex items-start">
            <div className="grid grid-rows-7 gap-[3px] pr-2 pt-5 text-[10px] font-bold text-slate-400 leading-[13px] flex-shrink-0">
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">月</span>
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">水</span>
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">金</span>
              <span className="h-[13px]" />
            </div>

            <div
              ref={reviewHeatmapScrollRef}
              className="flex-1 overflow-x-auto pb-1.5"
            >
              <div className="inline-block min-w-max">
                <div className="relative h-5 text-[10px] font-bold text-slate-400">
                  {monthLabels.map((m) => (
                    <span
                      key={`review-${m.weekIndex}-${m.label}`}
                      className="absolute top-0 whitespace-nowrap"
                      style={{ left: `${m.weekIndex * 16}px` }}
                    >
                      {m.label}
                    </span>
                  ))}
                </div>

                <div className="flex gap-[3px]">
                  {weeks.map((week, wIdx) => (
                    <div
                      key={`review-w-${wIdx}`}
                      className="grid grid-rows-7 gap-[3px]"
                    >
                      {week.map((day) => {
                        if (day.isFuture) {
                          return (
                            <div
                              key={`review-${day.key}`}
                              className="w-[13px] h-[13px] rounded-[3px] bg-transparent"
                            />
                          );
                        }

                        const isSelected = selectedDateKey === day.key;
                        const colorClass = getBlueHeatmapColorClass(
                          day.reviewCount
                        );

                        return (
                          <button
                            key={`review-${day.key}`}
                            type="button"
                            onClick={() => setSelectedDateKey(day.key)}
                            title={`${day.key}: ${day.reviewCount}回 復習`}
                            aria-label={`${day.key} ${day.reviewCount}回復習`}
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

          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-bold text-slate-600">
              {selectedDateKey.replace(/-/g, '/')}
              {selectedDateKey === todayKey ? ' (今日)' : ''}
            </span>
            <span className="text-slate-600">
              復習:{' '}
              <strong className="font-mono text-blue-600">
                {selectedDayReviews}
              </strong>{' '}
              枚
            </span>
          </div>
        </section>

        {/* 4. ストーリー ヒートマップ（緑） */}
        <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-6 shadow-2xs space-y-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                ストーリー
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                過去1年間の読解: {yearTotalWords.toLocaleString()} 語
              </p>
            </div>

            <div className="flex items-center space-x-1.5 text-[10px] font-bold text-slate-400">
              <span>少</span>
              <span className="w-3 h-3 rounded-[3px] bg-slate-100 border border-slate-200/70" />
              <span className="w-3 h-3 rounded-[3px] bg-emerald-200 border border-emerald-300/60" />
              <span className="w-3 h-3 rounded-[3px] bg-emerald-400 border border-emerald-500/60" />
              <span className="w-3 h-3 rounded-[3px] bg-emerald-600 border border-emerald-700/60" />
              <span className="w-3 h-3 rounded-[3px] bg-emerald-800 border border-emerald-900/60" />
              <span>多</span>
            </div>
          </div>

          <div className="flex items-start">
            <div className="grid grid-rows-7 gap-[3px] pr-2 pt-5 text-[10px] font-bold text-slate-400 leading-[13px] flex-shrink-0">
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">月</span>
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">水</span>
              <span className="h-[13px]" />
              <span className="h-[13px] flex items-center">金</span>
              <span className="h-[13px]" />
            </div>

            <div
              ref={storyHeatmapScrollRef}
              className="flex-1 overflow-x-auto pb-1.5"
            >
              <div className="inline-block min-w-max">
                <div className="relative h-5 text-[10px] font-bold text-slate-400">
                  {monthLabels.map((m) => (
                    <span
                      key={`story-${m.weekIndex}-${m.label}`}
                      className="absolute top-0 whitespace-nowrap"
                      style={{ left: `${m.weekIndex * 16}px` }}
                    >
                      {m.label}
                    </span>
                  ))}
                </div>

                <div className="flex gap-[3px]">
                  {weeks.map((week, wIdx) => (
                    <div
                      key={`story-w-${wIdx}`}
                      className="grid grid-rows-7 gap-[3px]"
                    >
                      {week.map((day) => {
                        if (day.isFuture) {
                          return (
                            <div
                              key={`story-${day.key}`}
                              className="w-[13px] h-[13px] rounded-[3px] bg-transparent"
                            />
                          );
                        }

                        const isSelected = selectedDateKey === day.key;
                        const colorClass = getEmeraldHeatmapColorClass(
                          day.wordCount
                        );

                        return (
                          <button
                            key={`story-${day.key}`}
                            type="button"
                            onClick={() => setSelectedDateKey(day.key)}
                            title={`${day.key}: ${day.wordCount.toLocaleString()}語 読解`}
                            aria-label={`${day.key} ${day.wordCount}語読解`}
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

          <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono font-bold text-slate-600">
              {selectedDateKey.replace(/-/g, '/')}
              {selectedDateKey === todayKey ? ' (今日)' : ''}
            </span>
            <span className="text-slate-600">
              読解:{' '}
              <strong className="font-mono text-emerald-600">
                {selectedDayWords.toLocaleString()}
              </strong>{' '}
              語
            </span>
          </div>
        </section>

        {/* 5. XP 比較折れ線グラフ（今週vs先週 / 今月vs先月 / 今年vs去年） */}
        <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-6 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-2">
              <Zap className="w-4 h-4 text-amber-500 fill-amber-400" />
              <h3 className="text-sm font-extrabold text-slate-900">XP 推移</h3>
            </div>

            {/* 期間切り替えセグメント */}
            <div className="flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-bold">
              {(
                [
                  { id: 'week', label: '週間' },
                  { id: 'month', label: '月間' },
                  { id: 'year', label: '年間' },
                ] as { id: XpComparePeriod; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setXpPeriod(tab.id)}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    xpPeriod === tab.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* 凡例 ＆ 期間合計XP */}
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-500" />
                <span className="font-bold text-blue-600">
                  {xpComparison.currentLabel}
                </span>
              </div>
              <span className="font-mono font-black text-blue-600">
                {xpComparison.currentTotal.toLocaleString()} XP
              </span>
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <span className="w-2.5 h-2.5 rounded-full border-2 border-slate-400 bg-white" />
                <span className="font-bold text-slate-500">
                  {xpComparison.previousLabel}
                </span>
              </div>
              <span className="font-mono font-bold text-slate-500">
                {xpComparison.previousTotal.toLocaleString()} XP
              </span>
            </div>
          </div>

          {/* カスタムSVG折れ線グラフ */}
          {(() => {
            const pts = xpComparison.points;
            const rawMax = Math.max(
              ...pts.map((p) => Math.max(p.current, p.previous)),
              10
            );
            const step =
              rawMax <= 20
                ? 5
                : rawMax <= 100
                ? 25
                : Math.ceil(rawMax / 4 / 10) * 10;
            const yMax = step * 4;

            const width = 360;
            const height = 150;
            const padL = 34;
            const padR = 12;
            const padT = 12;
            const padB = 24;
            const chartW = width - padL - padR;
            const chartH = height - padT - padB;

            const getX = (idx: number) =>
              pts.length <= 1 ? padL : padL + (idx / (pts.length - 1)) * chartW;
            const getY = (val: number) => padT + chartH - (val / yMax) * chartH;

            const prevPolyline = pts
              .map((p, i) => `${getX(i)},${getY(p.previous)}`)
              .join(' ');
            const currPolyline = pts
              .map((p, i) => `${getX(i)},${getY(p.current)}`)
              .join(' ');

            return (
              <div className="w-full overflow-hidden">
                <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto">
                  {/* 横グリッド線 ＆ Y軸ラベル */}
                  {[0, 1, 2, 3, 4].map((i) => {
                    const val = step * i;
                    const y = getY(val);
                    return (
                      <g key={i}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={width - padR}
                          y2={y}
                          stroke="#e2e8f0"
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 6}
                          y={y + 3}
                          textAnchor="end"
                          className="fill-slate-400 text-[9px] font-mono"
                        >
                          {val}
                        </text>
                      </g>
                    );
                  })}

                  {/* 前期ライン（グレー） */}
                  <polyline
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={prevPolyline}
                  />
                  {/* 今期ライン（青） */}
                  <polyline
                    fill="none"
                    stroke="#3b82f6"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={currPolyline}
                  />

                  {/* データポイント ＆ X軸ラベル */}
                  {pts.map((p, i) => {
                    const x = getX(i);
                    const showDot =
                      xpPeriod !== 'month' || p.current > 0 || p.previous > 0;
                    return (
                      <g key={i}>
                        {showDot && (
                          <>
                            <circle
                              cx={x}
                              cy={getY(p.previous)}
                              r={xpPeriod === 'month' ? 2.2 : 3.5}
                              fill="#ffffff"
                              stroke="#94a3b8"
                              strokeWidth="1.8"
                            />
                            <circle
                              cx={x}
                              cy={getY(p.current)}
                              r={xpPeriod === 'month' ? 2.5 : 4}
                              fill="#3b82f6"
                            />
                          </>
                        )}
                        {p.label && (
                          <text
                            x={x}
                            y={height - 6}
                            textAnchor="middle"
                            className="fill-slate-400 text-[9px] font-bold"
                          >
                            {p.label}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })()}
        </section>

        {/* 6. WPM 推移折れ線グラフ */}
        <section className="bg-white border border-slate-200/80 rounded-3xl p-4 sm:p-6 shadow-2xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center space-x-2">
              <Gauge className="w-4 h-4 text-violet-600" />
              <h3 className="text-sm font-extrabold text-slate-900">WPM 推移</h3>
            </div>

            {/* 件数切り替えセグメント */}
            <div className="flex bg-slate-100 p-0.5 rounded-xl text-[11px] font-bold">
              {([10, 20] as const).map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setWpmRange(count)}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    wpmRange === count
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  直近{count}件
                </button>
              ))}
            </div>
          </div>

          {/* サマリー */}
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center space-x-2">
              <span className="w-2.5 h-2.5 rounded-full bg-violet-500" />
              <span className="font-bold text-violet-600">
                直近5件平均: {recentAvgWpm !== null ? `${recentAvgWpm} WPM` : '--'}
              </span>
            </div>
            <span className="font-mono font-bold text-slate-500">
              最高: {maxWpm !== null ? `${maxWpm} WPM` : '--'}
            </span>
          </div>

          {/* カスタムSVG折れ線グラフ */}
          {displayedWpmPoints.length === 0 ? (
            <div className="py-10 text-center text-xs font-bold text-slate-400">
              WPM測定済みのストーリーがまだありません
            </div>
          ) : (
            (() => {
              const pts = displayedWpmPoints;
              const rawMax = Math.max(...pts.map((p) => p.wpm), 100);
              const rawMin = Math.min(...pts.map((p) => p.wpm), 0);
              const yMin = Math.max(0, Math.floor((rawMin - 20) / 20) * 20);
              const step = Math.max(
                20,
                Math.ceil((rawMax + 20 - yMin) / 4 / 10) * 10
              );
              const yMax = yMin + step * 4;

              const width = 360;
              const height = 150;
              const padL = 34;
              const padR = 14;
              const padT = 14;
              const padB = 24;
              const chartW = width - padL - padR;
              const chartH = height - padT - padB;

              const getX = (idx: number) =>
                pts.length <= 1
                  ? padL + chartW / 2
                  : padL + (idx / (pts.length - 1)) * chartW;
              const getY = (val: number) =>
                padT + chartH - ((val - yMin) / (yMax - yMin)) * chartH;

              const polyline = pts
                .map((p, i) => `${getX(i)},${getY(p.wpm)}`)
                .join(' ');

              const labelInterval = pts.length > 10 ? 3 : pts.length > 6 ? 2 : 1;

              return (
                <div className="w-full overflow-hidden">
                  <svg
                    viewBox={`0 0 ${width} ${height}`}
                    className="w-full h-auto"
                  >
                    {/* 横グリッド線 ＆ Y軸ラベル */}
                    {[0, 1, 2, 3, 4].map((i) => {
                      const val = yMin + step * i;
                      const y = getY(val);
                      return (
                        <g key={i}>
                          <line
                            x1={padL}
                            y1={y}
                            x2={width - padR}
                            y2={y}
                            stroke="#e2e8f0"
                            strokeWidth="1"
                          />
                          <text
                            x={padL - 6}
                            y={y + 3}
                            textAnchor="end"
                            className="fill-slate-400 text-[9px] font-mono"
                          >
                            {val}
                          </text>
                        </g>
                      );
                    })}

                    {/* WPMライン（紫） */}
                    {pts.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="#8b5cf6"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={polyline}
                      />
                    )}

                    {/* データポイント ＆ X軸ラベル */}
                    {pts.map((p, i) => {
                      const x = getX(i);
                      const y = getY(p.wpm);
                      const showLabel =
                        i === 0 ||
                        i === pts.length - 1 ||
                        i % labelInterval === 0;
                      return (
                        <g key={p.id}>
                          <circle
                            cx={x}
                            cy={y}
                            r={pts.length > 12 ? 3 : 4}
                            fill="#8b5cf6"
                          >
                            <title>{`${p.label} ${p.title}: ${p.wpm} WPM`}</title>
                          </circle>
                          {showLabel && (
                            <text
                              x={x}
                              y={height - 6}
                              textAnchor="middle"
                              className="fill-slate-400 text-[9px] font-bold"
                            >
                              {p.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              );
            })()
          )}
        </section>
      </div>
    </div>
  );
};

