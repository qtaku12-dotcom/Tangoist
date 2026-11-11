import React from 'react';
import type { User } from '@supabase/supabase-js';
import { Home, Library, Settings } from 'lucide-react';
import type { TabType } from '../types';

interface BottomNavProps {
  currentTab: TabType;
  onTabChange: (tab: TabType) => void;
  dueCount: number;
  user?: User | null;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentTab,
  onTabChange,
  dueCount,
  user,
}) => {
  const avatarUrl = user?.user_metadata?.avatar_url;
  const initial = user?.email?.charAt(0).toUpperCase();

  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 py-2 safe-area-bottom">
      <div className="max-w-md mx-auto flex items-center justify-around">
        <button
          onClick={() => onTabChange('home')}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            currentTab === 'home' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <div className="relative">
            <Home className="w-5 h-5 mb-0.5" />
            {dueCount > 0 && (
              <span className="absolute -top-1 -right-2.5 bg-rose-500 text-white text-[10px] font-bold px-1.5 py-0.2 rounded-full min-w-[16px] text-center shadow-sm animate-pulse">
                {dueCount > 99 ? '99+' : dueCount}
              </span>
            )}
          </div>
          <span className="text-[11px] tracking-tight">ホーム</span>
        </button>

        <button
          onClick={() => onTabChange('library')}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            currentTab === 'library' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          <Library className="w-5 h-5 mb-0.5" />
          <span className="text-[11px] tracking-tight">ライブラリ</span>
        </button>

        <button
          onClick={() => onTabChange('settings')}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            currentTab === 'settings' ? 'text-slate-900 font-bold' : 'text-slate-400 hover:text-slate-600'
          }`}
        >
          {user ? (
            avatarUrl ? (
              <img
                src={avatarUrl}
                alt="Account"
                className={`w-8.5 h-8.5 rounded-full object-cover mb-0.5 transition-all ${
                  currentTab === 'settings'
                    ? 'ring-2 ring-slate-900 ring-offset-1'
                    : 'opacity-70'
                }`}
              />
            ) : (
              <div
                className={`w-8.5 h-8.5 rounded-full bg-slate-200 text-slate-800 flex items-center justify-center text-[10px] font-bold mb-0.5 ${
                  currentTab === 'settings'
                    ? 'ring-2 ring-slate-900 ring-offset-1'
                    : 'opacity-70'
                }`}
              >
                {initial || 'U'}
              </div>
            )
          ) : (
            <Settings className="w-6 h-6 mb-0.5" />
          )}
        </button>
      </div>
    </nav>
  );
};


