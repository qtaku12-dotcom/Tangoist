import React, { useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  Volume2,
  Sliders,
  User as UserIcon,
  ChevronRight,
  ChevronsUpDown,
  ArrowLeft,
  Key,
  Check,
  Eye,
  EyeOff,
  X,
  LogOut,
  Layers,
  CircleHelp,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Bell,
  Plus,
} from 'lucide-react';
import type { AppSettings } from '../types';
import { signInWithGoogle, signOut } from '../services/supabase';
import {
  subscribePushNotification,
  unsubscribePushNotification,
} from '../services/pushService';
import { testGeminiConnection } from '../services/geminiClient';

interface SettingsTabProps {
  settings: AppSettings;
  user: User | null;
  onUpdateSettings: (settings: AppSettings) => void;
  onBack?: () => void;
}

type SubViewType =
  | 'menu'
  | 'tts'
  | 'fsrs'
  | 'llm'
  | 'notifications'
  | 'account'
  | 'about';

const MenuRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  rightText?: string;
  onClick: () => void;
}> = ({ icon, label, rightText, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full flex items-center justify-between px-5 py-4 hover:bg-slate-50 active:bg-slate-100 transition text-left"
  >
    <div className="flex items-center space-x-3.5 min-w-0 pr-2">
      {icon}
      <span className="text-[15px] font-medium text-slate-900 truncate">
        {label}
      </span>
    </div>
    <div className="flex items-center space-x-2 flex-shrink-0">
      {rightText && (
        <span className="text-xs font-medium text-slate-500 truncate max-w-[110px]">
          {rightText}
        </span>
      )}
      <ChevronRight className="w-4 h-4 text-slate-400 stroke-[2]" />
    </div>
  </button>
);

const SecretKeyInput: React.FC<{
  id?: string;
  value: string;
  placeholder: string;
  visible: boolean;
  onToggleVisible: () => void;
  onChange: (val: string) => void;
  onClear: () => void;
}> = ({
  id,
  value,
  placeholder,
  visible,
  onToggleVisible,
  onChange,
  onClear,
}) => (
  <div className="relative flex items-center">
    <input
      id={id}
      type={visible ? 'text' : 'password'}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-slate-800 rounded-2xl pl-4 pr-20 py-3 text-xs font-mono text-slate-900 placeholder-slate-400 outline-none transition"
    />
    <div className="absolute right-3 flex items-center space-x-1.5">
      {value && (
        <button
          type="button"
          onClick={onClear}
          className="p-1 text-slate-400 hover:text-rose-500 transition"
          title="キーを消去"
        >
          <X className="w-4 h-4" />
        </button>
      )}
      <button
        type="button"
        onClick={onToggleVisible}
        className="p-1 text-slate-400 hover:text-slate-700 transition"
        title={visible ? '隠す' : '表示'}
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  </div>
);

export const SettingsTab: React.FC<SettingsTabProps> = ({
  settings,
  user,
  onUpdateSettings,
  onBack,
}) => {
  const [subView, setSubView] = useState<SubViewType>('menu');
  const [showElevenKey, setShowElevenKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [saveToast, setSaveToast] = useState(false);
  const [llmTestStatus, setLlmTestStatus] = useState<
    'idle' | 'testing' | 'success' | 'error'
  >('idle');
  const [llmTestMessage, setLlmTestMessage] = useState('');
  const [newNotifyTime, setNewNotifyTime] = useState('12:00');
  const [pushLoading, setPushLoading] = useState(false);

  const showSaved = () => {
    setSaveToast(true);
    setTimeout(() => setSaveToast(false), 1200);
  };

  const handleSettingChange = (field: keyof AppSettings, value: any) => {
    onUpdateSettings({ ...settings, [field]: value });
  };

  const handleTestGeminiKey = async () => {
    const apiKey = settings.geminiApiKey?.trim();
    if (!apiKey) {
      setLlmTestStatus('error');
      setLlmTestMessage('Gemini APIキーを入力してください');
      return;
    }

    setLlmTestStatus('testing');
    setLlmTestMessage('');
    try {
      await testGeminiConnection(apiKey);
      setLlmTestStatus('success');
      setLlmTestMessage('接続成功：Gemini API が利用可能です');
    } catch (err: any) {
      setLlmTestStatus('error');
      setLlmTestMessage(err?.message || '接続に失敗しました');
    }
  };

  const configuredTtsCount =
    (settings.geminiApiKey?.trim() ? 1 : 0) +
    (settings.elevenlabsApiKey?.trim() ? 1 : 0);

  const renderHeader = (title: string, onArrowClick?: () => void) =>
    onArrowClick ? (
      <div className="relative flex items-center justify-center py-2 mb-4">
        <button
          type="button"
          onClick={onArrowClick}
          className="absolute left-0 p-2 -ml-2 rounded-xl text-slate-700 hover:bg-slate-200/60 active:bg-slate-200 transition"
          aria-label="戻る"
        >
          <ArrowLeft className="w-5 h-5 stroke-[2]" />
        </button>
        <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
          {title}
        </h2>
      </div>
    ) : (
      <div className="hidden md:block px-1 mb-5">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          {title}
        </h2>
      </div>
    );

  const iconCls = 'w-5 h-5 text-slate-700 stroke-[1.85] flex-shrink-0';

  const renderContent = () => {
    if (subView === 'menu') {
      return (
        <>
          {renderHeader('設定', onBack)}
          <div className="space-y-5">
            <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs overflow-hidden">
              <MenuRow
                icon={<UserIcon className={iconCls} />}
                label="アカウントを管理"
                rightText={
                  user ? user.user_metadata?.full_name || '連携中' : undefined
                }
                onClick={() => setSubView('account')}
              />
            </div>

            <div>
              <h3 className="px-2 mb-2 text-xs font-bold text-slate-500">設定</h3>
              <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs divide-y divide-slate-100 overflow-hidden">
                <MenuRow
                  icon={<Volume2 className={iconCls} />}
                  label="音声・TTS APIキー"
                  rightText={
                    configuredTtsCount > 0
                      ? `有効モデル ${configuredTtsCount}件`
                      : 'キー未設定'
                  }
                  onClick={() => setSubView('tts')}
                />

                <div className="relative w-full flex items-center justify-between px-5 py-4 hover:bg-slate-50 transition">
                  <div className="flex items-center space-x-3.5 min-w-0 pr-2">
                    <Layers className={iconCls} />
                    <span className="text-[15px] font-medium text-slate-900">
                      1日の新規上限
                    </span>
                  </div>
                  <div className="flex items-center space-x-1.5 text-slate-500 flex-shrink-0 pointer-events-none">
                    <span className="text-xs font-medium">
                      {settings.newCardsPerDay >= 9999 ||
                      settings.newCardsPerDay < 0
                        ? '無制限'
                        : settings.newCardsPerDay === 0
                        ? '復習のみ'
                        : `${settings.newCardsPerDay}枚`}
                    </span>
                    <ChevronsUpDown className="w-4 h-4 stroke-[1.85]" />
                  </div>
                  <select
                    aria-label="1日の新規上限"
                    value={
                      settings.newCardsPerDay >= 9999 ||
                      settings.newCardsPerDay < 0
                        ? 9999
                        : settings.newCardsPerDay
                    }
                    onChange={(e) =>
                      handleSettingChange(
                        'newCardsPerDay',
                        parseInt(e.target.value, 10)
                      )
                    }
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  >
                    <option value={0}>復習のみ</option>
                    <option value={10}>10枚</option>
                    <option value={20}>20枚</option>
                    <option value={30}>30枚</option>
                    <option value={50}>50枚</option>
                    <option value={9999}>無制限</option>
                  </select>
                </div>

                <MenuRow
                  icon={<Sliders className={iconCls} />}
                  label="学習プラン (FSRS)"
                  rightText={`${Math.round(settings.requestRetention * 100)}%`}
                  onClick={() => setSubView('fsrs')}
                />
                <MenuRow
                  icon={<Bell className={iconCls} />}
                  label="リマインド通知"
                  rightText={settings.notifyEnabled ? 'オン' : 'オフ'}
                  onClick={() => setSubView('notifications')}
                />
                <MenuRow
                  icon={<Key className={iconCls} />}
                  label="Gemini APIキー"
                  rightText={
                    settings.geminiApiKey?.trim() ? '設定済み' : '未設定'
                  }
                  onClick={() => setSubView('llm')}
                />
              </div>
            </div>

            <div>
              <h3 className="px-2 mb-2 text-xs font-bold text-slate-500">
                サポートを利用する
              </h3>
              <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs overflow-hidden">
                <MenuRow
                  icon={<CircleHelp className={iconCls} />}
                  label="ヘルプ・アプリ情報"
                  onClick={() => setSubView('about')}
                />
              </div>
            </div>
          </div>
        </>
      );
    }

    if (subView === 'tts') {
      return (
        <>
          {renderHeader('音声・TTS APIキー', () => setSubView('menu'))}
          <div className="space-y-5">
            <div>
              <h3 className="px-2 mb-2 text-xs font-bold text-slate-500">
                TTS モデル連携
              </h3>
              <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">
                      Gemini TTS (gemini-3.8-flash-lite-tts)
                    </span>
                    <span className="text-[11px] font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      {settings.geminiApiKey?.trim() ? '利用可能' : 'キー未設定'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-slate-500">
                      「Gemini APIキー」と共通のキーで動作します。
                    </p>
                    <button
                      type="button"
                      onClick={() => setSubView('llm')}
                      className="text-xs font-bold text-blue-600 hover:underline flex-shrink-0 ml-2"
                    >
                      キーを設定 →
                    </button>
                  </div>
                </div>

                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-bold text-slate-900">
                      ElevenLabs APIキー
                    </label>
                    <span className="text-[11px] font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                      {settings.elevenlabsApiKey?.trim() ? '設定済み' : '未設定'}
                    </span>
                  </div>
                  <SecretKeyInput
                    value={settings.elevenlabsApiKey || ''}
                    placeholder="xi-...（ElevenLabs APIキー）"
                    visible={showElevenKey}
                    onToggleVisible={() => setShowElevenKey((v) => !v)}
                    onChange={(val) =>
                      handleSettingChange('elevenlabsApiKey', val.trim())
                    }
                    onClear={() => {
                      handleSettingChange('elevenlabsApiKey', '');
                      showSaved();
                    }}
                  />
                </div>
              </div>
            </div>

            <div>
              <h3 className="px-2 mb-2 text-xs font-bold text-slate-500">
                再生オプション
              </h3>
              <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-4">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <span className="text-[15px] font-medium text-slate-900 block">
                      カード表示時の自動発音
                    </span>
                    <span className="text-xs text-slate-500">
                      カードめくり時に自動で読み上げます
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.autoPlayTTS}
                    onChange={(e) =>
                      handleSettingChange('autoPlayTTS', e.target.checked)
                    }
                    className="w-4 h-4 rounded accent-slate-900 cursor-pointer"
                  />
                </label>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-[15px] font-medium text-slate-900">
                    再生速度:{' '}
                    <span className="font-mono text-slate-600">
                      {settings.speechRate}x
                    </span>
                  </span>
                  <input
                    type="range"
                    min="0.75"
                    max="1.5"
                    step="0.05"
                    value={settings.speechRate}
                    onChange={(e) =>
                      handleSettingChange(
                        'speechRate',
                        parseFloat(e.target.value)
                      )
                    }
                    className="w-32 accent-slate-900 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </div>
        </>
      );
    }

    if (subView === 'fsrs') {
      return (
        <>
          {renderHeader('学習プラン (FSRS)', () => setSubView('menu'))}
          <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-6">
            <div className="space-y-2.5">
              <div className="flex justify-between items-center">
                <div>
                  <label className="text-[15px] font-medium text-slate-900 block">
                    目標記憶定着率
                  </label>
                  <span className="text-xs text-slate-500">
                    FSRSアルゴリズムの復習間隔を調整
                  </span>
                </div>
                <span className="text-xs font-bold font-mono text-slate-800 bg-slate-100 px-2.5 py-1 rounded-full">
                  {Math.round(settings.requestRetention * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.80"
                max="0.95"
                step="0.01"
                value={settings.requestRetention}
                onChange={(e) =>
                  handleSettingChange(
                    'requestRetention',
                    parseFloat(e.target.value)
                  )
                }
                className="w-full accent-slate-900 cursor-pointer"
              />
            </div>
          </div>
        </>
      );
    }

    if (subView === 'notifications') {
      const handleTogglePush = async (enabled: boolean) => {
        if (!user) {
          alert(
            '通知機能を利用するには「アカウントを管理」からGoogleログインしてください。'
          );
          return;
        }
        setPushLoading(true);
        try {
          if (enabled) {
            await subscribePushNotification(user.id);
          } else {
            await unsubscribePushNotification(user.id);
          }
          handleSettingChange('notifyEnabled', enabled);
          showSaved();
        } catch (err: any) {
          alert(err?.message || '通知設定に失敗しました');
        } finally {
          setPushLoading(false);
        }
      };

      const handleAddTime = () => {
        if (!newNotifyTime) return;
        const current = settings.notifyTimes || [];
        if (!current.includes(newNotifyTime)) {
          handleSettingChange(
            'notifyTimes',
            [...current, newNotifyTime].sort()
          );
        }
      };

      const handleRemoveTime = (target: string) => {
        handleSettingChange(
          'notifyTimes',
          (settings.notifyTimes || []).filter((t) => t !== target)
        );
      };

      return (
        <>
          {renderHeader('リマインド通知', () => setSubView('menu'))}
          <div className="space-y-5">
            <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-4">
              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <span className="text-[15px] font-bold text-slate-900 block">
                    スマホへ通知を送る
                  </span>
                  <span className="text-xs text-slate-500">
                    1つの通知カードに復習枚数を集約して表示します
                  </span>
                </div>
                {pushLoading ? (
                  <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
                ) : (
                  <input
                    type="checkbox"
                    checked={Boolean(settings.notifyEnabled)}
                    onChange={(e) => handleTogglePush(e.target.checked)}
                    className="w-4 h-4 rounded accent-slate-900 cursor-pointer"
                  />
                )}
              </label>
            </div>

            {settings.notifyEnabled && (
              <>
                <div>
                  <h3 className="px-2 mb-2 text-xs font-bold text-slate-500">
                    FSRSカードの溜まり具合に応じた更新
                  </h3>
                  <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-4">
                    <label className="flex items-center justify-between cursor-pointer">
                      <div className="pr-3">
                        <span className="text-[15px] font-medium text-slate-900 block">
                          溜まるたびに件数を自動更新
                        </span>
                        <span className="text-xs text-slate-500">
                          通知を増やさず、既存の通知の枚数だけを静かに更新します
                        </span>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(settings.notifyAutoAccumulate)}
                        onChange={(e) =>
                          handleSettingChange(
                            'notifyAutoAccumulate',
                            e.target.checked
                          )
                        }
                        className="w-4 h-4 rounded accent-slate-900 cursor-pointer flex-shrink-0"
                      />
                    </label>

                    <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                      <div className="pr-3">
                        <span className="text-[15px] font-medium text-slate-900 block">
                          通知し始める枚数
                        </span>
                        <span className="text-xs text-slate-500">
                          復習待ちがこの枚数以上になったら通知
                        </span>
                      </div>
                      <select
                        value={settings.notifyMinDueCards ?? 5}
                        onChange={(e) =>
                          handleSettingChange(
                            'notifyMinDueCards',
                            Number(e.target.value)
                          )
                        }
                        className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 flex-shrink-0"
                      >
                        {[1, 5, 10, 20, 30].map((n) => (
                          <option key={n} value={n}>
                            {n}枚以上
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="px-2 mb-2 text-xs font-bold text-slate-500">
                    指定時刻と1日の回数上限
                  </h3>
                  <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-[15px] font-medium text-slate-900 pr-3">
                        1日の定時通知の最大回数
                      </span>
                      <select
                        value={settings.notifyMaxPerDay ?? 3}
                        onChange={(e) =>
                          handleSettingChange(
                            'notifyMaxPerDay',
                            Number(e.target.value)
                          )
                        }
                        className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 flex-shrink-0"
                      >
                        <option value={1}>1日 1回まで</option>
                        <option value={2}>1日 2回まで</option>
                        <option value={3}>1日 3回まで</option>
                        <option value={5}>1日 5回まで</option>
                        <option value={99}>制限なし</option>
                      </select>
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-3">
                      <span className="text-xs font-bold text-slate-600 block">
                        リマインドする時刻
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {(settings.notifyTimes || []).map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center space-x-1.5 bg-slate-100 text-slate-800 px-3 py-1.5 rounded-xl text-xs font-mono font-bold"
                          >
                            <span>{t}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveTime(t)}
                              className="text-slate-400 hover:text-rose-500 transition"
                              aria-label={`${t} を削除`}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </span>
                        ))}
                      </div>

                      <div className="flex items-center space-x-2 pt-1">
                        <input
                          type="time"
                          value={newNotifyTime}
                          onChange={(e) => setNewNotifyTime(e.target.value)}
                          className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={handleAddTime}
                          className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center space-x-1 transition active:scale-95"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>時刻を追加</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </>
      );
    }

    if (subView === 'llm') {
      return (
        <>
          {renderHeader('Gemini APIキー', () => setSubView('menu'))}
          <div className="space-y-5">
            <div>
              <h3 className="px-2 mb-2 text-xs font-bold text-slate-500">
                ストーリー生成・ライティング・Gemini TTS 共通エンジン
              </h3>
              <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-3">
                    <Key className={iconCls} />
                    <label
                      htmlFor="gemini-api-key-input"
                      className="text-[15px] font-medium text-slate-900"
                    >
                      Gemini APIキー
                    </label>
                  </div>
                  <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-full">
                    Gemini
                  </span>
                </div>

                <SecretKeyInput
                  id="gemini-api-key-input"
                  value={settings.geminiApiKey || ''}
                  placeholder="AIzaSy...（Google AI StudioのAPIキー）"
                  visible={showGeminiKey}
                  onToggleVisible={() => setShowGeminiKey((v) => !v)}
                  onChange={(val) => {
                    setLlmTestStatus('idle');
                    onUpdateSettings({
                      ...settings,
                      llmProvider: 'gemini',
                      geminiApiKey: val,
                    });
                  }}
                  onClear={() => {
                    setLlmTestStatus('idle');
                    setLlmTestMessage('');
                    onUpdateSettings({ ...settings, geminiApiKey: '' });
                    showSaved();
                  }}
                />

                <div className="flex items-center justify-between pt-1">
                  <a
                    href="https://aistudio.google.com/apikey"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-bold text-blue-600 hover:underline"
                  >
                    Google AI Studio でキーを取得 ↗
                  </a>

                  <button
                    type="button"
                    onClick={handleTestGeminiKey}
                    disabled={llmTestStatus === 'testing'}
                    className="px-4 py-2 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold flex items-center space-x-1.5 transition active:scale-95"
                  >
                    {llmTestStatus === 'testing' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>確認中...</span>
                      </>
                    ) : (
                      <span>接続テスト</span>
                    )}
                  </button>
                </div>

                {llmTestStatus !== 'idle' && llmTestMessage && (
                  <div
                    className={`flex items-center space-x-1.5 text-xs font-medium px-3.5 py-2.5 rounded-2xl ${
                      llmTestStatus === 'success'
                        ? 'bg-emerald-50 text-emerald-700'
                        : llmTestStatus === 'error'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-slate-50 text-slate-600'
                    }`}
                  >
                    {llmTestStatus === 'success' && (
                      <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    )}
                    {llmTestStatus === 'error' && (
                      <AlertCircle className="w-4 h-4 flex-shrink-0" />
                    )}
                    <span>{llmTestMessage}</span>
                  </div>
                )}

                <p className="text-xs text-slate-500 leading-relaxed pt-1 border-t border-slate-100">
                  ストーリー生成・ライティング添削・Gemini TTS音声合成に使用します。APIキーはこの端末のブラウザ内にのみ保存され、クラウドには送信されません。
                </p>
              </div>
            </div>
          </div>
        </>
      );
    }

    if (subView === 'account') {
      return (
        <>
          {renderHeader('アカウントを管理', () => setSubView('menu'))}
          <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-4">
            {user ? (
              <div className="space-y-4">
                <div className="flex items-center space-x-3.5">
                  {user.user_metadata?.avatar_url ? (
                    <img
                      src={user.user_metadata.avatar_url}
                      alt="Avatar"
                      className="w-12 h-12 rounded-full object-cover border border-slate-200"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-800 flex items-center justify-center font-bold text-base">
                      {user.email?.charAt(0).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-[15px] font-bold text-slate-900 truncate">
                      {user.user_metadata?.full_name || 'ログイン中'}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {user.email}
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-500 leading-relaxed">
                  単語帳・カードデータおよび学習履歴はSupabaseクラウドにリアルタイム同期されています。
                </p>

                <button
                  onClick={signOut}
                  className="w-full py-3 px-4 rounded-2xl bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-rose-600 text-xs font-bold flex items-center justify-center space-x-2 transition active:scale-[0.99]"
                >
                  <LogOut className="w-4 h-4 stroke-[1.85]" />
                  <span>ログアウトする</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-slate-500 leading-relaxed">
                  Googleアカウントでログインすると、スマホとPC間で単語帳や進捗データを自動同期できます。
                </p>
                <button
                  onClick={signInWithGoogle}
                  className="w-full py-3 px-4 rounded-2xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 font-bold text-xs flex items-center justify-center space-x-2.5 transition active:scale-[0.99]"
                >
                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                    />
                  </svg>
                  <span>Google アカウントでログイン</span>
                </button>
              </div>
            )}
          </div>
        </>
      );
    }

    return (
      <>
        {renderHeader('ヘルプ・アプリ情報', () => setSubView('menu'))}
        <div className="space-y-5">
          <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs p-5 space-y-2.5">
            <div>
              <h4 className="text-[15px] font-bold text-slate-900">Tangoist</h4>
              <p className="text-xs text-slate-500 mt-0.5">
                Anki FSRS × Quizlet風UI
              </p>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              最新の記憶定着アルゴリズム FSRS (Free Spaced Repetition Scheduler) と、直感的な3Dカードスワイプ操作を融合した英単語学習アプリケーションです。
            </p>
          </div>

          <div className="bg-white border border-slate-200/80 rounded-3xl shadow-2xs divide-y divide-slate-100 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4">
              <span className="text-[15px] font-medium text-slate-900">
                バージョン
              </span>
              <span className="text-sm font-mono text-slate-500">1.0.0</span>
            </div>
            <div className="flex items-center justify-between px-5 py-4">
              <span className="text-[15px] font-medium text-slate-900">
                FSRS エンジン
              </span>
              <span className="text-sm font-mono text-slate-500">v6.0</span>
            </div>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="pb-20 pt-1">
      {saveToast && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-1.5 rounded-full shadow-lg flex items-center space-x-1.5">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span>設定を保存しました</span>
        </div>
      )}
      {renderContent()}
    </div>
  );
};
