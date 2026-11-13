import React from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Layers,
  Headphones,
  Library,
  Settings,
  Plus,
  X,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import type { TabType } from '../types';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  currentTab: TabType;
  onTabChange: (tab: TabType) => void;
  dueCount: number;
  totalDecks: number;
  user?: User | null;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  currentTab,
  onTabChange,
  dueCount,
  totalDecks,
  user,
}) => {
  const handleSelect = (tab: TabType) => {
    onTabChange(tab);
    onClose();
  };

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
  ];

  const sidebarContent = (
    <div className="flex flex-col h-full bg-slate-50/95 backdrop-blur-md border-r border-slate-200/80 w-72 select-none">
      {/* 1. ブランドヘッダー */}
      <div className="flex items-center justify-between px-4 pt-4 pb-3">
        <button
          type="button"
          onClick={() => handleSelect('study')}
          className="flex items-center space-x-2.5 text-left group"
        >
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white shadow-sm shadow-blue-500/20 group-hover:scale-105 transition-transform">
            <Sparkles className="w-4 h-4" />
          </div>
          <span className="text-lg font-extrabold tracking-tight text-slate-900">
            Tangoist
          </span>
        </button>

        {/* モバイル用閉じるボタン */}
        <button
          type="button"
          onClick={onClose}
          className="md:hidden p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition"
          aria-label="メニューを閉じる"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* 2. 新規作成ボタン（ChatGPTの「新しいチャット」位置） */}
      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={() => handleSelect('add')}
          className={`w-full flex items-center space-x-2.5 px-3.5 py-2.5 rounded-xl text-xs font-bold border transition-all active:scale-[0.98] ${
            currentTab === 'add'
              ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
              : 'bg-white hover:bg-slate-100 text-slate-800 border-slate-200/90 shadow-2xs'
          }`}
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span>新しい単語セットを作成</span>
        </button>
      </div>

      {/* 3. メインナビゲーション */}
      <div className="flex-1 px-3 py-1 space-y-1 overflow-y-auto">
        <div className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
          メニュー
        </div>

        {navItems.map((item) => {
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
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

      {/* 4. 下部アカウント＆設定エリア */}
      <div className="p-3 border-t border-slate-200/80">
        <button
          type="button"
          onClick={() => handleSelect('settings')}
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
                設定・学習カレンダー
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
