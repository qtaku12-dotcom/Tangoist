import React from 'react';
import { Sparkles, Flame, Volume2 } from 'lucide-react';
import type { AppSettings } from '../types';

interface HeaderProps {
  settings: AppSettings;
  streakDays: number;
}

export const Header: React.FC<HeaderProps> = ({ settings, streakDays }) => {
  const getProviderBadge = () => {
    switch (settings.ttsProvider) {
      case 'openai':
        return { label: 'OpenAI TTS', color: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' };
      case 'elevenlabs':
        return { label: 'ElevenLabs', color: 'bg-purple-500/15 text-purple-400 border-purple-500/30' };
      case 'google-cloud':
        return { label: 'Google TTS', color: 'bg-sky-500/15 text-sky-400 border-sky-500/30' };
      default:
        return { label: '無料TTS', color: 'bg-slate-700/50 text-slate-300 border-slate-600/40' };
    }
  };

  const badge = getProviderBadge();

  return (
    <header className="sticky top-0 z-30 bg-slate-900/80 backdrop-blur-md border-b border-slate-800/80 px-4 py-3">
      <div className="max-w-2xl mx-auto flex items-center justify-between">
        {/* App Title & Logo */}
        <div className="flex items-center space-x-2">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight bg-gradient-to-r from-white via-slate-100 to-slate-400 bg-clip-text text-transparent">
              Tangoist
            </h1>
          </div>
        </div>

        {/* Right Badges: TTS status & Streak */}
        <div className="flex items-center space-x-2">
          {/* TTS provider badge */}
          <div className={`flex items-center space-x-1 text-xs px-2 py-0.5 rounded-full border ${badge.color}`}>
            <Volume2 className="w-3 h-3" />
            <span className="font-medium text-[11px]">{badge.label}</span>
          </div>

          {/* Streak */}
          <div className="flex items-center space-x-1 bg-amber-500/10 border border-amber-500/30 text-amber-400 px-2 py-0.5 rounded-full text-xs">
            <Flame className="w-3.5 h-3.5 fill-amber-400" />
            <span className="font-bold text-[11px]">{streakDays}日</span>
          </div>
        </div>
      </div>
    </header>
  );
};
