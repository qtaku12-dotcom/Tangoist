import React, { useState, useMemo } from 'react';
import { State } from 'ts-fsrs';
import { ChevronRight, ChevronLeft, Check } from 'lucide-react';
import type { Flashcard, ReviewHistory } from '../types';
import { getReviewLogs } from '../services/storageService';

interface CalendarTabProps {
  cards: Flashcard[];
  reviewLogs?: ReviewHistory[];
}

export const CalendarTab: React.FC<CalendarTabProps> = ({ cards, reviewLogs }) => {
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => {
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  }, [today]);
  const [viewDate, setViewDate] = useState<Date>(
    new Date(today.getFullYear(), today.getMonth(), 1)
  );

  const activeDays = useMemo(() => {
    const days = new Set<string>();
    try {
      const logs = reviewLogs ?? getReviewLogs();
      logs.forEach((log) => {
        const d = new Date(log.reviewedAt);
        days.add(
          `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        );
      });
    } catch (e) {
      console.error(e);
    }
    return days;
  }, [reviewLogs]);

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
      const key = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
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
      count: number;
    }[] = [];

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

  return (
    <div className="space-y-5 pb-16 pt-1">
      <div className="px-1">
        <h2 className="hidden md:block text-2xl font-black text-slate-900 tracking-tight">
          スケジュール
        </h2>
        <p className="text-xs text-slate-500 md:mt-1">
          連続達成記録と今後の復習予定を確認できます
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between pb-1">
          <span className="text-base font-bold text-slate-800 font-mono px-1">
            {viewDate.getFullYear()}年 {viewDate.getMonth() + 1}月
          </span>
          <div className="flex items-center space-x-1">
            <button
              type="button"
              onClick={() =>
                setViewDate(new Date(today.getFullYear(), today.getMonth(), 1))
              }
              className="px-2 py-1 text-xs font-bold text-blue-600 hover:bg-blue-50 rounded-lg transition"
            >
              今月
            </button>
            <button
              type="button"
              onClick={() =>
                setViewDate(
                  new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1)
                )
              }
              className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
              aria-label="前月"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() =>
                setViewDate(
                  new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1)
                )
              }
              className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
              aria-label="次月"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
          <span className="text-rose-400">日</span>
          <span>月</span>
          <span>火</span>
          <span>水</span>
          <span>木</span>
          <span>金</span>
          <span className="text-blue-500">土</span>
        </div>

        <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
          {calendarDays.map((day, index) => {
            const isCompleted =
              day.count === 0 &&
              (day.isToday || (day.key < todayKey && activeDays.has(day.key)));

            const prevDay = index > 0 ? calendarDays[index - 1] : null;
            const nextDay =
              index < calendarDays.length - 1 ? calendarDays[index + 1] : null;

            const isPrevCompleted = prevDay
              ? prevDay.count === 0 &&
                (prevDay.isToday ||
                  (prevDay.key < todayKey && activeDays.has(prevDay.key)))
              : false;
            const isNextCompleted = nextDay
              ? nextDay.count === 0 &&
                (nextDay.isToday ||
                  (nextDay.key < todayKey && activeDays.has(nextDay.key)))
              : false;

            const connectsPrev =
              isCompleted && isPrevCompleted && index % 7 !== 0;
            const connectsNext =
              isCompleted && isNextCompleted && index % 7 !== 6;

            const roundedClass = isCompleted
              ? connectsPrev && connectsNext
                ? 'rounded-none'
                : connectsPrev
                ? 'rounded-r-xl rounded-l-none'
                : connectsNext
                ? 'rounded-l-xl rounded-r-none'
                : 'rounded-xl'
              : 'rounded-xl';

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
                {connectsNext && (
                  <div className="absolute -right-1 sm:-right-1.5 top-[-1px] bottom-[-1px] w-1 sm:w-1.5 bg-emerald-50 border-t border-b border-emerald-300 z-10 pointer-events-none" />
                )}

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
  );
};
