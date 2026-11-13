import React, { useState, useMemo } from 'react';
import type { User } from '@supabase/supabase-js';
import { State } from 'ts-fsrs';
import {
  Volume2,
  Sliders,
  User as UserIcon,
  Info,
  ChevronRight,
  ChevronLeft,
  ArrowLeft,
  Key,
  Check,
  Eye,
  EyeOff,
  X,
  LogOut,
  Sparkles,
  Calendar,
} from 'lucide-react';
import type { AppSettings, TTSProvider, Flashcard } from '../types';
import { playTTS } from '../services/ttsService';
import { signInWithGoogle, signOut } from '../services/supabase';
import { getReviewLogs } from '../services/storageService';

interface SettingsTabProps {
  settings: AppSettings;
  cards: Flashcard[];
  user: User | null;
  onUpdateSettings: (settings: AppSettings) => void;
}

type SubViewType = 'menu' | 'calendar' | 'tts' | 'fsrs' | 'account' | 'about';

function detectTTSProvider(key: string): TTSProvider {
  const trimmed = key.trim();
  if (!trimmed) return 'web-speech';
  if (trimmed.startsWith('sk-')) return 'openai';
  if (trimmed.startsWith('AIza')) return 'google-cloud';
  return 'elevenlabs';
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  cards,
  user,
  onUpdateSettings,
}) => {
  const [subView, setSubView] = useState<SubViewType>('menu');
  const [showKey, setShowKey] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [saveToast, setSaveToast] = useState(false);

  // カレンダー用ステート
  const today = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => {
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  }, [today]);
  const [viewDate, setViewDate] = useState<Date>(new Date(today.getFullYear(), today.getMonth(), 1));

  const activeDays = useMemo(() => {
    const days = new Set<string>();
    try {
      const logs = getReviewLogs();
      logs.forEach((log) => {
        const d = new Date(log.reviewedAt);
        days.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
      });
    } catch (e) {
      console.error(e);
    }
    return days;
  }, []);

  const dueCountByDate = useMemo(() => {
    const counts: Record<string, number> = {};
    const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();

    cards.forEach((card) => {
      if (card.fsrs.state === State.New) return;
      const dueDate = new Date(card.fsrs.due);
      const startOfDue = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()).getTime();
      const targetDate = startOfDue <= startOfToday ? today : dueDate;
      const key = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, '0')}-${String(targetDate.getDate()).padStart(2, '0')}`;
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
      count: number;
    }[] = [];

    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const d = prevMonthLastDate - i;
      const date = new Date(year, month - 1, d);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      days.push({ key, dayNumber: d, isCurrentMonth: false, isToday: false, count: dueCountByDate[key] || 0 });
    }

    for (let d = 1; d <= lastDate; d++) {
      const key = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const isToday = today.getFullYear() === year && today.getMonth() === month && today.getDate() === d;
      days.push({ key, dayNumber: d, isCurrentMonth: true, isToday, count: dueCountByDate[key] || 0 });
    }

    const remainingDays = 7 - (days.length % 7);
    if (remainingDays < 7) {
      for (let d = 1; d <= remainingDays; d++) {
        const date = new Date(year, month + 1, d);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        days.push({ key, dayNumber: d, isCurrentMonth: false, isToday: false, count: dueCountByDate[key] || 0 });
      }
    }

    return days;
  }, [viewDate, dueCountByDate, today]);

  const currentApiKey =
    settings.ttsProvider === 'openai'
      ? settings.openaiApiKey
      : settings.ttsProvider === 'google-cloud'
      ? settings.googleCloudApiKey
      : settings.ttsProvider === 'elevenlabs'
      ? settings.elevenlabsApiKey
      : '';

  const handleKeyInput = (rawVal: string) => {
    const trimmed = rawVal.trim();
    const detected = detectTTSProvider(trimmed);

    onUpdateSettings({
      ...settings,
      ttsProvider: detected,
      openaiApiKey: detected === 'openai' ? trimmed : settings.openaiApiKey,
      googleCloudApiKey: detected === 'google-cloud' ? trimmed : settings.googleCloudApiKey,
      elevenlabsApiKey: detected === 'elevenlabs' ? trimmed : settings.elevenlabsApiKey,
    });
  };

  const handleClearKey = () => {
    onUpdateSettings({
      ...settings,
      ttsProvider: 'web-speech',
      openaiApiKey: '',
      googleCloudApiKey: '',
      elevenlabsApiKey: '',
    });
    showSaved();
  };

  const handleSettingChange = (field: keyof AppSettings, value: any) => {
    onUpdateSettings({ ...settings, [field]: value });
  };

  const showSaved = () => {
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 1200);
  };

  const handleTestAudio = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await playTTS('meticulous', settings);
      if (res.success) {
        setTestResult(res.usedFallback ? `⚠️ フォールバック: ${res.errorMessage}` : '✅ 発音テスト成功');
      } else {
        setTestResult(`❌ エラー: ${res.errorMessage}`);
      }
    } catch (e: any) {
      setTestResult(`❌ 再生エラー: ${e.message}`);
    } finally {
      setIsTesting(false);
    }
  };

  const getProviderLabel = () => {
    switch (settings.ttsProvider) {
      case 'openai':
        return 'OpenAI TTS';
      case 'google-cloud':
        return 'Google Cloud';
      case 'elevenlabs':
        return 'ElevenLabs';
      default:
        return '端末標準 (無料)';
    }
  };

  const openAIVoices = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

  // ==========================================
  // 1. トップメニュー画面
  // ==========================================
  if (subView === 'menu') {
    return (
      <div className="space-y-6 pb-16 pt-2">
        {saveToast && (
          <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-1.5 rounded-full shadow-lg flex items-center space-x-1.5 animate-fade-in">
            <Check className="w-3.5 h-3.5 text-blue-400" />
            <span>設定を保存しました</span>
          </div>
        )}

        {/* ユーザープロフィールヘッダー */}
        <div className="flex flex-col items-center justify-center pt-2 pb-1">
          {user?.user_metadata?.avatar_url ? (
            <img
              src={user.user_metadata.avatar_url}
              alt="Avatar"
              className="w-18 h-18 rounded-full object-cover border-2 border-white shadow-md shadow-slate-200/80 mb-3"
            />
          ) : (
            <div className="w-18 h-18 rounded-full bg-gradient-to-tr from-blue-500 to-indigo-500 text-white flex items-center justify-center text-xl font-bold shadow-md shadow-blue-500/20 mb-3">
              {user ? user.email?.charAt(0).toUpperCase() : <UserIcon className="w-8 h-8" />}
            </div>
          )}
          <h3 className="text-base font-bold text-slate-900">
            {user ? user.user_metadata?.full_name || 'ログイン中' : 'ゲストユーザー'}
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            {user ? user.email : 'ログインするとクラウド同期が有効になります'}
          </p>
        </div>

        {/* メニューリスト */}
        <div className="bg-white border border-slate-200/80 rounded-3xl divide-y divide-slate-100 overflow-hidden shadow-2xs">
          {/* 学習カレンダー・記録 */}
          <button
            type="button"
            onClick={() => setSubView('calendar')}
            className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition active:bg-slate-100 text-left"
          >
            <div className="flex items-center space-x-3.5 min-w-0 pr-2">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center flex-shrink-0">
                <Calendar className="w-4 h-4" />
              </div>
              <div>
                <span className="text-sm font-bold text-slate-800 block">学習カレンダー・予定</span>
                <span className="text-xs text-slate-400">連続達成記録と今後の復習枚数</span>
              </div>
            </div>
            <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />
          </button>

          {/* 音声設定 */}
          <button
            type="button"
            onClick={() => setSubView('tts')}
            className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition active:bg-slate-100 text-left"
          >
            <div className="flex items-center space-x-3.5 min-w-0 pr-2">
              <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
                <Volume2 className="w-4 h-4" />
              </div>
              <div>
                <span className="text-sm font-bold text-slate-800 block">音声・発音設定</span>
                <span className="text-xs text-slate-400">再生速度、APIキー、自動再生</span>
              </div>
            </div>
            <div className="flex items-center space-x-2 flex-shrink-0">
              <span className="text-xs font-semibold text-slate-500 font-mono">
                {getProviderLabel()}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>
          </button>

          {/* 学習プラン (FSRS) */}
          <button
            type="button"
            onClick={() => setSubView('fsrs')}
            className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition active:bg-slate-100 text-left"
          >
            <div className="flex items-center space-x-3.5 min-w-0 pr-2">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center flex-shrink-0">
                <Sliders className="w-4 h-4" />
              </div>
              <div>
                <span className="text-sm font-bold text-slate-800 block">学習プラン (FSRS)</span>
                <span className="text-xs text-slate-400">1日の上限、目標定着率の設定</span>
              </div>
            </div>
            <div className="flex items-center space-x-2 flex-shrink-0">
              <span className="text-xs font-semibold text-slate-500 font-mono">
                {settings.newCardsPerDay >= 9999 ? '無制限' : `${settings.newCardsPerDay}枚`} / {Math.round(settings.requestRetention * 100)}%
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>
          </button>

          {/* アカウント連携 */}
          <button
            type="button"
            onClick={() => setSubView('account')}
            className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition active:bg-slate-100 text-left"
          >
            <div className="flex items-center space-x-3.5 min-w-0 pr-2">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
                <UserIcon className="w-4 h-4" />
              </div>
              <div>
                <span className="text-sm font-bold text-slate-800 block">アカウント・同期</span>
                <span className="text-xs text-slate-400">Googleログイン、クラウドバックアップ</span>
              </div>
            </div>
            <div className="flex items-center space-x-2 flex-shrink-0">
              <span className={`text-xs font-semibold ${user ? 'text-emerald-600' : 'text-slate-400'}`}>
                {user ? '連携中' : '未連携'}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>
          </button>

          {/* アプリ情報 */}
          <button
            type="button"
            onClick={() => setSubView('about')}
            className="w-full flex items-center justify-between p-4 hover:bg-slate-50/80 transition active:bg-slate-100 text-left"
          >
            <div className="flex items-center space-x-3.5 min-w-0 pr-2">
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center flex-shrink-0">
                <Info className="w-4 h-4" />
              </div>
              <div>
                <span className="text-sm font-bold text-slate-800 block">Tangoist について</span>
                <span className="text-xs text-slate-400">アプリバージョン、機能紹介</span>
              </div>
            </div>
            <div className="flex items-center space-x-2 flex-shrink-0">
              <span className="text-xs font-semibold text-slate-400 font-mono">v1.0.0</span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>
          </button>
        </div>
      </div>
    );
  }

  // ==========================================
  // 2. 学習カレンダー・予定 詳細画面
  // ==========================================
  if (subView === 'calendar') {
    return (
      <div className="space-y-4 pb-16 pt-1">
        <button
          onClick={() => setSubView('menu')}
          className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>設定に戻る</span>
        </button>

        <h3 className="text-xl font-black text-slate-900 tracking-tight">学習カレンダー・予定</h3>

        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex items-center justify-between pb-1">
            <span className="text-base font-bold text-slate-800 font-mono px-1">
              {viewDate.getFullYear()}年 {viewDate.getMonth() + 1}月
            </span>
            <div className="flex items-center space-x-1">
              <button
                onClick={() => setViewDate(new Date(today.getFullYear(), today.getMonth(), 1))}
                className="px-2 py-1 text-xs font-bold text-blue-600 hover:bg-blue-50 rounded-lg transition"
              >
                今月
              </button>
              <button
                onClick={() => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() - 1, 1))}
                className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                aria-label="前月"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                onClick={() => setViewDate(new Date(viewDate.getFullYear(), viewDate.getMonth() + 1, 1))}
                className="p-1 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                aria-label="次月"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-bold text-slate-400">
            <span className="text-rose-400">日</span>
            <span>月</span>
            <span>火</span>
            <span>水</span>
            <span>木</span>
            <span>金</span>
            <span className="text-blue-500">土</span>
          </div>

          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {calendarDays.map((day, index) => {
              const isCompleted =
                day.count === 0 && (day.isToday || (day.key < todayKey && activeDays.has(day.key)));

              const prevDay = index > 0 ? calendarDays[index - 1] : null;
              const nextDay = index < calendarDays.length - 1 ? calendarDays[index + 1] : null;

              const isPrevCompleted = prevDay
                ? prevDay.count === 0 && (prevDay.isToday || (prevDay.key < todayKey && activeDays.has(prevDay.key)))
                : false;
              const isNextCompleted = nextDay
                ? nextDay.count === 0 && (nextDay.isToday || (nextDay.key < todayKey && activeDays.has(nextDay.key)))
                : false;

              const connectsPrev = isCompleted && isPrevCompleted && index % 7 !== 0;
              const connectsNext = isCompleted && isNextCompleted && index % 7 !== 6;

              const roundedClass = isCompleted
                ? connectsPrev && connectsNext
                  ? 'rounded-none'
                  : connectsPrev
                  ? 'rounded-r-xl rounded-l-none'
                  : connectsNext
                  ? 'rounded-l-xl rounded-r-none'
                  : 'rounded-xl'
                : 'rounded-xl';

              const borderClass = isCompleted
                ? `border-t border-b border-emerald-300 bg-emerald-50 ${
                    connectsPrev ? 'border-l-0' : 'border-l border-emerald-300'
                  } ${connectsNext ? 'border-r-0' : 'border-r border-emerald-300'}`
                : day.isToday
                ? 'bg-blue-50/50 border-2 border-blue-600 shadow-xs'
                : day.isCurrentMonth
                ? 'bg-slate-50 text-slate-800 border-transparent hover:border-slate-200'
                : 'bg-slate-50/30 text-slate-300 border-transparent';

              return (
                <div
                  key={day.key}
                  className={`relative flex flex-col items-center justify-between p-1 sm:p-1.5 min-h-[58px] sm:min-h-[64px] border transition-all ${roundedClass} ${borderClass}`}
                >
                  {connectsNext && (
                    <div className="absolute -right-1 sm:-right-1.5 top-[-1px] bottom-[-1px] w-1 sm:w-1.5 bg-emerald-50 border-t border-b border-emerald-300 z-10 pointer-events-none" />
                  )}

                  <span
                    className={`text-[11px] font-mono font-bold leading-tight ${
                      isCompleted
                        ? day.isToday
                          ? 'text-emerald-900 font-extrabold underline decoration-2 decoration-emerald-500 underline-offset-2'
                          : 'text-emerald-700'
                        : day.isToday
                        ? 'text-blue-600'
                        : day.isCurrentMonth
                        ? 'text-slate-700'
                        : 'text-slate-300'
                    }`}
                  >
                    {day.dayNumber}
                  </span>

                  <div className="w-full flex justify-center mt-auto min-h-[18px]">
                    {day.count > 0 ? (
                      <span className="text-[9px] sm:text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md whitespace-nowrap leading-none bg-blue-600 text-white shadow-xs">
                        {day.count}個
                      </span>
                    ) : isCompleted ? (
                      <span className="text-emerald-600 drop-shadow-sm mb-0.5">
                        <Check className="w-4 h-4 sm:w-5 sm:h-5 stroke-[3]" />
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // 3. 音声・TTS設定 詳細画面
  // ==========================================
  if (subView === 'tts') {
    return (
      <div className="space-y-4 pb-16 pt-1">
        <button
          onClick={() => setSubView('menu')}
          className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>設定に戻る</span>
        </button>

        <h3 className="text-xl font-black text-slate-900 tracking-tight">音声・発音設定</h3>

        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 space-y-4 shadow-2xs">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <div className="w-7 h-7 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Key className="w-3.5 h-3.5" />
                </div>
                <label className="text-xs font-bold text-slate-800">TTS API設定</label>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-blue-50 text-blue-600 border-blue-200">
                {getProviderLabel()}
              </span>
            </div>

            <div className="relative flex items-center">
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="APIキーを貼り付け（未入力で端末標準音声）"
                value={currentApiKey}
                onChange={(e) => handleKeyInput(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 rounded-2xl pl-3.5 pr-20 py-2.5 text-xs font-mono text-slate-900 outline-none transition"
              />
              <div className="absolute right-2.5 flex items-center space-x-1.5">
                {currentApiKey && (
                  <button
                    type="button"
                    onClick={handleClearKey}
                    className="p-1 text-slate-400 hover:text-rose-500 transition"
                    title="キーを消去"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="p-1 text-slate-400 hover:text-slate-600 transition"
                  title={showKey ? '隠す' : '表示'}
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-slate-400 pl-1">
              OpenAI (`sk-...`)、Google Cloud (`AIza...`)、ElevenLabsに対応。
            </p>
          </div>

          {settings.ttsProvider === 'openai' && (
            <div className="pt-1">
              <span className="text-xs font-bold text-slate-700 block mb-1.5">OpenAI ボイス</span>
              <div className="grid grid-cols-6 gap-1 bg-slate-50 p-1 rounded-xl border border-slate-200/80">
                {openAIVoices.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => handleSettingChange('openaiVoice', v)}
                    className={`py-1 rounded-lg text-[11px] capitalize transition ${
                      settings.openaiVoice === v
                        ? 'bg-blue-600 text-white font-bold shadow-xs'
                        : 'text-slate-600 hover:bg-slate-200/60'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <button
              type="button"
              onClick={handleTestAudio}
              disabled={isTesting}
              className="w-full py-2.5 px-3 bg-slate-50 hover:bg-blue-50/50 hover:border-blue-200 border border-slate-200/80 text-slate-700 hover:text-blue-600 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition active:scale-98"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>発音テスト (meticulous)</span>
            </button>
            {testResult && (
              <div className="mt-1.5 text-xs text-center p-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-medium">
                {testResult}
              </div>
            )}
          </div>

          <div className="border-t border-slate-100 pt-3 space-y-3.5">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-700 block">カード表示時の自動発音</span>
                <span className="text-[11px] text-slate-400">カードめくり時に自動で読み上げます</span>
              </div>
              <input
                type="checkbox"
                checked={settings.autoPlayTTS}
                onChange={(e) => handleSettingChange('autoPlayTTS', e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 accent-blue-600 cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700">
                再生速度: <span className="font-mono text-blue-600">{settings.speechRate}x</span>
              </span>
              <input
                type="range"
                min="0.75"
                max="1.5"
                step="0.05"
                value={settings.speechRate}
                onChange={(e) => handleSettingChange('speechRate', parseFloat(e.target.value))}
                className="w-32 accent-blue-600 cursor-pointer"
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // 4. 学習プラン (FSRS) 詳細画面
  // ==========================================
  if (subView === 'fsrs') {
    return (
      <div className="space-y-4 pb-16 pt-1">
        <button
          onClick={() => setSubView('menu')}
          className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>設定に戻る</span>
        </button>

        <h3 className="text-xl font-black text-slate-900 tracking-tight">学習プラン (FSRS)</h3>

        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 space-y-5 shadow-2xs">
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <div>
                <label className="text-xs font-bold text-slate-700 block">1日の新規カード上限</label>
                <span className="text-[11px] text-slate-400">新規学習として追加される上限枚数</span>
              </div>
              <span className="text-xs font-bold font-mono text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">
                {settings.newCardsPerDay >= 9999 || settings.newCardsPerDay < 0
                  ? '無制限'
                  : settings.newCardsPerDay === 0
                  ? '復習のみ'
                  : `${settings.newCardsPerDay} 枚`}
              </span>
            </div>

            <input
              type="range"
              min="0"
              max="60"
              step="5"
              value={settings.newCardsPerDay >= 9999 ? 60 : Math.min(settings.newCardsPerDay, 60)}
              onChange={(e) => handleSettingChange('newCardsPerDay', parseInt(e.target.value, 10))}
              className="w-full accent-blue-600 cursor-pointer"
            />

            <div className="flex flex-wrap gap-1.5 pt-1">
              {[
                { label: '復習のみ', value: 0 },
                { label: '10枚', value: 10 },
                { label: '20枚', value: 20 },
                { label: '30枚', value: 30 },
                { label: '無制限', value: 9999 },
              ].map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => handleSettingChange('newCardsPerDay', preset.value)}
                  className={`py-1 px-2.5 rounded-lg text-xs font-semibold border transition active:scale-95 ${
                    settings.newCardsPerDay === preset.value
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex justify-between items-center">
              <div>
                <label className="text-xs font-bold text-slate-700 block">目標記憶定着率</label>
                <span className="text-[11px] text-slate-400">FSRSアルゴリズムの復習間隔を調整</span>
              </div>
              <span className="text-xs font-bold font-mono text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">
                {Math.round(settings.requestRetention * 100)}%
              </span>
            </div>
            <input
              type="range"
              min="0.80"
              max="0.95"
              step="0.01"
              value={settings.requestRetention}
              onChange={(e) => handleSettingChange('requestRetention', parseFloat(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>
        </div>
      </div>
    );
  }

  // ==========================================
  // 5. アカウント・同期 詳細画面
  // ==========================================
  if (subView === 'account') {
    return (
      <div className="space-y-4 pb-16 pt-1">
        <button
          onClick={() => setSubView('menu')}
          className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>設定に戻る</span>
        </button>

        <h3 className="text-xl font-black text-slate-900 tracking-tight">アカウント・同期</h3>

        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 space-y-4 shadow-2xs">
          {user ? (
            <div className="space-y-4">
              <div className="flex items-center space-x-3 pb-3 border-b border-slate-100">
                {user.user_metadata?.avatar_url ? (
                  <img
                    src={user.user_metadata.avatar_url}
                    alt="Avatar"
                    className="w-12 h-12 rounded-full object-cover border border-slate-200"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-bold text-base">
                    {user.email?.charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {user.user_metadata?.full_name || 'ログイン中'}
                  </p>
                  <p className="text-xs text-slate-400">{user.email}</p>
                </div>
              </div>

              <p className="text-xs text-slate-500">
                単語帳・カードデータおよび学習履歴はSupabaseクラウドにリアルタイム同期されています。
              </p>

              <button
                onClick={signOut}
                className="w-full py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 text-xs font-bold flex items-center justify-center space-x-1.5 transition active:scale-98"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>ログアウトする</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-500">
                Googleアカウントでログインすると、スマホとPC間で単語帳や進捗データを自動同期できます。
              </p>
              <button
                onClick={signInWithGoogle}
                className="w-full py-3 px-4 rounded-2xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-bold text-xs flex items-center justify-center space-x-2.5 transition active:scale-98 shadow-2xs"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>Google アカウントでログイン</span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==========================================
  // 6. アプリ情報 詳細画面
  // ==========================================
  return (
    <div className="space-y-4 pb-16 pt-1">
      <button
        onClick={() => setSubView('menu')}
        className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>設定に戻る</span>
      </button>

      <h3 className="text-xl font-black text-slate-900 tracking-tight">Tangoist について</h3>

      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 space-y-4 shadow-2xs">
        <div className="flex items-center space-x-3 pb-3 border-b border-slate-100">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center text-white shadow-sm shadow-blue-500/20">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-base font-extrabold text-slate-900">Tangoist (単語イスト)</h4>
            <p className="text-xs text-slate-400">Anki FSRS × Quizlet風UI</p>
          </div>
        </div>

        <div className="space-y-2 text-xs text-slate-600 leading-relaxed">
          <p>
            最新の記憶定着アルゴリズム<strong>FSRS (Free Spaced Repetition Scheduler)</strong>と、
            直感的な3Dカードスワイプ操作を融合した英単語学習アプリケーションです。
          </p>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 space-y-1">
            <div className="flex justify-between">
              <span className="text-slate-400">バージョン</span>
              <span className="font-mono font-bold text-slate-700">1.0.0</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-400">FSRS エンジン</span>
              <span className="font-mono font-bold text-slate-700">v6.0</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};



