import React from 'react';
import { Home, Library, Plus, Settings } from 'lucide-react';
import type { TabType } from '../types';

interface BottomNavProps {
  currentTab: TabType;
  onTabChange: (tab: TabType) => void;
  dueCount: number;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  currentTab,
  onTabChange,
  dueCount,
}) => {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-40 bg-slate-900/90 backdrop-blur-md border-t border-slate-800/80 px-4 py-2 safe-area-bottom">
      <div className="max-w-md mx-auto flex items-center justify-around relative">
        {/* Home */}
        <button
          onClick={() => onTabChange('home')}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            currentTab === 'home'
              ? 'text-indigo-400 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          aria-label="ホーム"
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

        {/* Library */}
        <button
          onClick={() => onTabChange('library')}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            currentTab === 'library'
              ? 'text-indigo-400 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          aria-label="ライブラリ"
        >
          <Library className="w-5 h-5 mb-0.5" />
          <span className="text-[11px] tracking-tight">ライブラリ</span>
        </button>

        {/* Floating Add Button */}
        <div className="flex-1 flex justify-center">
          <button
            onClick={() => onTabChange('add')}
            className={`w-12 h-12 -mt-5 rounded-full flex items-center justify-center shadow-lg transition-transform active:scale-95 ${
              currentTab === 'add'
                ? 'bg-indigo-500 text-white ring-4 ring-indigo-500/30 shadow-indigo-500/50'
                : 'bg-gradient-to-tr from-indigo-600 to-violet-500 text-white hover:brightness-110 shadow-indigo-600/40'
            }`}
            aria-label="新規作成"
          >
            <Plus className="w-6 h-6 stroke-[2.5]" />
          </button>
        </div>

        {/* Settings */}
        <button
          onClick={() => onTabChange('settings')}
          className={`flex flex-col items-center justify-center flex-1 py-1 transition-all ${
            currentTab === 'settings'
              ? 'text-indigo-400 font-semibold'
              : 'text-slate-400 hover:text-slate-200'
          }`}
          aria-label="設定"
        >
          <Settings className="w-5 h-5 mb-0.5" />
          <span className="text-[11px] tracking-tight">設定</span>
        </button>
      </div>
    </nav>
  );
};
