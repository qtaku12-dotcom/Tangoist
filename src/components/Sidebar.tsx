import React, { useState, useMemo, useRef, useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import { State } from 'ts-fsrs';
import {
  Layers,
  BookOpen,
  Library,
  Plus,
  Search,
  X,
  Settings,
  ListFilter,
  Check,
} from 'lucide-react';
import type {
  TabType,
  Flashcard,
  Deck,
  StoryCefrLevelType,
} from '../types';
import { normalizeDictionaryWord } from '../services/dictionaryService';
import { FlashcardIcon } from './icons/FlashcardIcon';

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
  user,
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

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isSearching) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isSearching]);

  useEffect(() => {
    if (!isOpen || !isSearching) {
      setViewportStyle(null);
      return;
    }

    const updateViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setViewportStyle({
          height: vv.height,
          offsetTop: vv.offsetTop,
        });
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
  }, [isOpen, isSearching]);

  useEffect(() => {
    if (!isOpen) {
      const timer = setTimeout(() => {
        setIsFilterOpen(false);
        setIsSearching(false);
        setSearchQuery('');
      }, 300);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  const handleSelectTab = (tab: TabType) => {
    onTabChange(tab);
    onClose();
  };

  const handleCloseSearch = () => {
    setIsSearching(false);
    setSearchQuery('');
  };

  const historyCards = useMemo(() => {
    return [...cards]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .filter((card) => {
        if (filterState !== null) {
          const currentState = card.fsrs?.state ?? State.New;
          if (currentState !== filterState) return false;
        }
        if (filterCefr !== null) {
          const cardCefr = cefrMap[normalizeDictionaryWord(card.term)];
          if (cardCefr !== filterCefr) return false;
        }
        return true;
      });
  }, [cards, filterState, filterCefr, cefrMap]);

  const searchResultCards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return [...cards]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .filter((card) => {
        if (!query) return true;
        const cardCefr = cefrMap[normalizeDictionaryWord(card.term)] || '';
        return (
          card.term.toLowerCase().includes(query) ||
          card.definition.toLowerCase().includes(query) ||
          cardCefr.toLowerCase() === query
        );
      });
  }, [cards, searchQuery, cefrMap]);

  const selectedFilterLabel = useMemo(() => {
    const stateLabel =
      filterState === null
        ? 'すべて'
        : STATE_FILTER_OPTIONS.find((opt) => opt.value === filterState)
            ?.label ?? 'すべて';
    if (!filterCefr) return stateLabel;
    return filterState === null ? `CEFR ${filterCefr}` : `${stateLabel} · ${filterCefr}`;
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
      icon: <FlashcardIcon size={18} />,
      badge: dueCount > 0 ? (dueCount > 99 ? '99+' : dueCount) : undefined,
      badgeHighlight: true,
    },
    {
      id: 'story',
      label: 'ストーリー',
      icon: <BookOpen className="w-4 h-4" />,
    },
    {
      id: 'library',
      label: 'ライブラリ',
      icon: <Library className="w-4 h-4" />,
    },
  ];

  const searchViewContent = (
    <div className="relative flex flex-col h-full bg-slate-50 border-r border-slate-200/80 w-screen md:w-80 select-none overflow-hidden">
      <div className="px-5 pt-4 pb-2 bg-slate-50/90 backdrop-blur-xs flex-shrink-0 z-10">
        <span className="text-xs font-bold text-slate-500">
          {searchQuery.trim() ? '検索結果' : '最近'}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain px-2.5 pb-24 space-y-0.5">
        {searchResultCards.length === 0 ? (
          <div className="px-4 py-12 text-center text-xs text-slate-400">
            一致する単語が見つかりません
          </div>
        ) : (
          searchResultCards.map((card) => {
            const cardCefr = cefrMap[normalizeDictionaryWord(card.term)];
            return (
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
                  <Layers className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  <div className="min-w-0 flex items-center space-x-1.5">
                    <span className="text-[14px] text-slate-800 font-normal truncate">
                      {card.term}
                    </span>
                    {cardCefr && (
                      <span className="text-[10px] font-mono font-bold text-blue-600 bg-blue-50 px-1.5 py-0.2 rounded flex-shrink-0">
                        {cardCefr}
                      </span>
                    )}
                    <span className="text-xs text-slate-400 truncate">
                      {card.definition}
                    </span>
                  </div>
                </div>

                <span className="text-xs text-slate-400 flex-shrink-0">
                  {formatRelativeDate(card.createdAt)}
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="absolute bottom-0 left-0 right-0 z-20 px-3 pt-6 pb-3 bg-gradient-to-t from-slate-50 via-slate-50/85 to-transparent pointer-events-none flex items-center space-x-2.5">
        <div className="pointer-events-auto flex-1 flex items-center bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-lg shadow-slate-900/5 rounded-full px-4 py-2.5">
          <Search className="w-5 h-5 text-slate-500 mr-3 flex-shrink-0" />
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
          className="pointer-events-auto w-11 h-11 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-lg shadow-slate-900/5 hover:bg-slate-100 active:scale-95 flex items-center justify-center text-slate-700 transition flex-shrink-0"
          aria-label="検索を閉じる"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </div>
  );

  const defaultSidebarContent = (
    <div className="relative flex flex-col h-full bg-slate-50 md:bg-slate-50/95 md:backdrop-blur-md md:border-r border-slate-200/80 w-80 select-none overflow-hidden">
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
          <Search className="w-5 h-5" />
        </button>
      </div>

      <div className="px-3 py-1 space-y-0.5 flex-shrink-0">
        {navItems.map((item) => {
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm transition-all ${
                isActive
                  ? 'bg-slate-200/80 text-slate-900 font-bold'
                  : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900 font-medium'
              }`}
            >
              <div className="flex items-center space-x-3">
                <span className={isActive ? 'text-slate-900' : 'text-slate-400'}>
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

      <div className="flex-1 flex flex-col min-h-0 mt-3 pt-3 border-t border-slate-200/70 relative">
        <div className="flex items-center justify-between px-5 pb-1.5 flex-shrink-0 relative">
          <span className="text-xs font-bold text-slate-500 truncate pr-2">
            {selectedFilterLabel}
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsFilterOpen((prev) => !prev)}
              className={`p-1.5 rounded-lg transition ${
                hasActiveFilter
                  ? 'text-slate-900 bg-slate-200/80'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
              }`}
              title="ステータス・CEFRで絞り込み"
              aria-label="ステータス・CEFRで絞り込み"
            >
              <ListFilter className="w-4 h-4" />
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
                    {filterState === null && <Check className="w-3.5 h-3.5" />}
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
                        <Check className="w-3.5 h-3.5 flex-shrink-0" />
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
                            ? 'bg-blue-600 text-white'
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

        <div className="flex-1 overflow-y-auto px-3 pb-24 space-y-0.5">
          {historyCards.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-slate-400">
              {!hasActiveFilter
                ? '追加した単語がここに表示されます'
                : '該当する単語がありません'}
            </div>
          ) : (
            historyCards.map((card) => {
              const cardCefr = cefrMap[normalizeDictionaryWord(card.term)];
              return (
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
                    {cardCefr && (
                      <span className="text-[9px] font-mono font-bold text-slate-500 bg-slate-200/70 px-1.5 py-0.2 rounded flex-shrink-0">
                        {cardCefr}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400 truncate max-w-[42%] flex-shrink-0 group-hover:text-slate-600">
                    {card.definition}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* 最下部オーバーレイフッター */}
      <div className="absolute bottom-0 left-0 right-0 z-20 px-4 pt-10 pb-4 bg-gradient-to-t from-slate-50 via-slate-50/90 to-transparent pointer-events-none flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => handleSelectTab('settings')}
          title="設定"
          aria-label="設定"
          className={`pointer-events-auto w-11 h-11 rounded-full backdrop-blur-md border shadow-sm flex items-center justify-center transition active:scale-95 flex-shrink-0 ${
            currentTab === 'settings'
              ? 'bg-slate-200 text-slate-900 border-slate-300/80'
              : 'bg-white/95 text-slate-700 border-slate-200/80 hover:bg-slate-50 hover:text-slate-900'
          }`}
        >
          <Settings className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('add')}
          className={`pointer-events-auto h-11 flex items-center justify-center space-x-1.5 px-5 rounded-full backdrop-blur-md border border-transparent shadow-md shadow-blue-600/20 text-sm font-extrabold text-white transition-all active:scale-95 ${
            currentTab === 'add'
              ? 'bg-blue-700 ring-2 ring-blue-600/25'
              : 'bg-blue-600 hover:bg-blue-700'
          }`}
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>新規作成</span>
        </button>
      </div>
    </div>
  );

  const activeContent = isSearching ? searchViewContent : defaultSidebarContent;

  return (
    <>
      <aside className="hidden md:block h-screen sticky top-0 flex-shrink-0 z-30">
        {activeContent}
      </aside>

      <div
        className={`fixed left-0 right-0 z-50 md:hidden flex overflow-hidden transition-[visibility] duration-300 ${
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
          className={`fixed inset-0 bg-slate-900/30 backdrop-blur-xs transition-opacity duration-300 ease-out ${
            isOpen ? 'opacity-100' : 'opacity-0'
          }`}
          onClick={onClose}
        />

        <div
          className={`relative z-10 h-full transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] will-change-transform ${
            isOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {activeContent}

          {/* サイドバー右端の逆角丸（右側の画面が丸く見えるカーブ） */}
          {!isSearching && (
            <>
              <svg
                className="pointer-events-none absolute top-0 left-full w-7 h-7 text-slate-50 -ml-px"
                viewBox="0 0 28 28"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M0 0h28A28 28 0 0 0 0 28Z" />
              </svg>
              <svg
                className="pointer-events-none absolute bottom-0 left-full w-7 h-7 text-slate-50 -ml-px"
                viewBox="0 0 28 28"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M0 28h28A28 28 0 0 1 0 0Z" />
              </svg>
            </>
          )}
        </div>
      </div>
    </>
  );
};

