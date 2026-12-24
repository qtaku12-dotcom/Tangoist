import type { GeneratedStory, ReviewHistory } from '../types';
import { countTotalWordsInSentences } from './storyService';

export const XP_RULES = {
  FSRS_REVIEW: 1,         // FSRS 4評価一律 1 XP
  STORY_WORDS_PER_XP: 10, // ストーリー 10語あたり 1 XP
  QUIZ_CORRECT: 15,       // WPM理解度クイズ 1問正解あたり 15 XP
} as const;

export type XpComparePeriod = 'week' | 'month' | 'year';

export interface XpComparisonPoint {
  label: string;
  current: number;
  previous: number;
}

export interface XpComparisonData {
  currentLabel: string;
  previousLabel: string;
  currentTotal: number;
  previousTotal: number;
  points: XpComparisonPoint[];
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * ストーリー1本あたりの獲得XPを計算（読了済みのみ）
 */
export function calculateStoryXp(story: GeneratedStory): number {
  if (!story.readAt) return 0;

  const wordCount =
    typeof story.totalWordCount === 'number' && story.totalWordCount > 0
      ? story.totalWordCount
      : countTotalWordsInSentences(story.sentences);

  const readingXp = Math.floor(wordCount / XP_RULES.STORY_WORDS_PER_XP);
  const quizXp = (story.quizCorrectCount || 0) * XP_RULES.QUIZ_CORRECT;

  return readingXp + quizXp;
}

/**
 * 日別XPマップ（YYYY-MM-DD -> XP）と累計XPを算出
 */
export function buildDailyXpMap(
  reviewLogs: ReviewHistory[],
  stories: GeneratedStory[]
): { dailyXp: Record<string, number>; totalXp: number } {
  const dailyXp: Record<string, number> = {};
  let totalXp = 0;

  // 1. FSRSレビュー（一律 1 XP）
  for (const log of reviewLogs) {
    const key = formatDateKey(new Date(log.reviewedAt));
    dailyXp[key] = (dailyXp[key] || 0) + XP_RULES.FSRS_REVIEW;
    totalXp += XP_RULES.FSRS_REVIEW;
  }

  // 2. ストーリー読了（10語あたり 1 XP）＋ WPMクイズ正解（15 XP / 問）
  for (const story of stories) {
    if (!story.readAt) continue;
    const xp = calculateStoryXp(story);
    if (xp <= 0) continue;

    const key = formatDateKey(new Date(story.readAt));
    dailyXp[key] = (dailyXp[key] || 0) + xp;
    totalXp += xp;
  }

  return { dailyXp, totalXp };
}

/**
 * 期間別（週間・月間・年間）の「今期 vs 前期」比較データを生成
 */
export function buildXpComparison(
  dailyXp: Record<string, number>,
  period: XpComparePeriod,
  now = new Date()
): XpComparisonData {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const points: XpComparisonPoint[] = [];
  let currentTotal = 0;
  let previousTotal = 0;

  if (period === 'week') {
    const dayNames = ['日', '月', '火', '水', '木', '金', '土'];
    // 直近7日間 vs その前の7日間
    for (let i = 6; i >= 0; i--) {
      const currDate = new Date(today);
      currDate.setDate(today.getDate() - i);
      const prevDate = new Date(currDate);
      prevDate.setDate(currDate.getDate() - 7);

      const currVal = dailyXp[formatDateKey(currDate)] || 0;
      const prevVal = dailyXp[formatDateKey(prevDate)] || 0;

      currentTotal += currVal;
      previousTotal += prevVal;

      points.push({
        label: dayNames[currDate.getDay()],
        current: currVal,
        previous: prevVal,
      });
    }

    return {
      currentLabel: '今週 (直近7日)',
      previousLabel: '先週',
      currentTotal,
      previousTotal,
      points,
    };
  }

  if (period === 'month') {
    const currYear = today.getFullYear();
    const currMonth = today.getMonth();
    const prevMonthDate = new Date(currYear, currMonth - 1, 1);
    const prevYear = prevMonthDate.getFullYear();
    const prevMonth = prevMonthDate.getMonth();

    const daysInCurr = new Date(currYear, currMonth + 1, 0).getDate();
    const daysInPrev = new Date(prevYear, prevMonth + 1, 0).getDate();
    const maxDays = Math.max(daysInCurr, daysInPrev);

    for (let d = 1; d <= maxDays; d++) {
      let currVal = 0;
      if (d <= daysInCurr) {
        const currDate = new Date(currYear, currMonth, d);
        if (currDate <= today) {
          currVal = dailyXp[formatDateKey(currDate)] || 0;
        }
      }

      let prevVal = 0;
      if (d <= daysInPrev) {
        const prevDate = new Date(prevYear, prevMonth, d);
        prevVal = dailyXp[formatDateKey(prevDate)] || 0;
      }

      currentTotal += currVal;
      previousTotal += prevVal;

      points.push({
        label: d === 1 || d % 5 === 0 || d === maxDays ? `${d}` : '',
        current: currVal,
        previous: prevVal,
      });
    }

    return {
      currentLabel: '今月',
      previousLabel: '先月',
      currentTotal,
      previousTotal,
      points,
    };
  }

  // year: 今年(1〜12月) vs 去年(1〜12月)
  const currYear = today.getFullYear();
  const prevYear = currYear - 1;
  const currMonths = new Array(12).fill(0);
  const prevMonths = new Array(12).fill(0);

  Object.entries(dailyXp).forEach(([key, xp]) => {
    const [yStr, mStr] = key.split('-');
    const y = Number(yStr);
    const m = Number(mStr) - 1;
    if (y === currYear) currMonths[m] += xp;
    else if (y === prevYear) prevMonths[m] += xp;
  });

  for (let m = 0; m < 12; m++) {
    const currVal = currMonths[m];
    const prevVal = prevMonths[m];
    currentTotal += currVal;
    previousTotal += prevVal;

    points.push({
      label: `${m + 1}月`,
      current: currVal,
      previous: prevVal,
    });
  }

  return {
    currentLabel: `${currYear}年`,
    previousLabel: `${prevYear}年`,
    currentTotal,
    previousTotal,
    points,
  };
}
