import React, { useState } from 'react';
import {
  Volume2,
  Check,
  Settings,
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

  const [targetDeckId, setTargetDeckId] = useState<string>(
    defaultDeckId || (decks.length > 0 ? decks[0].id : '')
  );
  const [term, setTerm] = useState('');
  const [definition, setDefinition] = useState('');
  const [keepAdding, setKeepAdding] = useState(true);
  const [singleSuccessMsg, setSingleSuccessMsg] = useState(false);
  const [isTestingAudio, setIsTestingAudio] = useState(false);

  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckDesc, setNewDeckDesc] = useState('');
  const [deckSuccessMsg, setDeckSuccessMsg] = useState(false);

  const [batchText, setBatchText] = useState('');
  const [batchDeckId, setBatchDeckId] = useState<string>(
    defaultDeckId || (decks.length > 0 ? decks[0].id : '')
  );
  const [batchSuccessMsg, setBatchSuccessMsg] = useState<string | null>(null);

  const handleTestAudio = async () => {
    if (!term.trim()) return;
    setIsTestingAudio(true);
    try {
      await playTTS(term.trim(), settings);
    } finally {
      setIsTestingAudio(false);
    }
  };

  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!term.trim() || !definition.trim() || !targetDeckId) return;

    onAddCard({
      deckId: targetDeckId,
      term: term.trim(),
      definition: definition.trim(),
      fsrs: createNewFSRSCard(),
    });

    setSingleSuccessMsg(true);
    setTimeout(() => setSingleSuccessMsg(false), 2000);

    if (keepAdding) {
      setTerm('');
      setDefinition('');
    }
  };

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

  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!batchText.trim() || !batchDeckId) return;

    const lines = batchText.split('\n');
    const newCards: Omit<Flashcard, 'id' | 'createdAt'>[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;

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
      <div>
        <h2 className="text-xl font-bold text-slate-900 tracking-tight">コンテンツ追加・作成</h2>
        <p className="text-xs text-slate-500">カードの追加、フォルダ作成、一括インポート</p>
      </div>

      {/* タブ切り替え */}
      <div className="flex bg-slate-200/70 p-1 rounded-xl text-xs font-medium">
        <button
          onClick={() => setActiveTab('single-card')}
          className={`flex-1 py-2 rounded-lg transition-all ${
            activeTab === 'single-card'
              ? 'bg-white text-emerald-700 font-bold shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          カード追加
        </button>
        <button
          onClick={() => setActiveTab('batch-import')}
          className={`flex-1 py-2 rounded-lg transition-all ${
            activeTab === 'batch-import'
              ? 'bg-white text-emerald-700 font-bold shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          一括インポート
        </button>
        <button
          onClick={() => setActiveTab('new-folder')}
          className={`flex-1 py-2 rounded-lg transition-all ${
            activeTab === 'new-folder'
              ? 'bg-white text-emerald-700 font-bold shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          フォルダ作成
        </button>
      </div>

      {/* 1. カード追加 */}
      {activeTab === 'single-card' && (
        <form onSubmit={handleSingleSubmit} className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4 shadow-sm">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                追加先のフォルダ
              </label>
              {decks.length === 0 ? (
                <div className="text-xs text-amber-600 font-medium">
                  フォルダがありません。先にフォルダを作成してください。
                </div>
              ) : (
                <select
                  value={targetDeckId}
                  onChange={(e) => setTargetDeckId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-500"
                >
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-xs font-bold text-slate-700">
                  英単語・用語 (Term) <span className="text-rose-500">*</span>
                </label>
                {term.trim() && (
                  <button
                    type="button"
                    onClick={handleTestAudio}
                    className="flex items-center space-x-1 text-[11px] text-emerald-600 hover:text-emerald-700 font-semibold"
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
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-500 font-medium"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                定義・意味 (Definition) <span className="text-rose-500">*</span>
              </label>
              <textarea
                placeholder="例: 至る所にある、同時にどこにでも存在する"
                value={definition}
                onChange={(e) => setDefinition(e.target.value)}
                rows={2}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <label className="flex items-center space-x-2 text-xs text-slate-600 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={keepAdding}
                onChange={(e) => setKeepAdding(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              <span>追加後もフォームを維持して続けて入力する</span>
            </label>
          </div>

          {singleSuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl flex items-center space-x-2 font-semibold">
              <Check className="w-4 h-4 text-emerald-600" />
              <span>カードを追加しました！</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!term.trim() || !definition.trim()}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-md shadow-emerald-600/25 transition-all active:scale-98"
          >
            カードを登録する
          </button>
        </form>
      )}

      {/* 2. 一括インポート */}
      {activeTab === 'batch-import' && (
        <form onSubmit={handleBatchSubmit} className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-sm">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                インポート先のフォルダ
              </label>
              <select
                value={batchDeckId}
                onChange={(e) => setBatchDeckId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:outline-none focus:border-emerald-500"
              >
                {decks.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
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
                className="w-full font-mono text-xs bg-slate-50 border border-slate-200 rounded-xl p-3 text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {batchSuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl flex items-center space-x-2 font-semibold">
              <Check className="w-4 h-4 text-emerald-600" />
              <span>{batchSuccessMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!batchText.trim()}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-md shadow-emerald-600/25 transition-all active:scale-98"
          >
            一括インポートを実行
          </button>
        </form>
      )}

      {/* 3. フォルダ作成 */}
      {activeTab === 'new-folder' && (
        <form onSubmit={handleDeckSubmit} className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4 shadow-sm">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                フォルダ名 <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                placeholder="例: TOEFL iBT 頻出語彙"
                value={newDeckName}
                onChange={(e) => setNewDeckName(e.target.value)}
                required
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                フォルダの説明 (任意)
              </label>
              <input
                type="text"
                placeholder="例: アカデミック分野でよく使われる英単語"
                value={newDeckDesc}
                onChange={(e) => setNewDeckDesc(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {deckSuccessMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl flex items-center space-x-2 font-semibold">
              <Check className="w-4 h-4 text-emerald-600" />
              <span>フォルダを作成しました！</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!newDeckName.trim()}
            className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold rounded-xl text-sm shadow-md shadow-emerald-600/25 transition-all active:scale-98"
          >
            フォルダを作成する
          </button>
        </form>
      )}

      {/* 設定ショートカット */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between shadow-sm">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
            <Volume2 className="w-4 h-4" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-slate-900">TTS音声・BYOK設定</h4>
            <p className="text-[11px] text-slate-500">
              音声プロバイダーやAPIキーの設定
            </p>
          </div>
        </div>

        <button
          onClick={onOpenSettings}
          className="p-2 text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-xl transition"
          title="設定を開く"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
