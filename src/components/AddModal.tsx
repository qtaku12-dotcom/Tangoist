import React, { useState } from 'react';
import {
  FolderPlus,
  PlusCircle,
  FileSpreadsheet,
  Volume2,
  Check,
  AlertCircle,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { Deck, Flashcard, AppSettings } from '../types';
import { createNewFSRSCard } from '../services/fsrsService';
import { playTTS } from '../services/ttsService';

interface AddModalProps {
  decks: Deck[];
  settings: AppSettings;
  defaultDeckId?: string;
  onAddCard: (card: Omit<Flashcard, 'id' | 'createdAt'>) => void;
  onAddCardsBatch: (cards: Omit<Flashcard, 'id' | 'createdAt'>[]) => void;
  onCreateDeck: (name: string, description: string) => void;
  onOpenSettings: () => void;
}

type AddTab = 'single-card' | 'batch-import' | 'new-folder';

export const AddModal: React.FC<AddModalProps> = ({
  decks,
  settings,
  defaultDeckId,
  onAddCard,
  onAddCardsBatch,
  onCreateDeck,
  onOpenSettings,
}) => {
  const [activeTab, setActiveTab] = useState<AddTab>('single-card');

  // Single card form state
  const [targetDeckId, setTargetDeckId] = useState<string>(
    defaultDeckId || (decks.length > 0 ? decks[0].id : '')
  );
  const [term, setTerm] = useState('');
  const [definition, setDefinition] = useState('');
  const [phonetic, setPhonetic] = useState('');
  const [keepAdding, setKeepAdding] = useState(true);
  const [singleSuccessMsg, setSingleSuccessMsg] = useState(false);
  const [isTestingAudio, setIsTestingAudio] = useState(false);

  // New deck form state
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckDesc, setNewDeckDesc] = useState('');
  const [deckSuccessMsg, setDeckSuccessMsg] = useState(false);

  // Batch import state
  const [batchText, setBatchText] = useState('');
  const [batchDeckId, setBatchDeckId] = useState<string>(
    defaultDeckId || (decks.length > 0 ? decks[0].id : '')
  );
  const [batchSuccessMsg, setBatchSuccessMsg] = useState<string | null>(null);

  // Test current term audio
  const handleTestAudio = async () => {
    if (!term.trim()) return;
    setIsTestingAudio(true);
    try {
      await playTTS(term.trim(), settings);
    } finally {
      setIsTestingAudio(false);
    }
  };

  // Submit Single Card
  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!term.trim() || !definition.trim() || !targetDeckId) return;

    onAddCard({
      deckId: targetDeckId,
      term: term.trim(),
      definition: definition.trim(),
      phonetic: phonetic.trim() ? phonetic.trim() : undefined,
      fsrs: createNewFSRSCard(),
    });

    setSingleSuccessMsg(true);
    setTimeout(() => setSingleSuccessMsg(false), 2000);

    if (keepAdding) {
      setTerm('');
      setDefinition('');
      setPhonetic('');
    }
  };

  // Submit New Deck
  const handleDeckSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDeckName.trim()) return;

    onCreateDeck(newDeckName.trim(), newDeckDesc.trim());
    setNewDeckName('');
    setNewDeckDesc('');
    setDeckSuccessMsg(true);
    setTimeout(() => {
      setDeckSuccessMsg(false);
      setActiveTab('single-card');
    }, 1200);
  };

  // Submit Batch Import
  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchText.trim() || !batchDeckId) return;

    const lines = batchText.split('\n');
    const newCards: Omit<Flashcard, 'id' | 'createdAt'>[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      // Detect separator: Tab, Comma, or Colon
      let parts: string[] = [];
      if (trimmed.includes('\t')) {
        parts = trimmed.split('\t');
      } else if (trimmed.includes(',')) {
        parts = trimmed.split(',');
      } else if (trimmed.includes(' - ')) {
        parts = trimmed.split(' - ');
      } else if (trimmed.includes(':')) {
        parts = trimmed.split(':');
      }

      if (parts.length >= 2) {
        const cardTerm = parts[0].trim();
        const cardDef = parts.slice(1).join(' ').trim();
        if (cardTerm && cardDef) {
          newCards.push({
            deckId: batchDeckId,
            term: cardTerm,
            definition: cardDef,
            fsrs: createNewFSRSCard(),
          });
        }
      }
    }

    if (newCards.length === 0) {
      alert('有効な単語データが見つかりませんでした。「単語 [タブまたはカンマ] 意味」の形式で入力してください。');
      return;
    }

    onAddCardsBatch(newCards);
    setBatchText('');
    setBatchSuccessMsg(`${newCards.length}枚のカードを追加しました！`);
    setTimeout(() => setBatchSuccessMsg(null), 3000);
  };

  return (
    <div className="space-y-4 pb-24 pt-2">
      {/* Title */}
      <div>
        <h2 className="text-xl font-bold text-white tracking-tight">コンテンツ追加・作成</h2>
        <p className="text-xs text-slate-400">カードの追加、フォルダ作成、一括インポート</p>
      </div>

      {/* Tabs */}
      <div className="flex bg-slate-900 border border-slate-800 rounded-xl p-1 text-xs">
        <button
          onClick={() => setActiveTab('single-card')}
          className={`flex-1 py-2 rounded-lg font-medium transition ${
            activeTab === 'single-card'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          カード追加
        </button>
        <button
          onClick={() => setActiveTab('batch-import')}
          className={`flex-1 py-2 rounded-lg font-medium transition ${
            activeTab === 'batch-import'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          一括インポート
        </button>
        <button
          onClick={() => setActiveTab('new-folder')}
          className={`flex-1 py-2 rounded-lg font-medium transition ${
            activeTab === 'new-folder'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-white'
          }`}
        >
          フォルダ作成
        </button>
      </div>

      {/* 1. Single Card Form */}
      {activeTab === 'single-card' && (
        <form onSubmit={handleSingleSubmit} className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
            {/* Target Deck Select */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                追加先のフォルダ
              </label>
              {decks.length === 0 ? (
                <div className="text-xs text-amber-400">
                  フォルダがありません。先にフォルダを作成してください。
                </div>
              ) : (
                <select
                  value={targetDeckId}
                  onChange={(e) => setTargetDeckId(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-indigo-500"
                >
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Term Input */}
            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  英単語・用語 (Term) <span className="text-rose-400">*</span>
                </label>
                {term.trim() && (
                  <button
                    type="button"
                    onClick={handleTestAudio}
                    className="flex items-center space-x-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>発音を試聴</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                placeholder="例: ubiquitous"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Phonetic Input (Optional) */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                発音記号 (任意)
              </label>
              <input
                type="text"
                placeholder="例: /juːˈbɪkwɪtəs/"
                value={phonetic}
                onChange={(e) => setPhonetic(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs font-mono text-indigo-300 placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Definition Input */}
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                定義・意味 (Definition) <span className="text-rose-400">*</span>
              </label>
              <textarea
                placeholder="例: 至る所にある、同時にどこにでも存在する"
                value={definition}
                onChange={(e) => setDefinition(e.target.value)}
                rows={2}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            {/* Continuous Adding checkbox */}
            <label className="flex items-center space-x-2 text-xs text-slate-400 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={keepAdding}
                onChange={(e) => setKeepAdding(e.target.checked)}
                className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-800"
              />
              <span>追加後もフォームを維持して続けて入力する</span>
            </label>
          </div>

          {singleSuccessMsg && (
            <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs rounded-xl flex items-center space-x-2">
              <Check className="w-4 h-4" />
              <span>カードを追加しました！</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!term.trim() || !definition.trim()}
            className="w-full py-3 bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-600 hover:to-violet-700 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-lg shadow-indigo-600/30 transition-all active:scale-98"
          >
            カードを登録する
          </button>
        </form>
      )}

      {/* 2. Batch Import Form */}
      {activeTab === 'batch-import' && (
        <form onSubmit={handleBatchSubmit} className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                インポート先のフォルダ
              </label>
              <select
                value={batchDeckId}
                onChange={(e) => setBatchDeckId(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-indigo-500"
              >
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                テキスト一括入力 (Quizlet / TSV / CSV 形式)
              </label>
              <p className="text-[11px] text-slate-500 mb-2">
                1行に1単語。「単語 [タブまたはカンマ] 意味」の形式で貼り付けます。
              </p>
              <textarea
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                rows={8}
                placeholder={`apple\tりんご\nbanana\tバナナ\norange\tオレンジ`}
                className="w-full font-mono text-xs bg-slate-800 border border-slate-700 rounded-xl p-3 text-slate-200 placeholder-slate-600 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {batchSuccessMsg && (
            <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs rounded-xl flex items-center space-x-2">
              <Check className="w-4 h-4" />
              <span>{batchSuccessMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!batchText.trim()}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-md transition-all active:scale-98"
          >
            一括インポートを実行
          </button>
        </form>
      )}

      {/* 3. New Folder Form */}
      {activeTab === 'new-folder' && (
        <form onSubmit={handleDeckSubmit} className="space-y-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                フォルダ名 <span className="text-rose-400">*</span>
              </label>
              <input
                type="text"
                placeholder="例: TOEFL iBT 頻出語彙"
                value={newDeckName}
                onChange={(e) => setNewDeckName(e.target.value)}
                required
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                フォルダの説明 (任意)
              </label>
              <input
                type="text"
                placeholder="例: アカデミック分野でよく使われる英単語"
                value={newDeckDesc}
                onChange={(e) => setNewDeckDesc(e.target.value)}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {deckSuccessMsg && (
            <div className="p-3 bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs rounded-xl flex items-center space-x-2">
              <Check className="w-4 h-4" />
              <span>フォルダを作成しました！</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!newDeckName.trim()}
            className="w-full py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-md transition-all active:scale-98"
          >
            フォルダを作成する
          </button>
        </form>
      )}

      {/* TTS Settings Shortcut Banner */}
      <div className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
            <Volume2 className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-white">TTS音声・BYOK設定</h4>
            <p className="text-[11px] text-slate-400">
              OpenAI / ElevenLabs / Google等の有料高音質TTSや無料ブラウザ音声を設定
            </p>
          </div>
        </div>

        <button
          onClick={onOpenSettings}
          className="p-2 text-slate-400 hover:text-white bg-slate-800 rounded-xl transition"
          title="設定を開く"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
