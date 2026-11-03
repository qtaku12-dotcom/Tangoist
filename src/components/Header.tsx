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
      case 'openai': return { label: 'OpenAI TTS', color: 'bg-emerald-100 text-emerald-700 border-emerald-200' };
      case 'elevenlabs': return { label: 'ElevenLabs', color: 'bg-purple-100 text-purple-700 border-purple-200' };
      case 'google-cloud': return { label: 'Google TTS', color: 'bg-sky-100 text-sky-700 border-sky-200' };
      default: return { label: '無料TTS', color: 'bg-slate-100 text-slate-600 border-slate-200' };
    }
  };
  const badge = getProviderBadge();

  return (
    <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 py-3">
      <div className="max-w-2xl mx-auto flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white shadow-md shadow-blue-500/20">
            <Sparkles className="w-4 h-4" />
          </div>
          <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
            Tangoist
          </h1>
        </div>

        <div className="flex items-center space-x-2">
          <div className={`flex items-center space-x-1 text-xs px-2 py-0.5 rounded-full border ${badge.color}`}>
            <Volume2 className="w-3 h-3" />
            <span className="font-semibold text-[11px]">{badge.label}</span>
          </div>
          <div className="flex items-center space-x-1 bg-amber-100 border border-amber-200 text-amber-700 px-2 py-0.5 rounded-full text-xs">
            <Flame className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
            <span className="font-bold text-[11px]">{streakDays}日</span>
          </div>
        </div>
      </div>
    </header>
  );
};

