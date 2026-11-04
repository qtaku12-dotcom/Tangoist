import React, { useState } from 'react';
import {
  Volume2,
  Key,
  Check,
  Eye,
  EyeOff,
  Sliders,
  Smartphone,
  Laptop,
} from 'lucide-react';
import type { AppSettings, TTSProvider } from '../types';
import { playTTS } from '../services/ttsService';

interface SettingsTabProps {
  settings: AppSettings;
  onUpdateSettings: (settings: AppSettings) => void;
  onDataReset?: () => void;
}

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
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
        <p className="text-xs text-slate-500">TTS音声、クラウド同期、FSRS定着率設定</p>
      </div>

      {saveToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-emerald-600 text-white text-xs font-semibold px-4 py-1.5 rounded-full shadow-lg flex items-center space-x-1 animate-fade-in">
          <Check className="w-3.5 h-3.5" />
          <span>設定を保存しました</span>
        </div>
      )}

      {/* 1. TTS Provider */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center space-x-2.5 pb-2 border-b border-slate-100">
          <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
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
                ? 'bg-emerald-50/70 border-emerald-500 text-slate-900 shadow-sm ring-1 ring-emerald-500/30'
                : 'bg-slate-50/50 border-slate-200 text-slate-600 hover:border-slate-300'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-slate-900">ブラウザ標準音声</span>
              <span className="text-[10px] bg-emerald-100 text-emerald-700 px-1.5 py-0.2 rounded font-semibold">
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
                ? 'bg-emerald-50/70 border-emerald-500 text-slate-900 shadow-sm ring-1 ring-emerald-500/30'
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
                ? 'bg-emerald-50/70 border-emerald-500 text-slate-900 shadow-sm ring-1 ring-emerald-500/30'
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
                ? 'bg-emerald-50/70 border-emerald-500 text-slate-900 shadow-sm ring-1 ring-emerald-500/30'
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
                  <Key className="w-3.5 h-3.5 text-emerald-600" />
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
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-500"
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
                        ? 'bg-emerald-600 text-white border-emerald-600 font-bold'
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
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-500"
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
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-500"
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
                className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-emerald-500"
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
              className="w-36 accent-emerald-600 cursor-pointer"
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
              className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={handleTestAudio}
              disabled={isTesting}
              className="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center space-x-2 transition"
            >
              <Volume2 className="w-4 h-4 text-emerald-600" />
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

      {/* 2. クラウド同期 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-sm">
        <div className="flex items-center space-x-2 text-sm font-bold text-slate-900">
          <span>☁️ クラウド同期（合言葉）</span>
        </div>
        <p className="text-xs text-slate-500 leading-relaxed">
          PCとスマホに同じ合言葉を入力すると、単語・学習進度・生成した有料音声が自動共有されます。
        </p>
        <div>
          <label className="text-xs font-bold text-slate-700 block mb-1">
            合言葉 (Sync Key)
          </label>
          <input
            type="text"
            placeholder="例: my-secret-tango-2026"
            value={settings.syncKey || ''}
            onChange={(e) => handleKeyChange('syncKey', e.target.value.trim())}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* 3. FSRS設定 */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-center space-x-2.5 pb-2 border-b border-slate-100">
          <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">FSRS 目標定着率設定</h3>
            <p className="text-[11px] text-slate-500">間隔反復スケジューラーの目標記憶定着率を微調整</p>
          </div>
        </div>

        <div>
          <div className="flex justify-between items-center mb-1.5">
            <label className="text-xs font-bold text-slate-700">
              目標定着率: {Math.round(settings.requestRetention * 100)}%
            </label>
            <span className="text-[10px] text-emerald-600 font-bold font-mono">推奨: 90%</span>
          </div>
          <input
            type="range"
            min="0.80"
            max="0.95"
            step="0.01"
            value={settings.requestRetention}
            onChange={(e) => handleKeyChange('requestRetention', parseFloat(e.target.value))}
            className="w-full accent-emerald-600 cursor-pointer"
          />
        </div>
      </div>

      {/* 4. ガイド */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-sm">
        <div className="flex items-center space-x-2 text-sm font-bold text-slate-900">
          <Smartphone className="w-4 h-4 text-emerald-600" />
          <Laptop className="w-4 h-4 text-emerald-600" />
          <span>MacBook & Android 両用ガイド</span>
        </div>
        <div className="space-y-2 text-xs">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-600">
            <span className="font-bold text-emerald-600 block mb-0.5">📱 Android:</span>
            Chromeで本ページを開き、メニュー（︙）から「ホーム画面に追加」をタップすると全画面起動できます。
          </div>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-600">
            <span className="font-bold text-emerald-600 block mb-0.5">💻 MacBook:</span>
            Spaceで反転、1〜4で評価、Rで音声再生のショートカットが利用可能です。
          </div>
        </div>
      </div>
    </div>
  );
};
