import {
  fsrs,
  createEmptyCard,
  Rating,
  State,
  type Card as FSRSCard,
  type Grade,
  type RecordLogItem,
  generatorParameters
} from 'ts-fsrs';
import type { Flashcard, ReviewHistory, ReviewRating } from '../types';

/**
 * Creates a configured FSRS scheduler instance
 */
export function getFSRS(requestRetention = 0.9, maximumInterval = 36500) {
  const params = generatorParameters({
    request_retention: requestRetention,
    maximum_interval: maximumInterval,
  });
  return fsrs(params);
}

/**
 * Creates an initial empty FSRS card record
 */
export function createNewFSRSCard(now = new Date()): FSRSCard {
  return createEmptyCard(now);
}

/**
 * Given a card and a review rating, returns the updated FSRS card and log
 */
export function reviewCard(
  card: FSRSCard,
  rating: ReviewRating,
  reviewTime = new Date(),
  requestRetention = 0.9
): { card: FSRSCard; log: RecordLogItem['log'] } {
  const scheduler = getFSRS(requestRetention);
  const scheduled = scheduler.repeat(card, reviewTime);
  const result = scheduled[rating];
  return {
    card: result.card,
    log: result.log,
  };
}

export function getNextIntervalPreviews(
  card: FSRSCard,
  reviewTime = new Date(),
  requestRetention = 0.9
): Record<Grade, { intervalStr: string; due: Date }> {
  const scheduler = getFSRS(requestRetention);
  const scheduled = scheduler.repeat(card, reviewTime);

  const getStr = (due: Date): string => {
    const diffMs = due.getTime() - reviewTime.getTime();
    const diffMins = Math.round(diffMs / (1000 * 60));
    if (diffMins < 60) {
      const m = Math.max(1, diffMins);
      return `${m} ${m === 1 ? 'min' : 'mins'}`;
    }
    const diffHours = Math.round(diffMins / 60);
    if (diffHours < 24) {
      return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'}`;
    }
    const diffDays = Math.round(diffHours / 24);
    if (diffDays < 7) {
      return `${diffDays} ${diffDays === 1 ? 'day' : 'days'}`;
    }
    if (diffDays < 30) {
      const diffWeeks = Math.round(diffDays / 7);
      return `${diffWeeks} ${diffWeeks === 1 ? 'week' : 'weeks'}`;
    }
    const diffMonths = Math.round(diffDays / 30);
    if (diffMonths < 12) {
      return `${diffMonths} ${diffMonths === 1 ? 'month' : 'months'}`;
    }
    const diffYears = Math.round(diffDays / 365);
    return `${diffYears} ${diffYears === 1 ? 'year' : 'years'}`;
  };

  return {
    [Rating.Again]: {
      intervalStr: getStr(new Date(scheduled[Rating.Again].card.due)),
      due: new Date(scheduled[Rating.Again].card.due),
    },
    [Rating.Hard]: {
      intervalStr: getStr(new Date(scheduled[Rating.Hard].card.due)),
      due: new Date(scheduled[Rating.Hard].card.due),
    },
    [Rating.Good]: {
      intervalStr: getStr(new Date(scheduled[Rating.Good].card.due)),
      due: new Date(scheduled[Rating.Good].card.due),
    },
    [Rating.Easy]: {
      intervalStr: getStr(new Date(scheduled[Rating.Easy].card.due)),
      due: new Date(scheduled[Rating.Easy].card.due),
    },
  };
}

export function isCardDue(card: Flashcard, now = new Date()): boolean {
  if (card.fsrs.state === State.New) {
    return true;
  }
  const dueDate = new Date(card.fsrs.due);
  return dueDate.getTime() <= now.getTime();
}

export function getStateBadge(state: State): { label: string; color: string } {
  switch (state) {
    case State.New:
      return { label: '新規', color: 'bg-blue-500/20 text-blue-300 border-blue-500/30' };
    case State.Learning:
      return { label: '学習中', color: 'bg-amber-500/20 text-amber-300 border-amber-500/30' };
    case State.Review:
      return { label: '復習', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' };
    case State.Relearning:
      return { label: '再学習', color: 'bg-rose-500/20 text-rose-300 border-rose-500/30' };
    default:
      return { label: '通常', color: 'bg-slate-500/20 text-slate-300 border-slate-500/30' };
  }
}

export function getFSRSDueCards(
  cards: Flashcard[],
  newCardsPerDay: number,
  todayNewCount = 0,
  now = new Date()
): {
  dueCards: Flashcard[];
  newCards: Flashcard[];
  learningCards: Flashcard[];
  reviewCards: Flashcard[];
} {
  const learningCards = cards.filter(
    (c) =>
      (c.fsrs.state === State.Learning || c.fsrs.state === State.Relearning) &&
      new Date(c.fsrs.due).getTime() <= now.getTime()
  );

  const reviewCards = cards.filter(
    (c) =>
      c.fsrs.state === State.Review &&
      new Date(c.fsrs.due).getTime() <= now.getTime()
  );

  // 未学習の新規カード
  const allNewCards = cards.filter((c) => c.fsrs.state === State.New);

  // 残り新規カード枠（-1 または 9999以上は無制限）
  const isUnlimited = newCardsPerDay < 0 || newCardsPerDay >= 9999;
  const remainingQuota = isUnlimited
    ? allNewCards.length
    : Math.max(0, newCardsPerDay - todayNewCount);

  const newCards = allNewCards.slice(0, remainingQuota);

  return {
    dueCards: [...learningCards, ...reviewCards, ...newCards],
    newCards,
    learningCards,
    reviewCards,
  };
}

/**
 * 当日（0:00〜23:59）に復習予定のカード、および今日すでに復習したカードを抽出する。
 * 早朝で未消化のカードがなくても、夜に消化し終えた後でもターゲット単語を取得できる。
 */
export function getTodayStoryTargetCards(
  cards: Flashcard[],
  reviewLogs: ReviewHistory[],
  now = new Date()
): Flashcard[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();

  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const endOfTodayMs = endOfToday.getTime();

  // 今日すでに復習したカードIDを収集
  const reviewedTodayIds = new Set<string>();
  for (const log of reviewLogs) {
    const logTime = new Date(log.reviewedAt).getTime();
    if (logTime >= startOfTodayMs && logTime <= endOfTodayMs) {
      reviewedTodayIds.add(log.cardId);
    }
  }

  // ① 今日すでに復習済み または ② 今日中（23:59:59まで）に期日が来る学習中・復習カード
  const todayTargets = cards.filter((c) => {
    if (reviewedTodayIds.has(c.id)) return true;
    if (c.fsrs.state !== State.New) {
      const dueTime = new Date(c.fsrs.due).getTime();
      return dueTime <= endOfTodayMs;
    }
    return false;
  });

  // 万が一該当が0枚（新規カードのみ等）なら全カードをフォールバックとして返す
  return todayTargets.length > 0 ? todayTargets : cards;
}

/**
 * 当日（0:00〜23:59）に Passive mode で復習したカードのみを抽出する（Active mode 用）
 */
export function getTodayReviewedCards(
  cards: Flashcard[],
  reviewLogs: ReviewHistory[],
  now = new Date()
): Flashcard[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();

  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);
  const endOfTodayMs = endOfToday.getTime();

  const reviewedTodayIds = new Set<string>();
  for (const log of reviewLogs) {
    const logTime = new Date(log.reviewedAt).getTime();
    if (logTime >= startOfTodayMs && logTime <= endOfTodayMs) {
      reviewedTodayIds.add(log.cardId);
    }
  }

  return cards.filter((c) => reviewedTodayIds.has(c.id));
}


