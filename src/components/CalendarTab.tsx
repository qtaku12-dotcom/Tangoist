import React, { useState, useMemo, useRef } from 'react';
import { State } from 'ts-fsrs';
import { ChevronRight, ChevronLeft } from 'lucide-react';
import type { Flashcard, ReviewHistory } from '../types';
import { getReviewLogs } from '../services/storageService';

interface CalendarTabProps {
  cards: Flashcard[];
  reviewLogs?: ReviewHistory[];
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export const CalendarTab: React.FC<CalendarTabProps> = ({ cards, reviewLogs }) => {
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => formatDateKey(today), [today]);

  const [viewDate, setViewDate] = useState<Date>(
    new Date(today.getFullYear(), today.getMonth(), 1)
  );

  // 横スワイプ用のステート
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);

  // 過去に学習（復習）したユニーク単語数を日付ごとに集計
  const reviewedCountByDate = useMemo(() => {
    const setsByDate: Record<string, Set<string>> = {};
    try {
      const logs = reviewLogs ?? getReviewLogs();
      logs.forEach((log) => {
        const key = formatDateKey(new Date(log.reviewedAt));
        if (!setsByDate[key]) setsByDate[key] = new Set();
        setsByDate[key].add(log.cardId);
      });
    } catch (e) {
      console.error(e);
    }

    const counts: Record<string, number> = {};
    Object.entries(setsByDate).forEach(([key, set]) => {
      counts[key] = set.size;
    });
    return counts;
  }, [reviewLogs]);

  // 今日以降の復習予定単語数を日付ごとに集計
  const dueCountByDate = useMemo(() => {
    const counts: Record<string, number> = {};
    const startOfToday = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate()
    ).getTime();

    cards.forEach((card) => {
      if (card.fsrs.state === State.New) return;
      const dueDate = new Date(card.fsrs.due);
      const startOfDue = new Date(
        dueDate.getFullYear(),
        dueDate.getMonth(),
        dueDate.getDate()
      ).getTime();
      const targetDate = startOfDue <= startOfToday ? today : dueDate;
      const key = formatDateKey(targetDate);
      counts[key] = (counts[key] || 0) + 1;
    });

    return counts;
  }, [cards, today]);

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
      reviewedCount: number;
      dueCount: number;
    }[] = [];

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevMonthLastDate - i;
      const date = new Date(year, month - 1, d);
      const key = formatDateKey(date);
      days.push({
        key,
        dayNumber: d,
        isCurrentMonth: false,
        isToday: false,
        reviewedCount: reviewedCountByDate[key] || 0,
        dueCount: dueCountByDate[key] || 0,
      });
    }

    for (let d = 1; d <= lastDate; d++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isToday = key === todayKey;
      days.push({
        key,
        dayNumber: d,
        isCurrentMonth: true,
        isToday,
        reviewedCount: reviewedCountByDate[key] || 0,
        dueCount: dueCountByDate[key] || 0,
      });
    }

    const remainingDays = 7 - (days.length % 7);
    if (remainingDays < 7) {
      for (let d = 1; d <= remainingDays; d++) {
        const date = new Date(year, month + 1, d);
        const key = formatDateKey(date);
        days.push({
          key,
          dayNumber: d,
          isCurrentMonth: false,
          isToday: false,
          reviewedCount: reviewedCountByDate[key] || 0,
          dueCount: dueCountByDate[key] || 0,
        });
      }
    }

    return days;
  }, [viewDate, reviewedCountByDate, dueCountByDate, todayKey]);

  const rowCount = Math.ceil(calendarDays.length / 7);

  const goToPrevMonth = () => {
    setViewDate((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const goToNextMonth = () => {
    setViewDate((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;

    // 縦方向のスクロール操作と誤認しないよう横移動が大きいときだけ追従
    if (Math.abs(dx) > Math.abs(dy)) {
      setDragX(dx * 0.35);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (!isDragging || !pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;

    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) {
        goToNextMonth();
      } else {
        goToPrevMonth();
      }
    }

    setIsDragging(false);
    setDragX(0);
    pointerStartRef.current = null;
  };

  return (
    <div
      className="flex-1 flex flex-col w-full h-full bg-white select-none overflow-hidden touch-pan-y"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* ヘッダーバー（年月・今月・前後ボタン） */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-2.5 border-b border-slate-200 flex-shrink-0 bg-white">
        <span className="text-base sm:text-lg font-extrabold text-slate-900 font-mono">
          {viewDate.getFullYear()}年 {viewDate.getMonth() + 1}月
        </span>
        <div className="flex items-center space-x-1">
          <button
            type="button"
            onClick={() =>
              setViewDate(new Date(today.getFullYear(), today.getMonth(), 1))
            }
            className="px-2.5 py-1 text-xs font-bold text-blue-600 hover:bg-blue-50 rounded-lg transition"
          >
            今月
          </button>
          <button
            type="button"
            onClick={goToPrevMonth}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
            aria-label="前月"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={goToNextMonth}
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
            aria-label="次月"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 曜日ヘッダー */}
      <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/70 text-center text-[11px] font-bold text-slate-400 py-1.5 flex-shrink-0">
        <span className="text-rose-400">日</span>
        <span>月</span>
        <span>火</span>
        <span>水</span>
        <span>木</span>
        <span>金</span>
        <span className="text-blue-500">土</span>
      </div>

      {/* カレンダー本体（画面下部まで全面表示） */}
      <div
        className="flex-1 grid grid-cols-7 min-h-0"
        style={{
          gridTemplateRows: `repeat(${rowCount}, minmax(0, 1fr))`,
          transform: `translate3d(${dragX}px, 0, 0)`,
          transition: isDragging ? 'none' : 'transform 0.2s ease-out',
        }}
      >
        {calendarDays.map((day, idx) => {
          const isLastCol = idx % 7 === 6;
          const isLastRow = idx >= calendarDays.length - 7;
          const isPast = day.key < todayKey;
          const isFuture = day.key > todayKey;

          return (
            <div
              key={day.key}
              className={`flex flex-col items-center justify-between p-1.5 sm:p-2 ${
                !isLastCol ? 'border-r border-slate-100' : ''
              } ${!isLastRow ? 'border-b border-slate-100' : ''} ${
                day.isToday
                  ? 'bg-blue-50/40'
                  : day.isCurrentMonth
                  ? 'bg-white'
                  : 'bg-slate-50/60'
              }`}
            >
              {/* 日付数字 */}
              <span
                className={`w-6 h-6 flex items-center justify-center rounded-full text-xs font-mono font-bold ${
                  day.isToday
                    ? 'bg-blue-600 text-white'
                    : day.isCurrentMonth
                    ? 'text-slate-800'
                    : 'text-slate-300'
                }`}
              >
                {day.dayNumber}
              </span>

              {/* 単語数表示（過去の実績 / 今日・未来の復習予定） */}
              <div className="w-full flex flex-col items-center gap-1 mt-auto">
                {/* 過去日、または今日すでに学習した単語数 */}
                {(isPast || day.isToday) && day.reviewedCount > 0 && (
                  <span
                    className={`text-[10px] sm:text-[11px] font-mono font-bold px-1.5 py-0.5 rounded-md whitespace-nowrap leading-none ${
                      day.isCurrentMonth
                        ? 'bg-slate-200/85 text-slate-700'
                        : 'bg-slate-100 text-slate-400'
                    }`}
                  >
                    {day.reviewedCount}個
                  </span>
                )}

                {/* 今日・未来の復習予定単語数 */}
                {(isFuture || day.isToday) && day.dueCount > 0 && (
                  <span
                    className={`text-[10px] sm:text-[11px] font-mono font-extrabold px-1.5 py-0.5 rounded-md whitespace-nowrap leading-none ${
                      day.isCurrentMonth
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-blue-200/70 text-blue-700'
                    }`}
                  >
                    {day.dueCount}個
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

