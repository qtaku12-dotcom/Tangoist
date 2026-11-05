import React, { useState } from 'react';
import {
  Volume2,
  Trash2,
  Plus,
  FileText,
  X,
  Folder,
  ChevronDown,
  Check,
} from 'lucide-react';
import type { Deck, AppSettings, TTSProvider } from '../types';
import { playTTS } from '../services/ttsService';

export interface CardRow {
  id: string;
  term: string;
  definition: string;
}

interface AddModalProps {
  decks: Deck[];
  settings: AppSettings;
  defaultDeckId?: string;
  onCreateSet: (
    deckInfo: { name: string; description: string; existingDeckId?: string },
    cards: { term: string; definition: string }[],
    autoStudy?: boolean
  ) => void;
  onUpdateSettings?: (settings: AppSettings) => void;
  onCancel?: () => void;
}

export const AddModal: React.FC<AddModalProps> = ({
  decks,
  settings,
  defaultDeckId,
  onCreateSet,
  onUpdateSettings,
}) => {
  const [useExistingDeck, setUseExistingDeck] = useState(false);
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    defaultDeckId || (decks.length > 0 ? decks[0].id : '')
  );

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  const [cardRows, setCardRows] = useState<CardRow[]>([
    { id: '1', term: '', definition: '' },
    { id: '2', term: '', definition: '' },
    { id: '3', term: '', definition: '' },
    { id: '4', term: '', definition: '' },
    { id: '5', term: '', definition: '' },
  ]);

  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [playingId, setPlayingId] = useState<string | null>(null);

  // 音声メニューの開閉
  const [showTtsMenu, setShowTtsMenu] = useState(false);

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

  const handleRowChange = (id: string, field: 'term' | 'definition', value: string) => {
    setCardRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleTestAudio = async (text: string, id: string) => {
    if (!text.trim()) return;
    setPlayingId(id);
    try {
      await playTTS(text.trim(), settings);
    } finally {
      setPlayingId(null);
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
      alert('有効なデータが見つかりませんでした。「単語 [タブまたはカンマ] 意味」の形式で入力してください。');
      return;
    }

    const nonEmptyExisting = cardRows.filter((r) => r.term.trim() || r.definition.trim());
    setCardRows([...nonEmptyExisting, ...newRows]);
    setImportText('');
    setShowImportModal(false);
  };

  const handleSave = (autoStudy = false) => {
    const validCards = cardRows
      .filter((r) => r.term.trim() && r.definition.trim())
      .map((r) => ({ term: r.term.trim(), definition: r.definition.trim() }));

    if (validCards.length === 0) {
      alert('少なくとも1枚、単語と意味の両方を入力してください。');
      return;
    }

    if (!useExistingDeck && !title.trim()) {
      alert('学習セットのタイトルを入力してください。');
      return;
    }

    onCreateSet(
      {
        name: title.trim(),
        description: description.trim(),
        existingDeckId: useExistingDeck ? selectedDeckId : undefined,
      },
      validCards,
      autoStudy
    );
  };

  // ボタン上に常時表示する現在の設定モデル名
  const getCurrentVoiceLabel = () => {
    switch (settings.ttsProvider) {
      case 'web-speech':
        return '端末標準 (無料)';
      case 'openai':
        return `OpenAI (${settings.openaiVoice || 'alloy'})`;
      case 'elevenlabs':
        return 'ElevenLabs';
      case 'google-cloud':
        return 'Google Cloud';
      default:
        return '端末標準';
    }
  };

  // メニュー内の各プロバイダー表示名
  const getProviderLabel = (provider: TTSProvider) => {
    switch (provider) {
      case 'web-speech':
        return '端末標準音声 (無料)';
      case 'openai':
        return `OpenAI TTS (${settings.openaiVoice || 'alloy'})`;
      case 'elevenlabs':
        return 'ElevenLabs';
      case 'google-cloud':
        return 'Google Cloud';
      default:
        return '音声設定';
    }
  };

  const validCardCount = cardRows.filter((r) => r.term.trim() && r.definition.trim()).length;

  return (
    <div className="space-y-6 pb-28 pt-1 max-w-3xl mx-auto">
      {/* 1. 最上部ヘッダー */}
      <div className="pb-2 border-b border-slate-200">
        <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
          新しい学習セットを作成する
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          入力済み: <span className="font-bold text-slate-900 font-mono">{validCardCount}</span> 枚のカード
        </p>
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
                  !useExistingDeck ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                }`}
              >
                新規セット
              </button>
              <button
                type="button"
                onClick={() => setUseExistingDeck(true)}
                className={`px-3 py-1 rounded-md transition-all ${
                  useExistingDeck ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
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
                placeholder='タイトル（例: "TOEIC 800+ 頻出単語" など）'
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

      {/* 3. ツールバー（常時モデル名が見える音声ボタン） */}
      <div className="flex items-center justify-between px-1 relative">
        <div className="flex items-center space-x-2">
          {/* インポートボタン */}
          <button
            type="button"
            onClick={() => setShowImportModal(!showImportModal)}
            className="flex items-center space-x-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold shadow-xs transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0"
          >
            <FileText className="w-4 h-4 text-slate-500" />
            <span>＋ インポート</span>
          </button>

          {/* 音声モデル常時表示ボタン */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowTtsMenu(!showTtsMenu)}
              className="flex items-center space-x-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold shadow-xs transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0"
              title="発音モデルを切り替え"
            >
              <Volume2 className="w-4 h-4 text-slate-600 flex-shrink-0" />
              <span className="text-slate-400 font-normal">音声:</span>
              <span className="text-slate-900 font-bold">{getCurrentVoiceLabel()}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 flex-shrink-0 ml-0.5" />
            </button>

            {/* 音声選択メニューポップオーバー */}
            {showTtsMenu && (
              <div className="absolute left-0 top-full mt-2 w-60 bg-white border border-slate-200 rounded-2xl shadow-xl p-1.5 z-30 animate-fade-in">
                <div className="px-2.5 py-1.5 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  発音モデルの選択
                </div>
                {(['web-speech', 'openai', 'elevenlabs', 'google-cloud'] as TTSProvider[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      if (onUpdateSettings) {
                        onUpdateSettings({ ...settings, ttsProvider: p });
                      }
                      setShowTtsMenu(false);
                    }}
                    className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs transition ${
                      settings.ttsProvider === p
                        ? 'bg-slate-900 text-white font-bold'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{getProviderLabel(p)}</span>
                    {settings.ttsProvider === p && <Check className="w-3.5 h-3.5" />}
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
              setCardRows([
                { id: '1', term: '', definition: '' },
                { id: '2', term: '', definition: '' },
                { id: '3', term: '', definition: '' },
              ]);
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
            1行に1単語。「単語 [タブまたはカンマ] 意味」の形式で貼り付けてください。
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

      {/* 4. 単語カード行リスト */}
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
              <div className="flex items-center space-x-1">
                {row.term.trim() && (
                  <button
                    type="button"
                    onClick={() => handleTestAudio(row.term, row.id)}
                    className={`p-1.5 rounded-lg text-slate-400 hover:text-slate-800 transition ${
                      playingId === row.id ? 'text-slate-900 bg-slate-100' : ''
                    }`}
                    title="発音を試聴"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDeleteRow(row.id)}
                  className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition"
                  title="このカードを削除"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <input
                  type="text"
                  placeholder="用語を入力"
                  value={row.term}
                  onChange={(e) => handleRowChange(row.id, 'term', e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-slate-800 transition"
                />
                <span className="block text-[10px] uppercase font-bold text-slate-400 mt-1 pl-1">
                  用語
                </span>
              </div>

              <div>
                <input
                  type="text"
                  placeholder="定義を入力"
                  value={row.definition}
                  onChange={(e) => handleRowChange(row.id, 'definition', e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-slate-800 transition"
                />
                <span className="block text-[10px] uppercase font-bold text-slate-400 mt-1 pl-1">
                  定義
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* 5. カード追加ボタン */}
      <button
        type="button"
        onClick={handleAddRow}
        className="w-full py-4 rounded-2xl bg-white hover:bg-slate-50 border-2 border-dashed border-slate-300 hover:border-slate-400 text-slate-800 font-bold text-sm flex items-center justify-center space-x-2 shadow-xs transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 active:scale-98"
      >
        <Plus className="w-5 h-5 stroke-[2.5]" />
        <span>カードを追加する</span>
      </button>

      {/* 6. 最下部アクションボタン */}
      <div className="flex items-center justify-end space-x-3 pt-2">
        <button
          type="button"
          onClick={() => handleSave(false)}
          className="px-5 py-3 rounded-xl border border-slate-300 hover:bg-slate-100 text-slate-800 font-bold text-xs shadow-xs transition-all active:scale-95"
        >
          作成する
        </button>
        <button
          type="button"
          onClick={() => handleSave(true)}
          className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs shadow-md shadow-slate-900/20 hover:-translate-y-0.5 transition-all active:translate-y-0 active:scale-95"
        >
          作成して利用する
        </button>
      </div>
    </div>
  );
};


