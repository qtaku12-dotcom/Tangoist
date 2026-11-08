import React, { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Volume2,
  Key,
  Check,
  Eye,
  EyeOff,
  Sliders,
  LogOut,
  User as UserIcon,
} from 'lucide-react';
import type { AppSettings, TTSProvider } from '../types';
import { playTTS } from '../services/ttsService';
import { signInWithGoogle, signOut } from '../services/supabase';

interface SettingsTabProps {
  settings: AppSettings;
  user: User | null;
  onUpdateSettings: (settings: AppSettings) => void;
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

  const handleProviderChange = (provider: TTSProvider) => {
    const updated = { ...settings, ttsProvider: provider };
    onUpdateSettings(updated);
    showSaved();
  };

  const handleKeyChange = (field: keyof AppSettings, value: any) => {
    const updated = { ...settings, [field]: value };
    onUpdateSettings(updated);
  };

  const showSaved = () => {
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 1500);
  };

  const handleTestAudio = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await playTTS('meticulous', settings);
      if (res.success) {
        if (res.usedFallback) {
          setTestResult(`⚠️ ${res.errorMessage}`);
        } else {
          setTestResult('✅ 正常に発音されました！');
        }
      } else {
        setTestResult(`❌ エラー: ${res.errorMessage}`);
      }
    } catch (e: any) {
      setTestResult(`❌ 再生エラー: ${e.message}`);
    } finally {
      setIsTesting(false);
    }
  };

  const openAIVoices = ['alloy', 'echo', 'fable', 'onyx', 'nova', 'shimmer'];

  return (
    <div className="space-y-5 pb-24 pt-2">
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">設定</h2>
        <p className="text-xs text-slate-500">アカウント連携、TTS音声、FSRS定着率設定</p>
      </div>

      {saveToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-semibold px-4 py-1.5 rounded-full shadow-lg flex items-center space-x-1 animate-fade-in">
          <Check className="w-3.5 h-3.5" />
          <span>設定を保存しました</span>
        </div>
      )}

      {/* 1. Google アカウント連携 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center space-x-2.5 pb-2 border-b border-slate-100">
          <div className="p-2 rounded-xl bg-slate-100 text-slate-800">
            <UserIcon className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">アカウント連携 (クラウド同期)</h3>
            <p className="text-[11px] text-slate-500">Googleログインで単語データと学習進度を安全に同期</p>
          </div>
        </div>

        {user ? (
          <div className="flex items-center justify-between p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
            <div className="flex items-center space-x-3 min-w-0">
              {user.user_metadata?.avatar_url ? (
                <img
                  src={user.user_metadata.avatar_url}
                  alt="Avatar"
                  className="w-10 h-10 rounded-full border border-slate-200"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-slate-200 text-slate-800 flex items-center justify-center font-bold">
                  {user.email?.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 truncate">
                  {user.user_metadata?.full_name || 'ログイン中'}
                </p>
                <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
              </div>
            </div>

            <button
              onClick={signOut}
              className="py-2 px-3 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-semibold flex items-center space-x-1 transition active:scale-95"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>ログアウト</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-slate-500 leading-relaxed">
              Googleアカウントでログインすると、Row Level Security (RLS) により他者に閲覧されることなく、複数端末で学習データを自動共有できます。
            </p>
            <button
              onClick={signInWithGoogle}
              className="w-full py-3 px-4 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center justify-center space-x-2.5 transition active:scale-98 shadow-sm"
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

      {/* 2. TTS Provider */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center space-x-2.5 pb-2 border-b border-slate-100">
          <div className="p-2 rounded-xl bg-slate-100 text-slate-800">
            <Volume2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">TTS (音声合成) & BYOK設定</h3>
            <p className="text-[11px] text-slate-500">
              無料ブラウザ音声 または 各社APIキー（BYOK）での高音質TTSを選択
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div
            onClick={() => handleProviderChange('web-speech')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'web-speech'
                ? 'bg-slate-100/90 border-slate-900 text-slate-900 shadow-sm ring-1 ring-slate-900/10'
                : 'bg-slate-50/50 border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-slate-900">ブラウザ標準音声</span>
              <span className="text-[10px] bg-slate-200 text-slate-800 px-1.5 py-0.2 rounded font-semibold">
                無料・オフライン
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              APIキー不要。MacBookおよびAndroidの内蔵音声で発音します。
            </p>
          </div>

          <div
            onClick={() => handleProviderChange('openai')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'openai'
                ? 'bg-slate-100/90 border-slate-900 text-slate-900 shadow-sm ring-1 ring-slate-900/10'
                : 'bg-slate-50/50 border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-slate-900">OpenAI TTS (BYOK)</span>
              <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.2 rounded font-semibold">
                高品位AI
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              OpenAIの最先端TTS-1モデル。自然で表現力豊かなネイティブ音声。
            </p>
          </div>

          <div
            onClick={() => handleProviderChange('elevenlabs')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'elevenlabs'
                ? 'bg-slate-100/90 border-slate-900 text-slate-900 shadow-sm ring-1 ring-slate-900/10'
                : 'bg-slate-50/50 border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-slate-900">ElevenLabs (BYOK)</span>
              <span className="text-[10px] bg-purple-100 text-purple-700 px-1.5 py-0.2 rounded font-semibold">
                超高品質
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              世界的評価の高いElevenLabs音声。カスタムVoice ID指定可能。
            </p>
          </div>

          <div
            onClick={() => handleProviderChange('google-cloud')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'google-cloud'
                ? 'bg-slate-100/90 border-slate-900 text-slate-900 shadow-sm ring-1 ring-slate-900/10'
                : 'bg-slate-50/50 border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-slate-900">Google Cloud (BYOK)</span>
              <span className="text-[10px] bg-sky-100 text-sky-700 px-1.5 py-0.2 rounded font-semibold">
                高精度・安定
              </span>
            </div>
            <p className="text-[11px] text-slate-500 leading-relaxed">
              Google Cloud Text-to-Speech APIキーで英語発音を利用。
            </p>
          </div>
        </div>

        {/* APIキー入力 */}
        {settings.ttsProvider === 'openai' && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-bold text-slate-700 flex items-center space-x-1.5">
                  <Key className="w-3.5 h-3.5 text-slate-700" />
                  <span>OpenAI API Key (sk-...)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="text-slate-500 hover:text-slate-700 text-xs flex items-center space-x-1"
                >
                  {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{showKey ? '隠す' : '表示'}</span>
                </button>
              </div>
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="sk-..."
                value={settings.openaiApiKey}
                onChange={(e) => handleKeyChange('openaiApiKey', e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-800"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                音声キャラクター (Voice)
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {openAIVoices.map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => handleKeyChange('openaiVoice', v)}
                    className={`py-1.5 px-2 rounded-lg text-xs capitalize border transition ${
                      settings.openaiVoice === v
                        ? 'bg-slate-900 text-white border-slate-900 font-bold'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {settings.ttsProvider === 'elevenlabs' && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                ElevenLabs API Key
              </label>
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="xi-api-key..."
                value={settings.elevenlabsApiKey}
                onChange={(e) => handleKeyChange('elevenlabsApiKey', e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-800"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Voice ID (任意)
              </label>
              <input
                type="text"
                placeholder="21m00Tcm4TlvDq8ikWAM"
                value={settings.elevenlabsVoiceId}
                onChange={(e) => handleKeyChange('elevenlabsVoiceId', e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-800"
              />
            </div>
          </div>
        )}

        {settings.ttsProvider === 'google-cloud' && (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1">
                Google Cloud API Key
              </label>
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="AIzaSy..."
                value={settings.googleCloudApiKey}
                onChange={(e) => handleKeyChange('googleCloudApiKey', e.target.value)}
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-slate-800"
              />
            </div>
          </div>
        )}

        {/* 速度 & 自動再生 & テスト */}
        <div className="pt-2 border-t border-slate-100 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-700 block">
                再生速度: {settings.speechRate}x
              </span>
              <span className="text-[11px] text-slate-400">標準は1.0xです</span>
            </div>
            <input
              type="range"
              min="0.75"
              max="1.5"
              step="0.05"
              value={settings.speechRate}
              onChange={(e) => handleKeyChange('speechRate', parseFloat(e.target.value))}
              className="w-36 accent-slate-900 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-slate-700 block">カード表示時の自動発音</span>
              <span className="text-[11px] text-slate-400">カードが表示された瞬間に音声を再生</span>
            </div>
            <input
              type="checkbox"
              checked={settings.autoPlayTTS}
              onChange={(e) => handleKeyChange('autoPlayTTS', e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-800"
            />
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={handleTestAudio}
              disabled={isTesting}
              className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center space-x-2 transition"
            >
              <Volume2 className="w-4 h-4 text-slate-700" />
              <span>現在の設定で発音テスト (単語: meticulous)</span>
            </button>
            {testResult && (
              <div className="mt-2 text-xs text-center p-2 rounded-lg bg-slate-50 border border-slate-200 text-slate-700 font-medium">
                {testResult}
              </div>
            )}
          </div>
        </div>
      </div>

            {/* 3. FSRS設定 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-5 shadow-sm">
        <div className="flex items-center space-x-2.5 pb-2 border-b border-slate-100">
          <div className="p-2 rounded-xl bg-slate-100 text-slate-800">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">FSRS スケジューラー設定</h3>
            <p className="text-[11px] text-slate-500">1日の新規学習上限と目標記憶定着率を微調整</p>
          </div>
        </div>

        {/* --- 新規カード枚数設定 --- */}
        <div className="space-y-3">
          <div className="flex justify-between items-center">
            <div>
              <label className="text-xs font-bold text-slate-700 block">
                1日の新規カード追加枚数
              </label>
              <span className="text-[11px] text-slate-400">
                FSRS学習にのみ適用（事前復習は常に全カード可能）
              </span>
            </div>
            <span className="text-sm font-extrabold font-mono text-slate-900 px-2 py-0.5 bg-slate-100 rounded-md">
              {settings.newCardsPerDay >= 9999 || settings.newCardsPerDay < 0
                ? '無制限'
                : settings.newCardsPerDay === 0
                ? '0枚 (復習のみ)'
                : `${settings.newCardsPerDay} 枚`}
            </span>
          </div>

          <input
            type="range"
            min="0"
            max="60"
            step="5"
            value={settings.newCardsPerDay >= 9999 ? 60 : Math.min(settings.newCardsPerDay, 60)}
            onChange={(e) => handleKeyChange('newCardsPerDay', parseInt(e.target.value, 10))}
            className="w-full accent-slate-900 cursor-pointer"
          />

          {/* クイック選択ボタン */}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {[
              { label: '0 (復習のみ)', value: 0 },
              { label: '10枚', value: 10 },
              { label: '20枚 (標準)', value: 20 },
              { label: '30枚', value: 30 },
              { label: '50枚', value: 50 },
              { label: '無制限', value: 9999 },
            ].map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => handleKeyChange('newCardsPerDay', preset.value)}
                className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition active:scale-95 ${
                  settings.newCardsPerDay === preset.value
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2 border-t border-slate-100">
          <div className="flex justify-between items-center mb-1.5">
            <label className="text-xs font-bold text-slate-700">
              目標定着率: {Math.round(settings.requestRetention * 100)}%
            </label>
            <span className="text-[10px] text-slate-600 font-bold font-mono">推奨: 90%</span>
          </div>
          <input
            type="range"
            min="0.80"
            max="0.95"
            step="0.01"
            value={settings.requestRetention}
            onChange={(e) => handleKeyChange('requestRetention', parseFloat(e.target.value))}
            className="w-full accent-slate-900 cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
};
