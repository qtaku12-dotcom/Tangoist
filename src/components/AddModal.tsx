import React, { useState, useMemo } from 'react';
import {
  Volume2,
  VolumeX,
  Trash2,
  Plus,
  FileText,
  X,
  Folder,
  ChevronDown,
  Check,
  Sparkles,
  BookOpen,
  Loader2,
  AlertCircle,
  Settings,
} from 'lucide-react';
import type {
  Deck,
  Flashcard,
  AppSettings,
  TTSProvider,
  GeneratedStory,
  StoryLengthType,
  StoryModelType,
} from '../types';
import { playTTSPreview, getOrUploadStoryAudio } from '../services/ttsService';
import { generateStoryFromCards } from '../services/storyService';
import { FlashcardIcon } from './icons/FlashcardIcon';

export interface CardRow {
  id: string;
  term: string;
  definition: string;
}

type TTSMode = 'front' | 'back' | 'both' | 'none';
type CreateSubTab = 'flashcard' | 'story';

interface AddModalProps {
  decks: Deck[];
  cards: Flashcard[];
  settings: AppSettings;
  defaultDeckId?: string;
  initialSubTab?: CreateSubTab;
  onCreateSet: (
    deckInfo: { name: string; description: string; existingDeckId?: string },
    cards: { term: string; definition: string }[],
    ttsProvider: TTSProvider,
    autoStudy?: boolean
  ) => void;
  onStoryCreated: (story: GeneratedStory) => void;
  onUpdateSettings?: (settings: AppSettings) => void;
  onNavigateToSettings: () => void;
}

