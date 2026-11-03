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
    <div className="space-y-6 pb-24 pt-2">
      <div>
        <h2 className="text-xl font-bold text-white tracking-tight">設定 (Settings)</h2>
        <p className="text-xs text-slate-400">TTS音声、クラウド同期（合言葉）、FSRS設定</p>
      </div>

      {saveToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-emerald-500 text-white text-xs font-semibold px-4 py-1.5 rounded-full shadow-lg flex items-center space-x-1 animate-fade-in">
          <Check className="w-3.5 h-3.5" />
          <span>設定を保存しました</span>
        </div>
      )}

      {/* 1. TTS Provider & BYOK Section */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center space-x-2.5 pb-2 border-b border-slate-800">
          <div className="p-2 rounded-xl bg-indigo-500/15 text-indigo-400">
            <Volume2 className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">TTS (音声合成) & BYOK設定</h3>
            <p className="text-[11px] text-slate-400">
              無料ブラウザ音声 または 各社APIキー（BYOK）での高音質TTSを選択
            </p>
          </div>
        </div>

        {/* Provider Radio Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div
            onClick={() => handleProviderChange('web-speech')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'web-speech'
                ? 'bg-indigo-600/15 border-indigo-500 text-white shadow-sm'
                : 'bg-slate-850/60 border-slate-800 text-slate-400 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-white">ブラウザ標準音声</span>
              <span className="text-[10px] bg-emerald-500/20 text-emerald-400 px-1.5 py-0.2 rounded font-semibold">
                無料・完全オフライン
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              APIキー不要。MacBookおよびAndroidの内蔵SpeechSynthesisで即座に自然な英語を発音します。
            </p>
          </div>

          <div
            onClick={() => handleProviderChange('openai')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'openai'
                ? 'bg-indigo-600/15 border-indigo-500 text-white shadow-sm'
                : 'bg-slate-855/60 border-slate-800 text-slate-400 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-white">OpenAI TTS (BYOK)</span>
              <span className="text-[10px] bg-indigo-500/20 text-indigo-300 px-1.5 py-0.2 rounded font-semibold">
                極上の自然な英語
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              OpenAIの最先端TTS-1モデル。alloy, nova, shimmerなど表現力豊かなネイティブ音声。
            </p>
          </div>

          <div
            onClick={() => handleProviderChange('elevenlabs')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'elevenlabs'
                ? 'bg-indigo-600/15 border-indigo-500 text-white shadow-sm'
                : 'bg-slate-850/60 border-slate-800 text-slate-400 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-white">ElevenLabs (BYOK)</span>
              <span className="text-[10px] bg-purple-500/20 text-purple-300 px-1.5 py-0.2 rounded font-semibold">
                超高品質AIボイス
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              世界的評価の高いElevenLabs音声。カスタムVoice IDを指定可能。
            </p>
          </div>

          <div
            onClick={() => handleProviderChange('google-cloud')}
            className={`p-3.5 rounded-xl border cursor-pointer transition-all ${
              settings.ttsProvider === 'google-cloud'
                ? 'bg-indigo-600/15 border-indigo-500 text-white shadow-sm'
                : 'bg-slate-850/60 border-slate-800 text-slate-400 hover:border-slate-700'
            }`}
          >
            <div className="flex items-center justify-between mb-1">
              <span className="font-bold text-xs text-white">Google Cloud TTS (BYOK)</span>
              <span className="text-[10px] bg-sky-500/20 text-sky-300 px-1.5 py-0.2 rounded font-semibold">
                高精度・安定
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Google Cloud Text-to-Speech APIキーで英語発音を利用。
            </p>
          </div>
        </div>

        {/* API Key inputs */}
        {settings.ttsProvider === 'openai' && (
          <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-semibold text-slate-300 flex items-center space-x-1.5">
                  <Key className="w-3.5 h-3.5 text-indigo-400" />
                  <span>OpenAI API Key (sk-...)</span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowKey(!showKey)}
                  className="text-slate-400 hover:text-slate-200 text-xs flex items-center space-x-1"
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
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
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
                        ? 'bg-indigo-600 text-white border-indigo-500 font-semibold'
                        : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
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
          <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                ElevenLabs API Key
              </label>
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="xi-api-key..."
                value={settings.elevenlabsApiKey}
                onChange={(e) => handleKeyChange('elevenlabsApiKey', e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Voice ID (任意、デフォルト: Rachel)
              </label>
              <input
                type="text"
                placeholder="21m00Tcm4TlvDq8ikWAM"
                value={settings.elevenlabsVoiceId}
                onChange={(e) => handleKeyChange('elevenlabsVoiceId', e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        )}

        {settings.ttsProvider === 'google-cloud' && (
          <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-3.5 space-y-3">
            <div>
              <label className="text-xs font-semibold text-slate-300 block mb-1">
                Google Cloud API Key
              </label>
              <input
                type={showKey ? 'text' : 'password'}
                placeholder="AIzaSy..."
                value={settings.googleCloudApiKey}
                onChange={(e) => handleKeyChange('googleCloudApiKey', e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>
        )}

        {/* Audio Test & Speed */}
        <div className="pt-2 border-t border-slate-800/80 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-300 block">
                再生速度: {settings.speechRate}x
              </span>
              <span className="text-[11px] text-slate-500">標準は1.0xです</span>
            </div>
            <input
              type="range"
              min="0.75"
              max="1.5"
              step="0.05"
              value={settings.speechRate}
              onChange={(e) => handleKeyChange('speechRate', parseFloat(e.target.value))}
              className="w-36 accent-indigo-500 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-semibold text-slate-300 block">カード表示時の自動発音</span>
              <span className="text-[11px] text-slate-500">カードが表示された瞬間に音声を再生</span>
            </div>
            <input
              type="checkbox"
              checked={settings.autoPlayTTS}
              onChange={(e) => handleKeyChange('autoPlayTTS', e.target.checked)}
              className="w-4 h-4 rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-800"
            />
          </div>

          <div className="pt-2">
            <button
              type="button"
              onClick={handleTestAudio}
              disabled={isTesting}
              className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold flex items-center justify-center space-x-2 transition"
            >
              <Volume2 className="w-4 h-4" />
              <span>現在の設定で発音テスト (単語: meticulous)</span>
            </button>
            {testResult && (
              <div className="mt-2 text-xs text-center p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                {testResult}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. クラウド同期 (合言葉) セクション */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center space-x-2 text-sm font-bold text-white">
          <span>☁️ クラウド同期（合言葉）</span>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed">
          PCとスマホに同じ合言葉を入力すると、単語・学習進度・生成した有料音声が自動共有されます。
        </p>
        <div>
          <label className="text-xs font-semibold text-slate-300 block mb-1">
            合言葉 (Sync Key)
          </label>
          <input
            type="text"
            placeholder="例: my-secret-tango-2026"
            value={settings.syncKey || ''}
            onChange={(e) => handleKeyChange('syncKey', e.target.value.trim())}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-indigo-500"
          />
        </div>
      </div>

      {/* 3. FSRS Settings */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center space-x-2.5 pb-2 border-b border-slate-800">
          <div className="p-2 rounded-xl bg-violet-500/15 text-violet-400">
            <Sliders className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-white">Anki FSRS アルゴリズム設定</h3>
            <p className="text-[11px] text-slate-400">間隔反復スケジューラーの目標記憶定着率を微調整</p>
          </div>
        </div>

        <div>
          <div className="flex justify-between items-center mb-1.5">
            <label className="text-xs font-semibold text-slate-300">
              目標定着率 (Request Retention): {Math.round(settings.requestRetention * 100)}%
            </label>
            <span className="text-[10px] text-indigo-400 font-mono">推奨: 90%</span>
          </div>
          <input
            type="range"
            min="0.80"
            max="0.95"
            step="0.01"
            value={settings.requestRetention}
            onChange={(e) => handleKeyChange('requestRetention', parseFloat(e.target.value))}
            className="w-full accent-indigo-500 cursor-pointer"
          />
        </div>
      </div>

      {/* 4. Cross-Platform Guide */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
        <div className="flex items-center space-x-2 text-sm font-bold text-white">
          <Smartphone className="w-4 h-4 text-emerald-400" />
          <Laptop className="w-4 h-4 text-indigo-400" />
          <span>MacBook & Android 両用ガイド</span>
        </div>
        <div className="space-y-2 text-xs">
          <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl">
            <span className="font-bold text-emerald-400 block mb-0.5">📱 Android:</span>
            Chromeで本ページを開き、メニュー（︙）から「ホーム画面に追加」をタップすると全画面起動できます。同じ合言葉を入力してください。
          </div>
          <div className="p-3 bg-slate-950/70 border border-slate-800 rounded-xl">
            <span className="font-bold text-indigo-400 block mb-0.5">💻 MacBook:</span>
            Spaceで反転、1〜4で評価、Rで音声再生のショートカットが利用可能です。
          </div>
        </div>
      </div>
    </div>
  );
};
