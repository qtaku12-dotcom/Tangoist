import React, { useState, useMemo, useRef } from 'react';
import { State } from 'ts-fsrs';
import {
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Menu,
} from 'lucide-react';
import type { Flashcard, ReviewHistory } from '../types';
import { getReviewLogs } from '../services/storageService';

interface CalendarTabProps {
  cards: Flashcard[];
  reviewLogs?: ReviewHistory[];
  onOpenSidebar: () => void;
}

function formatDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate()
  ).padStart(2, '0')}`;
}

export const CalendarTab: React.FC<CalendarTabProps> = ({
  cards,
  reviewLogs,
  onOpenSidebar,
}) => {
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => formatDateKey(today), [today]);

  const [viewDate, setViewDate] = useState<Date>(
    new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false);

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
    if (isMonthPickerOpen) return;
    if ((e.target as HTMLElement).closest('button')) return;
    pointerStartRef.current = { x: e.clientX, y: e.clientY };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !pointerStartRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;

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
      className="flex-1 flex flex-col w-full h-full bg-white select-none overflow-hidden touch-pan-y relative"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* ドロップダウン展開時の背景オーバーレイ */}
      {isMonthPickerOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/5"
          onClick={() => setIsMonthPickerOpen(false)}
        />
      )}

      {/* トップヘッダーバー（メニューボタン + 年月ドロップダウン + 今月/前後ボタン） */}
      <header className="relative z-40 flex items-center justify-between px-4 sm:px-6 py-2.5 bg-white flex-shrink-0">
        <div className="flex items-center space-x-1 min-w-0">
          <button
            type="button"
            onClick={() => {
              setIsMonthPickerOpen(false);
              onOpenSidebar();
            }}
            className="md:hidden p-2 -ml-2 rounded-xl text-slate-700 hover:text-slate-900 hover:bg-slate-100 transition active:scale-95 flex-shrink-0"
            aria-label="サイドバーを開く"
          >
            <Menu className="w-5 h-5" />
          </button>

          {/* Googleカレンダー風の年月ドロップダウンボタン */}
          <button
            type="button"
            onClick={() => setIsMonthPickerOpen((prev) => !prev)}
            className={`flex items-center space-x-1.5 px-2.5 py-1.5 rounded-xl text-lg sm:text-xl font-extrabold tracking-tight transition active:scale-[0.98] ${
              isMonthPickerOpen
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-900 hover:bg-slate-100/80'
            }`}
          >
            <span className="font-mono">
              {viewDate.getFullYear()}年{viewDate.getMonth() + 1}月
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${
                isMonthPickerOpen ? 'rotate-180 text-slate-900' : ''
              }`}
            />
          </button>
        </div>

        {/* 右側の「今月」＆前月・次月ボタン（PCや微調整用） */}
        <div className="flex items-center space-x-1">
          <button
            type="button"
            onClick={() => {
              setViewDate(new Date(today.getFullYear(), today.getMonth(), 1));
              setIsMonthPickerOpen(false);
            }}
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

        {/* 年月クイック選択ドロップダウン */}
        {isMonthPickerOpen && (
          <div className="absolute left-4 sm:left-6 top-full mt-1 w-72 bg-white border border-slate-200/90 rounded-3xl shadow-2xl shadow-slate-900/12 p-4 z-50 animate-fade-in">
            {/* 年の切り替え */}
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100">
              <button
                type="button"
                onClick={() =>
                  setViewDate(
                    new Date(viewDate.getFullYear() - 1, viewDate.getMonth(), 1)
                  )
                }
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
                aria-label="前年"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-sm font-extrabold font-mono text-slate-900">
                {viewDate.getFullYear()}年
              </span>
              <button
                type="button"
                onClick={() =>
                  setViewDate(
                    new Date(viewDate.getFullYear() + 1, viewDate.getMonth(), 1)
                  )
                }
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
                aria-label="翌年"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* 1月〜12月グリッド */}
            <div className="grid grid-cols-4 gap-1.5">
              {Array.from({ length: 12 }, (_, m) => {
                const isSelected = viewDate.getMonth() === m;
                const isCurrentRealMonth =
                  today.getFullYear() === viewDate.getFullYear() &&
                  today.getMonth() === m;

                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setViewDate(new Date(viewDate.getFullYear(), m, 1));
                      setIsMonthPickerOpen(false);
                    }}
                    className={`py-2 rounded-xl text-xs font-mono font-bold transition ${
                      isSelected
                        ? 'bg-blue-600 text-white shadow-xs'
                        : isCurrentRealMonth
                        ? 'bg-blue-50 text-blue-700 hover:bg-blue-100'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {m + 1}月
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* 曜日ヘッダー */}
      <div className="grid grid-cols-7 border-b border-slate-200 bg-white text-center text-[11px] font-bold text-slate-400 py-1.5 flex-shrink-0">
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

          const badgeClass = `text-[10px] sm:text-[11px] font-mono font-extrabold px-1.5 py-0.5 rounded-md whitespace-nowrap leading-none ${
            day.isCurrentMonth
              ? 'bg-blue-600 text-white shadow-2xs'
              : 'bg-blue-200/70 text-blue-700'
          }`;

          return (
            <div
              key={day.key}
              className={`flex flex-col items-center justify-start pt-1.5 px-1 sm:pt-2 sm:px-2 ${
                !isLastCol ? 'border-r border-slate-100' : ''
              } ${!isLastRow ? 'border-b border-slate-100' : ''} ${
                day.isToday
                  ? 'bg-blue-50/70 ring-2 ring-inset ring-blue-600'
                  : day.isCurrentMonth
                  ? 'bg-white'
                  : 'bg-slate-50/60'
              }`}
            >
              {/* 日付数字 */}
              <span
                className={`h-6 flex items-center justify-center text-xs font-mono font-bold ${
                  day.isToday
                    ? 'text-blue-700 font-extrabold'
                    : day.isCurrentMonth
                    ? 'text-slate-800'
                    : 'text-slate-300'
                }`}
              >
                {day.dayNumber}
              </span>

              {/* 日付数字のすぐ下に単語数表示 */}
              <div className="w-full flex flex-col items-center gap-1 mt-1">
                {/* 過去日、または今日すでに学習した単語数 */}
                {(isPast || day.isToday) && day.reviewedCount > 0 && (
                  <span className={badgeClass}>{day.reviewedCount}個</span>
                )}

                {/* 今日・未来の復習予定単語数 */}
                {(isFuture || day.isToday) && day.dueCount > 0 && (
                  <span className={badgeClass}>{day.dueCount}個</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};


