import React, {
  useState,
  useMemo,
  useRef,
  useEffect,
  startTransition,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { State } from 'ts-fsrs';
import {
  Layers,
  Plus,
  Search,
  X,
  Settings,
  Check,
  Loader2,
} from 'lucide-react';
import type {
  TabType,
  Flashcard,
  Deck,
  StoryCefrLevelType,
} from '../types';
import { normalizeDictionaryWord } from '../services/dictionaryService';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  currentTab: TabType;
  onTabChange: (tab: TabType) => void;
  dueCount: number;
  totalDecks: number;
  cards: Flashcard[];
  decks: Deck[];
  cefrMap?: Record<string, StoryCefrLevelType>;
  onSelectHistoryCard?: (card: Flashcard) => void;
  user?: User | null;
}

interface PreparedCard {
  card: Flashcard;
  cefr?: StoryCefrLevelType;
  cefrLower: string;
  termLower: string;
  definitionLower: string;
  relativeDate: string;
  fsrsState: State;
}

const PAGE_SIZE = 40;
const LOAD_MORE_DELAY_MS = 120;

const STATE_FILTER_OPTIONS: { value: State; label: string }[] = [
  { value: State.New, label: '新規' },
  { value: State.Learning, label: '学習中' },
  { value: State.Review, label: '復習' },
  { value: State.Relearning, label: '再学習' },
];

const CEFR_FILTER_OPTIONS: StoryCefrLevelType[] = [
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
];

/** フラッシュカード用アイコン */
const NotebookFlashcardIcon: React.FC<{ className?: string }> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg
    viewBox="2 2.5 20 19"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <rect
      x="4.5"
      y="5.5"
      width="9"
      height="13.5"
      rx="1.8"
      stroke="currentColor"
      strokeWidth="2.2"
      transform="rotate(-20 9 12.25)"
    />
    <path
      d="M12.9 4.8C14.1 4.8 15.1 5.6 15.3 6.8L16.3 12.4L12.9 4.8Z"
      fill="currentColor"
    />
    <path
      d="M16.9 6.6C18.1 7.1 18.7 8.4 18.3 9.6L16.8 14.2L16.9 6.6Z"
      fill="currentColor"
    />
  </svg>
);

/** ストーリー用アイコン（ページめくれ見開き本） */
const ComicStoryIcon: React.FC<{ className?: string }> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M12 7.2C10.2 5.7 8 5.2 5.2 5.2C3.9 5.2 3 6.2 3 7.6V16.4C3 17.8 3.9 18.6 5.2 18.6C7.8 18.6 10.2 19 12 20.4V7.2Z" />
    <path d="M12 7.2C13.3 5.7 14.9 4.4 16.3 3.7C17.1 3.3 17.8 3.9 17.8 4.8V13.2C17.8 14.7 17.1 15.7 15.9 16.6C14.4 17.7 13.1 18.9 12 20.4" />
    <path d="M17.8 5.2H18.8C20.1 5.2 21 6.2 21 7.6V16.4C21 17.8 20.1 18.6 18.8 18.6C16.3 18.6 14 19.1 12 20.4" />
  </svg>
);

/** ライブラリ用アイコン（4図形） */
const CustomLibraryIcon: React.FC<{ className?: string }> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* 左上：ひし形 */}
    <rect
      x="4"
      y="4"
      width="5.2"
      height="5.2"
      rx="0.8"
      transform="rotate(45 6.6 6.6)"
    />
    {/* 右上：三角形 */}
    <path d="M17.5 3.6 L20.7 9.4 H14.3 Z" />
    {/* 左下：円 */}
    <circle cx="6.6" cy="17.4" r="3.1" />
    {/* 右下：四角形 */}
    <rect x="14.4" y="14.3" width="6.2" height="6.2" rx="1" />
  </svg>
);

