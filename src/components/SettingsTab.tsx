import React, { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Key,
  Volume2,
  Check,
  Eye,
  EyeOff,
  Sliders,
  LogOut,
  X,
} from 'lucide-react';
import type { AppSettings, TTSProvider } from '../types';
import { playTTS } from '../services/ttsService';
import { signInWithGoogle, signOut } from '../services/supabase';

interface SettingsTabProps {
  settings: AppSettings;
  user: User | null;
  onUpdateSettings: (settings: AppSettings) => void;
}

// 入力されたAPIキー文字列からプロバイダーを自動判別
function detectTTSProvider(key: string): TTSProvider {
  const trimmed = key.trim();
  if (!trimmed) return 'web-speech';
  if (trimmed.startsWith('sk-')) return 'openai';
  if (trimmed.startsWith('AIza')) return 'google-cloud';
  return 'elevenlabs';
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  user,
  onUpdateSettings,
}) => {
  const [showKey, setShowKey] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [saveToast, setSaveToast] = useState(false);

  // 現在有効なプロバイダーに応じたキー文字列を取得
  const currentApiKey =
    settings.ttsProvider === 'openai'
      ? settings.openaiApiKey
      : settings.ttsProvider === 'google-cloud'
      ? settings.googleCloudApiKey
      : settings.ttsProvider === 'elevenlabs'
      ? settings.elevenlabsApiKey
      : '';

  // 1行の入力欄からキーを受け取り、モデル判別と保存を一括処理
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

  const getProviderBadge = () => {
    switch (settings.ttsProvider) {
      case 'openai':
        return { label: 'OpenAI TTS', color: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
      case 'google-cloud':
        return { label: 'Google Cloud', color: 'bg-sky-50 text-sky-700 border-sky-200' };
      case 'elevenlabs':
        return { label: 'ElevenLabs', color: 'bg-purple-50 text-purple-700 border-purple-200' };
      default:
        return { label: '端末標準 (無料)', color: 'bg-blue-50 text-blue-600 border-blue-200' };
    }
  };

  const badge = getProviderBadge();
  const openAIVoices = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

  return (
    <div className="space-y-4 pb-28 pt-1">
      {/* 画面見出し */}
      <div className="px-1">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">設定</h2>
      </div>

      {saveToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-bold px-4 py-1.5 rounded-full shadow-lg flex items-center space-x-1.5 animate-fade-in">
          <Check className="w-3.5 h-3.5 text-blue-400" />
          <span>設定を保存しました</span>
        </div>
      )}

      {/* 1. アカウント */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs">
        {user ? (
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-3 min-w-0 pr-2">
              {user.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Avatar"
                  className="w-10 h-10 rounded-full object-cover border border-slate-200"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center font-bold">
                  {user.email?.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {user.user_metadata?.full_name || 'ログイン中'}
                </p>
                <p className="text-xs text-slate-400 truncate">{user.email}</p>
              </div>
            </div>

            <button
              onClick={signOut}
              className="py-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-xs font-semibold flex items-center space-x-1.5 transition active:scale-95 flex-shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>ログアウト</span>
            </button>
          </div>
        ) : (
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
        )}
      </div>

      {/* 2. 音声 ＆ API設定（1行スマート入力） */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 space-y-4 shadow-2xs">
        {/* API設定（1行） */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <div className="w-7 h-7 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <Key className="w-3.5 h-3.5" />
              </div>
              <label className="text-xs font-bold text-slate-800">API設定</label>
            </div>

            {/* 判定結果バッジ */}
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.color}`}>
              {badge.label}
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
        </div>

        {/* OpenAI選択時のみボイス切り替えを表示 */}
        {settings.ttsProvider === 'openai' && (
          <div className="pt-1">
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

        {/* テスト再生ボタン */}
        <div>
          <button
            type="button"
            onClick={handleTestAudio}
            disabled={isTesting}
            className="w-full py-2 px-3 bg-slate-50 hover:bg-blue-50/50 hover:border-blue-200 border border-slate-200/80 text-slate-700 hover:text-blue-600 rounded-xl text-xs font-bold flex items-center justify-center space-x-1.5 transition active:scale-98"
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
          {/* 自動発音 */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-700">自動発音</span>
            <input
              type="checkbox"
              checked={settings.autoPlayTTS}
              onChange={(e) => handleSettingChange('autoPlayTTS', e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 accent-blue-600 cursor-pointer"
            />
          </div>

          {/* 再生速度 */}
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

      {/* 3. 学習プラン (FSRS) */}
      <div className="bg-white border border-slate-200/80 rounded-3xl p-5 space-y-4 shadow-2xs">
        <div className="flex items-center space-x-2 pb-2 border-b border-slate-100">
          <div className="w-7 h-7 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <Sliders className="w-3.5 h-3.5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">学習プラン</h3>
        </div>

        {/* 1日の新規カード */}
        <div className="space-y-2">
          <div className="flex justify-between items-center">
            <label className="text-xs font-bold text-slate-700">1日の新規カード</label>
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

        {/* 目標定着率 */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex justify-between items-center">
            <label className="text-xs font-bold text-slate-700">目標定着率</label>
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
};