export const AddModal: React.FC<AddModalProps> = ({
  decks,
  cards,
  settings,
  defaultDeckId,
  initialSubTab = 'flashcard',
  onCreateSet,
  onStoryCreated,
  onUpdateSettings,
  onNavigateToSettings,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<CreateSubTab>(initialSubTab);

  // ==========================================
  // フラッシュカード作成用ステート
  // ==========================================
  const [useExistingDeck, setUseExistingDeck] = useState(false);
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    defaultDeckId || (decks.length > 0 ? decks[0].id : '')
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [cardRows, setCardRows] = useState<CardRow[]>([
    { id: '1', term: '', definition: '' },
  ]);
  // このセット作成時のみ適用されるTTS（設定タブには連動しない＆作成後は上書き不可）
  const [cardTtsProvider, setCardTtsProvider] =
    useState<TTSProvider>('web-speech');

  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [showTtsMenu, setShowTtsMenu] = useState(false);
  const [showModeMenu, setShowModeMenu] = useState(false);

  // ==========================================
  // ストーリー生成用ステート
  // ==========================================
  const [storyDeckId, setStoryDeckId] = useState<string>('all');
  const [storyModel, setStoryModel] =
    useState<StoryModelType>('gemini-4-hydrogen');
  const [storyTtsProvider, setStoryTtsProvider] =
    useState<TTSProvider>('web-speech');
  const [storyLength, setStoryLength] = useState<StoryLengthType>('medium');
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [storyErrorMsg, setStoryErrorMsg] = useState<string | null>(null);

  const hasTtsKeyFor = (provider: TTSProvider): boolean => {
    if (provider === 'web-speech') return true;
    if (provider === 'elevenlabs') return Boolean(settings.elevenlabsApiKey?.trim());
    if (provider === 'google-cloud') return Boolean(settings.googleCloudApiKey?.trim());
    return false;
  };

  const getShortVoiceLabel = (provider: TTSProvider) => {
    switch (provider) {
      case 'web-speech':
        return '端末標準';
      case 'elevenlabs':
        return 'ElevenLabs';
      case 'google-cloud':
        return 'Google Cloud';
    }
  };

  const getProviderLabel = (provider: TTSProvider) => {
    switch (provider) {
      case 'web-speech':
        return '端末標準音声 (無料)';
      case 'elevenlabs':
        return `ElevenLabs${settings.elevenlabsApiKey?.trim() ? '' : ' [キー未設定]'}`;
      case 'google-cloud':
        return `Google Cloud${settings.googleCloudApiKey?.trim() ? '' : ' [キー未設定]'}`;
    }
  };

  // --- フラッシュカード操作 ---
  const handleAddRow = () => {
    setCardRows((prev) => [
      ...prev,
      { id: `${Date.now()}-${prev.length + 1}`, term: '', definition: '' },
    ]);
  };

  const handleDeleteRow = (id: string) => {
    if (cardRows.length <= 1) {
      setCardRows([{ id: '1', term: '', definition: '' }]);
      return;
    }
    setCardRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleRowChange = (
    id: string,
    field: 'term' | 'definition',
    value: string
  ) => {
    setCardRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleTestAudio = async (text: string, key: string) => {
    if (!text.trim()) return;
    if (!hasTtsKeyFor(cardTtsProvider)) {
      alert('選択した有料TTSのAPIキーが設定されていません。設定タブで登録してください。');
      return;
    }
    setPlayingKey(key);
    try {
      await playTTSPreview(text.trim(), cardTtsProvider, settings);
    } catch (err: any) {
      alert(err?.message || '試聴に失敗しました');
    } finally {
      setPlayingKey(null);
    }
  };

  const currentMode: TTSMode =
    settings.enableFrontTTS && settings.enableBackTTS
      ? 'both'
      : settings.enableFrontTTS
      ? 'front'
      : settings.enableBackTTS
      ? 'back'
      : 'none';

  const handleSelectMode = (mode: TTSMode) => {
    if (!onUpdateSettings) return;
    onUpdateSettings({
      ...settings,
      enableFrontTTS: mode === 'front' || mode === 'both',
      enableBackTTS: mode === 'back' || mode === 'both',
    });
    setShowModeMenu(false);
  };

  const getModeLabel = (mode: TTSMode) => {
    switch (mode) {
      case 'front':
        return '表のみ';
      case 'back':
        return '裏のみ';
      case 'both':
        return '両方';
      case 'none':
        return 'オフ';
    }
  };

  const handleApplyImport = () => {
    if (!importText.trim()) return;
    const lines = importText.split('\n');
    const newRows: CardRow[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      let parts: string[] = [];
      if (trimmed.includes('\t')) parts = trimmed.split('\t');
      else if (trimmed.includes(' - ')) parts = trimmed.split(' - ');
      else if (trimmed.includes(',')) parts = trimmed.split(',');
      else if (trimmed.includes(':')) parts = trimmed.split(':');

      if (parts.length >= 2) {
        newRows.push({
          id: `${Date.now()}-${Math.random()}`,
          term: parts[0].trim(),
          definition: parts.slice(1).join(' ').trim(),
        });
      }
    }

    if (newRows.length === 0) {
      alert(
        '有効なデータが見つかりませんでした。「表 [タブまたはカンマ] 裏」の形式で入力してください。'
      );
      return;
    }

    const nonEmptyExisting = cardRows.filter(
      (r) => r.term.trim() || r.definition.trim()
    );
    setCardRows([...nonEmptyExisting, ...newRows]);
    setImportText('');
    setShowImportModal(false);
  };

  const handleSaveCards = (autoStudy = false) => {
    const validCards = cardRows
      .filter((r) => r.term.trim() && r.definition.trim())
      .map((r) => ({ term: r.term.trim(), definition: r.definition.trim() }));

    if (validCards.length === 0) {
      alert('少なくとも1枚、表と裏の両方を入力してください。');
      return;
    }

    if (!useExistingDeck && !title.trim()) {
      alert('学習セットのタイトルを入力してください。');
      return;
    }

    if (!hasTtsKeyFor(cardTtsProvider)) {
      alert(
        `選択した発音モデル（${getShortVoiceLabel(
          cardTtsProvider
        )}）のAPIキーが設定されていません。設定タブでAPIキーを入力するか、端末標準音声を選択してください。`
      );
      return;
    }

    onCreateSet(
      {
        name: title.trim(),
        description: description.trim(),
        existingDeckId: useExistingDeck ? selectedDeckId : undefined,
      },
      validCards,
      cardTtsProvider,
      autoStudy
    );
  };

  // --- ストーリー生成操作 ---
  const targetStoryCards = useMemo(() => {
    if (storyDeckId === 'all') return cards;
    return cards.filter((c) => c.deckId === storyDeckId);
  }, [cards, storyDeckId]);

  const handleGenerateStory = async () => {
    setStoryErrorMsg(null);

    if (!settings.geminiApiKey?.trim()) {
      setStoryErrorMsg('設定画面で Gemini APIキーを登録してください。');
      return;
    }

    if (!hasTtsKeyFor(storyTtsProvider)) {
      setStoryErrorMsg('選択した発音モデルのAPIキーを設定画面で登録してください。');
      return;
    }

    setIsGeneratingStory(true);
    try {
      const generated = await generateStoryFromCards(
        targetStoryCards,
        storyModel,
        storyLength,
        storyTtsProvider,
        settings
      );

      let storyToSave: GeneratedStory = generated;
      if (storyTtsProvider !== 'web-speech') {
        const audioUrl = await getOrUploadStoryAudio(generated, settings);
        storyToSave = { ...generated, audioUrl };
      }

      onStoryCreated(storyToSave);
    } catch (err: any) {
      setStoryErrorMsg(err?.message || 'ストーリーの生成に失敗しました。');
    } finally {
      setIsGeneratingStory(false);
    }
  };

  const validCardCount = cardRows.filter(
    (r) => r.term.trim() && r.definition.trim()
  ).length;

  return (
    <div className="space-y-6 pb-28 pt-1 max-w-3xl mx-auto">
      {/* 1. タイトルヘッダー ＆ 機能切り替えセグメントタブ */}
      <div className="space-y-4 pb-2 border-b border-slate-200">
        <div className="hidden md:block">
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            新規追加
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            フラッシュカードの作成とストーリー生成を行えます（選択した音声モデルは作成後に上書きされません）
          </p>
        </div>

        {/* フラッシュカード / ストーリー 切替 */}
        <div className="grid grid-cols-2 gap-1.5 bg-slate-200/70 p-1.5 rounded-2xl">
          <button
            type="button"
            onClick={() => setActiveSubTab('flashcard')}
            className={`flex items-center justify-center space-x-2 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
              activeSubTab === 'flashcard'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <FlashcardIcon size={16} />
            <span>フラッシュカード作成</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('story')}
            className={`flex items-center justify-center space-x-2 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all ${
              activeSubTab === 'story'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            <span>ストーリー生成</span>
          </button>
        </div>
      </div>

      {activeSubTab === 'flashcard' ? (
        <>
          <div className="flex items-center justify-between px-1 -mt-2">
            <p className="text-xs text-slate-500">
              入力済み:{' '}
              <span className="font-bold text-slate-900 font-mono">
                {validCardCount}
              </span>{' '}
              枚のカード
            </p>
            <span className="text-[11px] text-slate-400">
              ※発音モデルは作成時に固定されます
            </span>
          </div>

          {/* 2. セット情報入力 */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
            {decks.length > 0 && (
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <span className="text-xs font-semibold text-slate-600">保存先</span>
                <div className="flex bg-slate-100 p-0.5 rounded-lg text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setUseExistingDeck(false)}
                    className={`px-3 py-1 rounded-md transition-all ${
                      !useExistingDeck
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    新規セット
                  </button>
                  <button
                    type="button"
                    onClick={() => setUseExistingDeck(true)}
                    className={`px-3 py-1 rounded-md transition-all ${
                      useExistingDeck
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-500'
                    }`}
                  >
                    既存フォルダ
                  </button>
                </div>
              </div>
            )}

            {useExistingDeck ? (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  追加先のフォルダを選択
                </label>
                <div className="relative">
                  <Folder className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <select
                    value={selectedDeckId}
                    onChange={(e) => setSelectedDeckId(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-3 text-sm text-slate-900 font-medium focus:outline-none focus:border-slate-800"
                  >
                    {decks.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.description || '説明なし'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div>
                  <input
                    type="text"
                    placeholder="タイトル"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-slate-50/70 border border-slate-200 focus:border-slate-800 rounded-xl px-4 py-3 text-base text-slate-900 placeholder-slate-400 font-bold outline-none transition-all"
                  />
                </div>
                <div>
                  <textarea
                    placeholder="説明を追加してください..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={2}
                    className="w-full bg-slate-50/70 border border-slate-200 focus:border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 outline-none transition-all resize-none"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 3. ツールバー */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 relative">
            <div className="flex flex-wrap items-center gap-2">
              {/* インポート */}
              <button
                type="button"
                onClick={() => setShowImportModal(!showImportModal)}
                className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold shadow-xs transition-all active:scale-95"
              >
                <FileText className="w-4 h-4 text-slate-500" />
                <span>＋ インポート</span>
              </button>

              {/* このカードセット専用の発音モデル選択 */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowTtsMenu(!showTtsMenu);
                    setShowModeMenu(false);
                  }}
                  className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold shadow-xs transition-all active:scale-95"
                >
                  <Volume2 className="w-4 h-4 text-slate-600 flex-shrink-0" />
                  <span className="text-slate-400 font-normal">モデル(固定):</span>
                  <span className="text-slate-900 font-bold">
                    {getShortVoiceLabel(cardTtsProvider)}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-0.5" />
                </button>

                {showTtsMenu && (
                  <div className="absolute left-0 top-full mt-2 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 z-30 animate-fade-in">
                    <div className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      作成するカードの発音モデル（後から変更不可）
                    </div>
                    {(
                      ['web-speech', 'elevenlabs', 'google-cloud'] as TTSProvider[]
                    ).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setCardTtsProvider(p);
                          setShowTtsMenu(false);
                        }}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
                          cardTtsProvider === p
                            ? 'bg-slate-900 text-white font-bold'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{getProviderLabel(p)}</span>
                        {cardTtsProvider === p && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 音声対象選択パネル */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setShowModeMenu(!showModeMenu);
                    setShowTtsMenu(false);
                  }}
                  className={`flex items-center space-x-1.5 px-3 py-2 rounded-xl border text-xs font-bold shadow-xs transition-all active:scale-95 bg-white hover:bg-slate-100 border-slate-200 ${
                    currentMode !== 'none' ? 'text-slate-900' : 'text-slate-400'
                  }`}
                >
                  {currentMode !== 'none' ? (
                    <Volume2 className="w-4 h-4 text-slate-600 flex-shrink-0" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  )}
                  <span className="text-slate-400 font-normal">発音:</span>
                  <span className="text-slate-900 font-bold">
                    {getModeLabel(currentMode)}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 ml-0.5" />
                </button>

                {showModeMenu && (
                  <div className="absolute left-0 top-full mt-2 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 z-30 animate-fade-in">
                    <div className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      音声の再生対象
                    </div>
                    {(
                      [
                        { mode: 'front', label: '表のみ' },
                        { mode: 'back', label: '裏のみ' },
                        { mode: 'both', label: '両方' },
                        { mode: 'none', label: 'オフ (音声なし)' },
                      ] as { mode: TTSMode; label: string }[]
                    ).map(({ mode, label }) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleSelectMode(mode)}
                        className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
                          currentMode === mode
                            ? 'bg-slate-900 text-white font-bold'
                            : 'text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <span>{label}</span>
                        {currentMode === mode && <Check className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (confirm('すべてのカード入力をリセットしますか？')) {
                  setCardRows([{ id: '1', term: '', definition: '' }]);
                }
              }}
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
              title="すべてのカード入力を消去"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {/* インポート展開エリア */}
          {showImportModal && (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm space-y-3 animate-fade-in">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">
                  テキストから一括インポート (Quizlet / TSV / CSV 形式)
                </span>
                <button
                  onClick={() => setShowImportModal(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-[11px] text-slate-500">
                1行に1単語。「表 [タブまたはカンマ] 裏」の形式で貼り付けてください。
              </p>
              <textarea
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                rows={5}
                placeholder={`apple\tりんご\nbanana\tバナナ\norange\tオレンジ`}
                className="w-full font-mono text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-slate-800"
              />
              <button
                type="button"
                onClick={handleApplyImport}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition"
              >
                リストにインポートして反映
              </button>
            </div>
          )}

          {/* 4. カード行リスト */}
          <div className="space-y-4">
            {cardRows.map((row, index) => (
              <div
                key={row.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm transition-all duration-200 hover:border-slate-300"
              >
                <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-100">
                  <span className="text-xs font-bold text-slate-400 font-mono">
                    {index + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteRow(row.id)}
                    className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                    title="このカードを削除"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1 pl-1">
                      <span className="text-[11px] font-bold text-slate-600">
                        表面
                      </span>
                      {settings.enableFrontTTS && row.term.trim() && (
                        <button
                          type="button"
                          onClick={() => handleTestAudio(row.term, `front-${row.id}`)}
                          className={`flex items-center space-x-1 text-[10px] font-semibold text-slate-500 hover:text-slate-900 ${
                            playingKey === `front-${row.id}`
                              ? 'text-slate-900 animate-pulse font-bold'
                              : ''
                          }`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>試聴</span>
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="表を入力"
                      value={row.term}
                      onChange={(e) =>
                        handleRowChange(row.id, 'term', e.target.value)
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-slate-800 transition"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1 pl-1">
                      <span className="text-[11px] font-bold text-slate-600">
                        裏面
                      </span>
                      {settings.enableBackTTS && row.definition.trim() && (
                        <button
                          type="button"
                          onClick={() =>
                            handleTestAudio(row.definition, `back-${row.id}`)
                          }
                          className={`flex items-center space-x-1 text-[10px] font-semibold text-slate-500 hover:text-slate-900 ${
                            playingKey === `back-${row.id}`
                              ? 'text-slate-900 animate-pulse font-bold'
                              : ''
                          }`}
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>試聴</span>
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="裏を入力"
                      value={row.definition}
                      onChange={(e) =>
                        handleRowChange(row.id, 'definition', e.target.value)
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-slate-800 transition"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 5. カード追加ボタン */}
          <button
            type="button"
            onClick={handleAddRow}
            className="w-full py-4 rounded-2xl bg-white hover:bg-slate-50 border-2 border-dashed border-slate-300 hover:border-slate-400 text-slate-800 font-bold text-sm flex items-center justify-center space-x-2 shadow-xs transition-all active:scale-98"
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
            <span>カードを追加する</span>
          </button>

          {/* 6. 最下部アクションボタン */}
          <div className="flex items-center justify-end space-x-3 pt-2">
            <button
              type="button"
              onClick={() => handleSaveCards(false)}
              className="px-5 py-3 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold text-xs shadow-xs transition-all active:scale-95"
            >
              作成する
            </button>
            <button
              type="button"
              onClick={() => handleSaveCards(true)}
              className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-md shadow-slate-900/20 transition-all active:scale-95"
            >
              作成して利用する
            </button>
          </div>
        </>
      ) : (
        /* ==========================================
           ストーリー生成パネル
           ========================================== */
        <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-5">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">
              登録単語から新しいストーリーを生成
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              選択した発音モデル（TTS）は生成されたストーリーに固定され、後から別のTTSで上書きされることはありません。
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                生成モデル (Gemini)
              </label>
              <select
                value={storyModel}
                onChange={(e) => setStoryModel(e.target.value as StoryModelType)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:border-slate-800"
              >
                <option value="gemini-3.5-flash-lite">
                  Gemini 3.5 Flash-Lite（最軽量・最速）
                </option>
                <option value="gemini-4-hydrogen">
                  Gemini 4 Hydrogen（軽量・標準）
                </option>
                <option value="gemini-4-neon">
                  Gemini 4 Neon（高性能・バランス）
                </option>
                <option value="gemini-4-carbon">
                  Gemini 4 Carbon（最上位・熟考）
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                発音モデル (TTS・作成時に固定)
              </label>
              <select
                value={storyTtsProvider}
                onChange={(e) => {
                  setStoryErrorMsg(null);
                  setStoryTtsProvider(e.target.value as TTSProvider);
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:border-slate-800"
              >
                <option value="web-speech">端末標準音声（無料・オフライン）</option>
                <option value="elevenlabs">
                  ElevenLabs (Flash v2.5)
                  {settings.elevenlabsApiKey?.trim() ? '' : ' [キー未設定]'}
                </option>
                <option value="google-cloud">
                  Google Cloud TTS (Journey)
                  {settings.googleCloudApiKey?.trim() ? '' : ' [キー未設定]'}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                使用する単語帳
              </label>
              <select
                value={storyDeckId}
                onChange={(e) => setStoryDeckId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 text-xs sm:text-sm font-bold text-slate-900 focus:outline-none focus:border-slate-800"
              >
                <option value="all">すべての単語帳 ({cards.length}語)</option>
                {decks.map((d) => {
                  const count = cards.filter((c) => c.deckId === d.id).length;
                  return (
                    <option key={d.id} value={d.id}>
                      {d.name} ({count}語)
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                長文の長さ
              </label>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {(
                  [
                    { key: 'short', label: '短め' },
                    { key: 'medium', label: '標準' },
                    { key: 'long', label: '長め' },
                  ] as { key: StoryLengthType; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setStoryLength(opt.key)}
                    className={`py-2 rounded-lg text-xs transition-all ${
                      storyLength === opt.key
                        ? 'bg-white text-slate-900 font-extrabold shadow-2xs'
                        : 'text-slate-600 font-semibold hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {storyErrorMsg && (
            <div className="flex items-start justify-between gap-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl px-3.5 py-3 text-xs">
              <div className="flex items-start space-x-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span>{storyErrorMsg}</span>
              </div>
              <button
                type="button"
                onClick={onNavigateToSettings}
                className="flex items-center space-x-1 font-bold text-rose-800 hover:underline flex-shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>設定へ</span>
              </button>
            </div>
          )}

          {cards.length === 0 && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5">
              単語がまだ登録されていません。先に「フラッシュカード作成」から単語を追加してください。
            </p>
          )}

          <button
            type="button"
            onClick={handleGenerateStory}
            disabled={isGeneratingStory || targetStoryCards.length === 0}
            className="w-full py-3.5 px-6 rounded-2xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-bold text-sm flex items-center justify-center space-x-2 shadow-md shadow-slate-900/15 transition active:scale-[0.99]"
          >
            {isGeneratingStory ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>ストーリーを生成中...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>ストーリーを生成して開く</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
