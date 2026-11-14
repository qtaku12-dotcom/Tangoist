import React, { useState, useMemo, useRef, useEffect } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Layers,
  Headphones,
  Library,
  Settings,
  Plus,
  Search,
  X,
  User as UserIcon,
  Calendar,
  ListFilter,
  Check,
} from 'lucide-react';
import type { TabType, Flashcard, Deck } from '../types';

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

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  currentTab,
  onTabChange,
  dueCount,
  totalDecks,
  cards,
  decks,
  onSelectHistoryCard,
  user,
}) => {
  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDeckId, setFilterDeckId] = useState<string | null>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isSearching) {
      searchInputRef.current?.focus();
    }
  }, [isSearching]);

  // ドロワーが閉じたときに検索・フィルタメニューをリセット
  useEffect(() => {
    if (!isOpen) {
      setIsFilterOpen(false);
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

  // 追加日時が新しい順の単語履歴（検索・フォルダ絞り込み対応）
  const filteredHistoryCards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return [...cards]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )
      .filter((card) => {
        if (filterDeckId && card.deckId !== filterDeckId) return false;
        if (!query) return true;
        return (
          card.term.toLowerCase().includes(query) ||
          card.definition.toLowerCase().includes(query)
        );
      });
  }, [cards, searchQuery, filterDeckId]);

  const selectedFilterDeck = useMemo(
    () => decks.find((d) => d.id === filterDeckId),
    [decks, filterDeckId]
  );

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
      id: 'add',
      label: '新しい単語セットを作成',
      icon: <Plus className="w-4 h-4" />,
    },
    {
      id: 'study',
      label: '単語カード',
      icon: <Layers className="w-4 h-4" />,
      badge: dueCount > 0 ? (dueCount > 99 ? '99+' : dueCount) : undefined,
      badgeHighlight: true,
    },
    {
      id: 'listening',
      label: 'リスニング',
      icon: <Headphones className="w-4 h-4" />,
    },
    {
      id: 'library',
      label: 'ライブラリ',
      icon: <Library className="w-4 h-4" />,
      badge: totalDecks > 0 ? totalDecks : undefined,
    },
    {
      id: 'calendar',
      label: 'スケジュール',
      icon: <Calendar className="w-4 h-4" />,
    },
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-50/95 backdrop-blur-md border-r border-slate-200/80 w-72 select-none">
      {/* 1. ブランドヘッダー（右上のバツボタンを検索ボタンに変更） */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3 min-h-[56px]">
        {isSearching ? (
          <div className="flex items-center w-full bg-white border border-slate-200 focus-within:border-blue-600 rounded-xl px-2.5 py-1.5 shadow-2xs">
            <Search className="w-4 h-4 text-slate-400 flex-shrink-0 mr-2" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="単語や意味を検索..."
              className="w-full bg-transparent text-xs text-slate-900 placeholder-slate-400 outline-none select-text"
            />
            <button
              type="button"
              onClick={handleCloseSearch}
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg transition flex-shrink-0"
              aria-label="検索を閉じる"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <>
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
          </>
        )}
      </div>

      {/* 2. メインナビゲーション（「メニュー」見出しなし） */}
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
                  ? 'bg-blue-600/10 text-blue-700 font-bold'
                  : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900 font-medium'
              }`}
            >
              <div className="flex items-center space-x-3">
                <span className={isActive ? 'text-blue-600' : 'text-slate-400'}>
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

      {/* 3. 下部スペース：追加した単語の履歴エリア */}
      <div className="flex-1 flex flex-col min-h-0 mt-3 pt-3 border-t border-slate-200/70 relative">
        {/* 履歴ヘッダー（「すべて」＋ フォルダ絞り込みボタン） */}
        <div className="flex items-center justify-between px-5 pb-1.5 flex-shrink-0 relative">
          <span className="text-xs font-bold text-slate-500 truncate pr-2">
            {selectedFilterDeck ? selectedFilterDeck.name : 'すべて'}
          </span>

          {decks.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setIsFilterOpen((prev) => !prev)}
                className={`p-1.5 rounded-lg transition ${
                  filterDeckId
                    ? 'text-blue-600 bg-blue-50'
                    : 'text-slate-400 hover:text-slate-700 hover:bg-slate-200/60'
                }`}
                title="フォルダで絞り込み"
                aria-label="フォルダで絞り込み"
              >
                <ListFilter className="w-4 h-4" />
              </button>

              {isFilterOpen && (
                <div className="absolute right-0 top-full mt-1 w-48 bg-white border border-slate-200 rounded-2xl shadow-lg p-1 z-30">
                  <button
                    type="button"
                    onClick={() => {
                      setFilterDeckId(null);
                      setIsFilterOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
                      filterDeckId === null
                        ? 'bg-blue-50 text-blue-700 font-bold'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>すべて</span>
                    {filterDeckId === null && <Check className="w-3.5 h-3.5" />}
                  </button>
                  {decks.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setFilterDeckId(d.id);
                        setIsFilterOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
                        filterDeckId === d.id
                          ? 'bg-blue-50 text-blue-700 font-bold'
                          : 'text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span className="truncate pr-2">{d.name}</span>
                      {filterDeckId === d.id && (
                        <Check className="w-3.5 h-3.5 flex-shrink-0" />
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* スクロール可能な単語履歴リスト */}
        <div className="flex-1 overflow-y-auto px-3 pb-6 space-y-0.5">
          {filteredHistoryCards.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-slate-400">
              {searchQuery
                ? '一致する単語がありません'
                : '追加した単語がここに表示されます'}
            </div>
          ) : (
            filteredHistoryCards.map((card) => (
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

        {/* 下部のフェードグラデーション */}
        <div className="pointer-events-none absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t from-slate-50 to-transparent" />
      </div>

      {/* 4. 下部アカウント＆設定エリア */}
      <div className="p-3 border-t border-slate-200/80 flex-shrink-0">
        <button
          type="button"
          onClick={() => handleSelectTab('settings')}
          className={`w-full flex items-center justify-between p-2.5 rounded-xl transition-all ${
            currentTab === 'settings'
              ? 'bg-slate-200/80 text-slate-900 font-bold'
              : 'hover:bg-slate-200/50 text-slate-700'
          }`}
        >
          <div className="flex items-center space-x-2.5 min-w-0 pr-2">
            {user ? (
              avatarUrl ? (
                <img
                  src={avatarUrl}
                  alt="Avatar"
                  className="w-8 h-8 rounded-full object-cover border border-slate-200 flex-shrink-0"
                />
              ) : (
                <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-700 flex items-center justify-center text-xs font-bold flex-shrink-0">
                  {initial || 'U'}
                </div>
              )
            ) : (
              <div className="w-8 h-8 rounded-full bg-slate-200 text-slate-600 flex items-center justify-center flex-shrink-0">
                <UserIcon className="w-4 h-4" />
              </div>
            )}

            <div className="text-left min-w-0">
              <div className="text-xs font-bold text-slate-900 truncate">
                {user ? user.user_metadata?.full_name || 'ログイン中' : 'ゲストユーザー'}
              </div>
              <div className="text-[10px] text-slate-400 truncate">
                設定・アカウント
              </div>
            </div>
          </div>

          <Settings className="w-4 h-4 text-slate-400 flex-shrink-0" />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* PC用：常設左サイドバー */}
      <aside className="hidden md:block h-screen sticky top-0 flex-shrink-0 z-30">
        {sidebarContent}
      </aside>

      {/* モバイル用：スライドドロワー */}
      {isOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs transition-opacity"
            onClick={onClose}
          />
          <div className="relative z-10 h-full animate-fade-in">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
};