/** フィルター用アイコン */
const GeminiFilterIcon: React.FC<{ className?: string }> = ({
  className = 'w-[22px] h-[22px]',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M5.5 4.5H18.5C19.4 4.5 19.9 5.5 19.3 6.2L14 12.5V18.5C14 19.6 13.1 20.5 12 20.5C10.9 20.5 10 19.6 10 18.5V12.5L4.7 6.2C4.1 5.5 4.6 4.5 5.5 4.5Z"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

function formatRelativeDate(isoString: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  ).getTime();
  const startOfTarget = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diffDays = Math.floor(
    (startOfToday - startOfTarget) / (1000 * 60 * 60 * 24)
  );

  if (diffDays <= 0) return '今日';
  if (diffDays === 1) return '昨日';
  if (diffDays < 7) return `${diffDays}日前`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  currentTab,
  onTabChange,
  dueCount,
  cards,
  cefrMap = {},
  onSelectHistoryCard,
}) => {
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterState, setFilterState] = useState<State | null>(null);
  const [filterCefr, setFilterCefr] = useState<StoryCefrLevelType | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [viewportStyle, setViewportStyle] = useState<{
    height: number;
    offsetTop: number;
  } | null>(null);

  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px)').matches
      : true
  );
  const [shouldKeepMobileMounted, setShouldKeepMobileMounted] =
    useState<boolean>(isOpen);

  const [historyVisibleCount, setHistoryVisibleCount] =
    useState<number>(PAGE_SIZE);
  const [searchVisibleCount, setSearchVisibleCount] =
    useState<number>(PAGE_SIZE);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const historyScrollRef = useRef<HTMLDivElement>(null);
  const historyLoadMoreRef = useRef<HTMLDivElement>(null);
  const searchScrollRef = useRef<HTMLDivElement>(null);
  const searchLoadMoreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const handleChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    if (isSearching) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isSearching]);

  useEffect(() => {
    if (!isOpen || !isSearching || isDesktop) {
      setViewportStyle(null);
      return;
    }

    const updateViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setViewportStyle((prev) =>
          prev && prev.height === vv.height && prev.offsetTop === vv.offsetTop
            ? prev
            : { height: vv.height, offsetTop: vv.offsetTop }
        );
      }
      if (window.scrollY !== 0) {
        window.scrollTo(0, 0);
      }
    };

    updateViewport();
    window.visualViewport?.addEventListener('resize', updateViewport);
    window.visualViewport?.addEventListener('scroll', updateViewport);
    return () => {
      window.visualViewport?.removeEventListener('resize', updateViewport);
      window.visualViewport?.removeEventListener('scroll', updateViewport);
    };
  }, [isOpen, isSearching, isDesktop]);

  useEffect(() => {
    if (isOpen) {
      setShouldKeepMobileMounted(true);
      return;
    }
    const timer = setTimeout(() => {
      setShouldKeepMobileMounted(false);
      setIsFilterOpen(false);
      setIsSearching(false);
      setSearchQuery('');
      setHistoryVisibleCount(PAGE_SIZE);
      setSearchVisibleCount(PAGE_SIZE);
    }, 300);
    return () => clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    setHistoryVisibleCount(PAGE_SIZE);
    historyScrollRef.current?.scrollTo({ top: 0 });
  }, [filterState, filterCefr]);

  useEffect(() => {
    setSearchVisibleCount(PAGE_SIZE);
    searchScrollRef.current?.scrollTo({ top: 0 });
  }, [searchQuery, isSearching]);

  const handleSelectTab = (tab: TabType) => {
    onTabChange(tab);
    onClose();
  };

  const handleCloseSearch = () => {
    setIsSearching(false);
    setSearchQuery('');
  };

  const preparedCards = useMemo<PreparedCard[]>(() => {
    return [...cards]
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .map((card) => {
        const cefr = cefrMap[normalizeDictionaryWord(card.term)];
        return {
          card,
          cefr,
          cefrLower: cefr ? cefr.toLowerCase() : '',
          termLower: card.term.toLowerCase(),
          definitionLower: card.definition.toLowerCase(),
          relativeDate: formatRelativeDate(card.createdAt),
          fsrsState: card.fsrs?.state ?? State.New,
        };
      });
  }, [cards, cefrMap]);

  const historyCards = useMemo(() => {
    if (filterState === null && filterCefr === null) {
      return preparedCards;
    }
    return preparedCards.filter((item) => {
      if (filterState !== null && item.fsrsState !== filterState) return false;
      if (filterCefr !== null && item.cefr !== filterCefr) return false;
      return true;
    });
  }, [preparedCards, filterState, filterCefr]);

  const searchResultCards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return preparedCards;
    return preparedCards.filter(
      (item) =>
        item.termLower.includes(query) ||
        item.definitionLower.includes(query) ||
        item.cefrLower === query
    );
  }, [preparedCards, searchQuery]);

  const visibleHistoryCards = useMemo(
    () => historyCards.slice(0, historyVisibleCount),
    [historyCards, historyVisibleCount]
  );
  const hasMoreHistory = historyVisibleCount < historyCards.length;

  const visibleSearchCards = useMemo(
    () => searchResultCards.slice(0, searchVisibleCount),
    [searchResultCards, searchVisibleCount]
  );
  const hasMoreSearch = searchVisibleCount < searchResultCards.length;

  const showMobileContent = !isDesktop && (isOpen || shouldKeepMobileMounted);
  const isContentMounted = isDesktop || showMobileContent;

  useEffect(() => {
    if (!isContentMounted || isSearching || !hasMoreHistory) return;
    const target = historyLoadMoreRef.current;
    const root = historyScrollRef.current;
    if (!target || !root) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let triggered = false;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !triggered) {
          triggered = true;
          timer = setTimeout(() => {
            startTransition(() => {
              setHistoryVisibleCount((prev) =>
                Math.min(prev + PAGE_SIZE, historyCards.length)
              );
            });
          }, LOAD_MORE_DELAY_MS);
        }
      },
      { root, rootMargin: '80px' }
    );

    observer.observe(target);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [
    isContentMounted,
    isSearching,
    hasMoreHistory,
    historyCards.length,
    historyVisibleCount,
  ]);

  useEffect(() => {
    if (!isContentMounted || !isSearching || !hasMoreSearch) return;
    const target = searchLoadMoreRef.current;
    const root = searchScrollRef.current;
    if (!target || !root) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let triggered = false;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !triggered) {
          triggered = true;
          timer = setTimeout(() => {
            startTransition(() => {
              setSearchVisibleCount((prev) =>
                Math.min(prev + PAGE_SIZE, searchResultCards.length)
              );
            });
          }, LOAD_MORE_DELAY_MS);
        }
      },
      { root, rootMargin: '80px' }
    );

    observer.observe(target);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [
    isContentMounted,
    isSearching,
    hasMoreSearch,
    searchResultCards.length,
    searchVisibleCount,
  ]);

  const selectedFilterLabel = useMemo(() => {
    const stateLabel =
      filterState === null
        ? 'すべて'
        : STATE_FILTER_OPTIONS.find((opt) => opt.value === filterState)
            ?.label ?? 'すべて';
    if (!filterCefr) return stateLabel;
    return filterState === null
      ? `CEFR ${filterCefr}`
      : `${stateLabel} · ${filterCefr}`;
  }, [filterState, filterCefr]);

  const hasActiveFilter = filterState !== null || filterCefr !== null;

  const navItems: {
    id: TabType;
    label: string;
    icon: React.ReactNode;
    badge?: string | number;
    badgeHighlight?: boolean;
  }[] = [
    {
      id: 'study',
      label: 'フラッシュカード',
      icon: <NotebookFlashcardIcon className="w-[22px] h-[22px]" />,
      badge: dueCount > 0 ? (dueCount > 99 ? '99+' : dueCount) : undefined,
      badgeHighlight: true,
    },
    {
      id: 'story',
      label: 'ストーリー',
      icon: <ComicStoryIcon className="w-[22px] h-[22px]" />,
    },
    {
      id: 'library',
      label: 'ライブラリ',
      icon: <CustomLibraryIcon className="w-[22px] h-[22px]" />,
    },
  ];

  const renderActiveContent = () => {
    if (isSearching) {
      return (
        <div className="relative flex flex-col h-full bg-slate-50 border-r border-slate-200/80 w-screen md:w-80 select-none overflow-hidden">
          <div className="px-5 pt-4 pb-2 bg-slate-50 flex-shrink-0 z-10">
            <span className="text-xs font-bold text-slate-500">
              {searchQuery.trim() ? '検索結果' : '最近'}
            </span>
          </div>

          <div
            ref={searchScrollRef}
            className="flex-1 overflow-y-auto overscroll-contain px-2.5 pb-24 space-y-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          >
            {visibleSearchCards.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-slate-400">
                一致する単語が見つかりません
              </div>
            ) : (
              <>
                {visibleSearchCards.map(({ card, cefr, relativeDate }) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      onSelectHistoryCard?.(card);
                      handleCloseSearch();
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-3 py-3.5 rounded-2xl text-left hover:bg-slate-200/60 active:bg-slate-200/80 transition"
                  >
                    <div className="flex items-center space-x-3 min-w-0 pr-3">
                      <Layers className="w-5 h-5 text-slate-400 flex-shrink-0" />
                      <div className="min-w-0 flex items-center space-x-1.5">
                        <span className="text-[14px] text-slate-800 font-normal truncate">
                          {card.term}
                        </span>
                        {cefr && (
                          <span className="text-[10px] font-mono font-bold text-blue-600 bg-blue-50 px-1.5 py-0.2 rounded flex-shrink-0">
                            {cefr}
                          </span>
                        )}
                        <span className="text-xs text-slate-400 truncate">
                          {card.definition}
                        </span>
                      </div>
                    </div>

                    <span className="text-xs text-slate-400 flex-shrink-0">
                      {relativeDate}
                    </span>
                  </button>
                ))}

                {hasMoreSearch && (
                  <div
                    ref={searchLoadMoreRef}
                    className="flex items-center justify-center py-4 text-slate-400"
                    aria-label="読み込み中"
                  >
                    <Loader2 className="w-5 h-5 animate-spin" />
                  </div>
                )}
              </>
            )}
          </div>

          <div className="absolute bottom-0 left-0 right-0 z-20 px-3 pt-6 pb-3 bg-gradient-to-t from-slate-50 via-slate-50/95 to-transparent pointer-events-none flex items-center space-x-2.5">
            <div className="pointer-events-auto flex-1 flex items-center bg-white border border-slate-200/90 shadow-lg shadow-slate-900/5 rounded-full px-4 py-2.5">
              <Search className="w-6 h-6 text-slate-500 mr-3 flex-shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-transparent text-[16px] md:text-sm text-slate-900 placeholder-slate-400 outline-none select-text"
              />
            </div>

            <button
              type="button"
              onClick={handleCloseSearch}
              className="pointer-events-auto w-11 h-11 rounded-full bg-white border border-slate-200/90 shadow-lg shadow-slate-900/5 hover:bg-slate-100 active:scale-95 flex items-center justify-center text-slate-700 transition flex-shrink-0"
              aria-label="検索を閉じる"
            >
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="relative flex flex-col h-full bg-slate-50 border-r border-slate-200/80 w-80 select-none overflow-hidden rounded-br-[28px] md:rounded-none shadow-2xl md:shadow-none">
        <div className="flex items-center justify-between px-4 pt-4 pb-3 min-h-[56px]">
          <button
            type="button"
            onClick={() => handleSelectTab('study')}
            className="text-left group px-1"
          >
            <span className="text-lg font-extrabold tracking-tight text-slate-900">
              Tangoist
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsSearching(true)}
            className="p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition active:scale-95"
            aria-label="単語を検索"
            title="単語を検索"
          >
            <Search className="w-6 h-6" />
          </button>
        </div>

        {/* 縦幅を広げたナビゲーションタブ */}
        <div className="px-3 py-1 space-y-1 flex-shrink-0">
          {navItems.map((item) => {
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`w-full flex items-center justify-between px-3.5 py-3.5 rounded-2xl text-[14.5px] transition-all ${
                  isActive
                    ? 'bg-slate-200/80 text-slate-900 font-bold'
                    : 'text-slate-700 hover:bg-slate-200/50 hover:text-slate-900 font-medium'
                }`}
              >
                <div className="flex items-center space-x-3.5">
                  <span
                    className={isActive ? 'text-slate-900' : 'text-slate-500'}
                  >
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </div>

                {item.badge !== undefined && (
                  <span
                    className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded-full ${
                      item.badgeHighlight
                        ? 'bg-blue-600 text-white shadow-2xs'
                        : 'bg-slate-200/80 text-slate-600'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 境界線なしの単語リストセクション（フィルターヘッダー） */}
        <div className="flex-1 flex flex-col min-h-0 mt-5 relative">
          <div className="flex items-center justify-between pl-5 pr-3.5 pb-2 flex-shrink-0 relative">
            <span className="text-[13px] font-medium text-slate-500 truncate pr-2">
              {selectedFilterLabel}
            </span>

            <div className="relative">
              <button
                type="button"
                onClick={() => setIsFilterOpen((prev) => !prev)}
                className={`relative p-2 rounded-full transition ${
                  hasActiveFilter
                    ? 'text-slate-900 bg-slate-200/80'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/60'
                }`}
                title="ステータス・CEFRで絞り込み"
                aria-label="ステータス・CEFRで絞り込み"
              >
                <GeminiFilterIcon className="w-[22px] h-[22px]" />
                {hasActiveFilter && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-slate-900" />
                )}
              </button>

              {isFilterOpen && (
                <div className="absolute right-0 top-full mt-1 w-52 bg-white border border-slate-200 rounded-2xl shadow-lg p-1.5 z-30 space-y-1.5">
                  <div className="px-2 pt-1 text-[10px] font-bold text-slate-400">
                    学習ステータス
                  </div>
                  <div className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => setFilterState(null)}
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs transition ${
                        filterState === null
                          ? 'bg-slate-200/80 text-slate-900 font-bold'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>すべて</span>
                      {filterState === null && <Check className="w-4 h-4" />}
                    </button>
                    {STATE_FILTER_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setFilterState(opt.value)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs transition ${
                          filterState === opt.value
                            ? 'bg-slate-200/80 text-slate-900 font-bold'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{opt.label}</span>
                        {filterState === opt.value && (
                          <Check className="w-4 h-4 flex-shrink-0" />
                        )}
                      </button>
                    ))}
                  </div>

                  <div className="border-t border-slate-100 pt-1.5">
                    <div className="px-2 pb-1 text-[10px] font-bold text-slate-400">
                      CEFR レベル
                    </div>
                    <div className="grid grid-cols-4 gap-1 px-1 pb-1">
                      <button
                        type="button"
                        onClick={() => {
                          setFilterCefr(null);
                          setIsFilterOpen(false);
                        }}
                        className={`col-span-2 py-1 rounded-lg text-[11px] font-bold transition ${
                          filterCefr === null
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        すべて
                      </button>
                      {CEFR_FILTER_OPTIONS.map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          onClick={() => {
                            setFilterCefr(lv);
                            setIsFilterOpen(false);
                          }}
                          className={`py-1 rounded-lg text-[11px] font-mono font-bold transition ${
                            filterCefr === lv
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {lv}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div
            ref={historyScrollRef}
            className="flex-1 overflow-y-auto overscroll-contain px-3 pb-24 space-y-0.5 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          >
            {visibleHistoryCards.length === 0 ? (
              <div className="px-3 py-6 text-center text-xs text-slate-400">
                {!hasActiveFilter
                  ? '追加した単語がここに表示されます'
                  : '該当する単語がありません'}
              </div>
            ) : (
              <>
                {visibleHistoryCards.map(({ card, cefr }) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      onSelectHistoryCard?.(card);
                      onClose();
                    }}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-full text-left text-slate-700 hover:bg-slate-200/70 active:bg-slate-200 transition group"
                  >
                    <div className="flex items-center space-x-1.5 min-w-0 pr-2">
                      <span className="text-[13px] font-medium text-slate-800 truncate">
                        {card.term}
                      </span>
                      {cefr && (
                        <span className="text-[9px] font-mono font-bold text-slate-500 bg-slate-200/70 px-1.5 py-0.2 rounded flex-shrink-0">
                          {cefr}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-slate-400 truncate max-w-[42%] flex-shrink-0 group-hover:text-slate-600">
                      {card.definition}
                    </span>
                  </button>
                ))}

                {hasMoreHistory && (
                  <div
                    ref={historyLoadMoreRef}
                    className="flex items-center justify-center py-4 text-slate-400"
                    aria-label="読み込み中"
                  >
                    <Loader2 className="w-5 h-5 animate-spin" />
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* 最下部オーバーレイフッター */}
        <div className="absolute bottom-0 left-0 right-0 z-20 px-4 pt-10 pb-4 bg-gradient-to-t from-slate-50 via-slate-50/95 to-transparent pointer-events-none flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleSelectTab('settings')}
            title="設定"
            aria-label="設定"
            className={`pointer-events-auto w-11 h-11 rounded-full border shadow-sm flex items-center justify-center transition active:scale-95 flex-shrink-0 ${
              currentTab === 'settings'
                ? 'bg-slate-200 text-slate-900 border-slate-300/80'
                : 'bg-white text-slate-700 border-slate-200/80 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => handleSelectTab('add')}
            className={`pointer-events-auto h-11 flex items-center justify-center space-x-1.5 px-5 rounded-full border border-transparent shadow-md shadow-blue-600/20 text-sm font-extrabold text-white transition-all active:scale-95 ${
              currentTab === 'add'
                ? 'bg-blue-700 ring-2 ring-blue-600/25'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
            <span>新規作成</span>
          </button>
        </div>
      </div>
    );
  };

  if (isDesktop) {
    return (
      <aside className="h-screen sticky top-0 flex-shrink-0 z-30">
        {renderActiveContent()}
      </aside>
    );
  }

  return (
    <div
      className={`fixed left-0 right-0 z-50 flex overflow-hidden transition-[visibility] duration-300 ${
        isOpen
          ? 'pointer-events-auto visible'
          : 'pointer-events-none invisible'
      }`}
      style={{
        top: viewportStyle ? `${viewportStyle.offsetTop}px` : '0px',
        height: viewportStyle ? `${viewportStyle.height}px` : '100dvh',
      }}
      aria-hidden={!isOpen}
    >
      <div
        className={`fixed inset-0 bg-slate-900/30 transition-opacity duration-300 ease-out ${
          isOpen ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
      />

      <div
        className={`relative z-10 h-full transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {showMobileContent ? renderActiveContent() : null}
      </div>
    </div>
  );
};
