import React, { useState, useMemo, useRef, useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import { State } from 'ts-fsrs';
import {
  Layers,
  BookOpen,
  MessageCircle,
  Library,
  Plus,
  Search,
  X,
  User as UserIcon,
  Activity,
  ListFilter,
  Check,
} from 'lucide-react';
import type { TabType, Flashcard, Deck } from '../types';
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
  onSelectHistoryCard?: (card: Flashcard) => void;
  user?: User | null;
}

const STATE_FILTER_OPTIONS: { value: State; label: string }[] = [
  { value: State.New, label: '新規' },
  { value: State.Learning, label: '学習中' },
  { value: State.Review, label: '復習' },
  { value: State.Relearning, label: '再学習' },
];

function formatRelativeDate(isoString: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return '';

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfTarget = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - startOfTarget) / (1000 * 60 * 60 * 24));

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
  onSelectHistoryCard,
  user,
}) => {
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterState, setFilterState] = useState<State | null>(null);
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
      setIsFilterOpen(false);
      setIsSearching(false);
      setSearchQuery('');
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
        if (filterState === null) return true;
        const currentState = card.fsrs?.state ?? State.New;
        return currentState === filterState;
      });
  }, [cards, filterState]);

  const searchResultCards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return [...cards]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .filter((card) => {
        if (!query) return true;
        return (
          card.term.toLowerCase().includes(query) ||
          card.definition.toLowerCase().includes(query)
        );
      });
  }, [cards, searchQuery]);

  const selectedStateLabel = useMemo(() => {
    if (filterState === null) return 'すべて';
    return (
      STATE_FILTER_OPTIONS.find((opt) => opt.value === filterState)?.label ??
      'すべて'
    );
  }, [filterState]);

  const avatarUrl = user?.user_metadata?.avatar_url;
  const initial = user?.email?.charAt(0).toUpperCase();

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
      id: 'talk',
      label: 'トーク',
      icon: <MessageCircle className="w-4 h-4" />,
    },
    {
      id: 'library',
      label: 'ライブラリ',
      icon: <Library className="w-4 h-4" />,
    },
    {
      id: 'calendar',
      label: 'アクティビティ',
      icon: <Activity className="w-4 h-4" />,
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
          searchResultCards.map((card) => (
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
              <div className="flex items-center space-x-3.5 min-w-0 pr-3">
                <Layers className="w-4 h-4 text-slate-400 flex-shrink-0" />
                <div className="min-w-0 flex items-baseline space-x-2">
                  <span className="text-[14px] text-slate-800 font-normal truncate">
                    {card.term}
                  </span>
                  <span className="text-xs text-slate-400 truncate">
                    {card.definition}
                  </span>
                </div>
              </div>

              <span className="text-xs text-slate-400 flex-shrink-0">
                {formatRelativeDate(card.createdAt)}
              </span>
            </button>
          ))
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
            placeholder="検索"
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
    <div className="flex flex-col h-full bg-slate-50/95 backdrop-blur-md border-r border-slate-200/80 w-80 select-none">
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
            {selectedStateLabel}
          </span>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsFilterOpen((prev) => !prev)}
              className={`p-1.5 rounded-lg transition ${
                filterState !== null
                  ? 'text-slate-900 bg-slate-200/80'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
              }`}
              title="ステータスで絞り込み"
              aria-label="ステータスで絞り込み"
            >
              <ListFilter className="w-4 h-4" />
            </button>

            {isFilterOpen && (
              <div className="absolute right-0 top-full mt-1 w-44 bg-white border border-slate-200 rounded-2xl shadow-lg p-1 z-30">
                <button
                  type="button"
                  onClick={() => {
                    setFilterState(null);
                    setIsFilterOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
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
                    onClick={() => {
                      setFilterState(opt.value);
                      setIsFilterOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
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
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-3 pb-6 space-y-0.5">
          {historyCards.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-slate-400">
              {filterState === null
                ? '追加した単語がここに表示されます'
                : '該当する単語がありません'}
            </div>
          ) : (
            historyCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  onSelectHistoryCard?.(card);
                  onClose();
                }}
                className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-full text-left text-slate-700 hover:bg-slate-200/70 active:bg-slate-200 transition group"
              >
                <span className="text-[13px] font-medium text-slate-800 truncate pr-2">
                  {card.term}
                </span>
                <span className="text-[11px] text-slate-400 truncate max-w-[45%] flex-shrink-0 group-hover:text-slate-600">
                  {card.definition}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-slate-50 to-transparent" />
      </div>

      {/* 最下部フッター（左下：アカウント/設定アバター、右下：ピル型「+ 新規作成」ボタン） */}
      <div className="px-4 py-3.5 flex items-center justify-between gap-3 flex-shrink-0 bg-slate-50/95">
        <button
          type="button"
          onClick={() => handleSelectTab('settings')}
          title="設定・アカウント"
          aria-label="設定・アカウント"
          className={`relative rounded-full transition active:scale-95 flex-shrink-0 ${
            currentTab === 'settings'
              ? 'ring-2 ring-blue-600 ring-offset-2'
              : 'hover:opacity-85'
          }`}
        >
          {user ? (
            avatarUrl ? (
              <img
                src={avatarUrl}
                alt="Avatar"
                className="w-10 h-10 rounded-full object-cover border border-slate-200"
              />
            ) : (
              <div className="w-10 h-10 rounded-full bg-orange-600 text-white flex items-center justify-center text-sm font-bold shadow-xs">
                {initial || 'U'}
              </div>
            )
          ) : (
            <div className="w-10 h-10 rounded-full bg-slate-200 text-slate-700 flex items-center justify-center">
              <UserIcon className="w-5 h-5" />
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => handleSelectTab('add')}
          className={`flex items-center justify-center space-x-1.5 px-5 py-2.5 rounded-full text-sm font-bold shadow-md transition-all active:scale-95 ${
            currentTab === 'add'
              ? 'bg-blue-700 text-white ring-2 ring-blue-600/25 shadow-blue-600/20'
              : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20'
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

      {isOpen && (
        <div
          className="fixed left-0 right-0 z-50 md:hidden flex overflow-hidden"
          style={{
            top: viewportStyle ? `${viewportStyle.offsetTop}px` : '0px',
            height: viewportStyle ? `${viewportStyle.height}px` : '100dvh',
          }}
        >
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs transition-opacity"
            onClick={onClose}
          />
          <div className="relative z-10 h-full animate-fade-in">
            {activeContent}
          </div>
        </div>
      )}
    </>
  );
};
