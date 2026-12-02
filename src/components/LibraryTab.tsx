import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Play,
  Trash2,
  Volume2,
  ArrowLeft,
  RotateCcw,
  ChevronRight,
  SlidersHorizontal,
  Layers,
  Pencil,
  X,
} from 'lucide-react';
import type { Deck, Flashcard, AppSettings, TTSProvider } from '../types';
import { isCardDue, getStateBadge } from '../services/fsrsService';
import { playCardAudio, playTTSPreview } from '../services/ttsService';

interface LibraryTabProps {
  decks: Deck[];
  cards: Flashcard[];
  settings: AppSettings;
  initialDeckId?: string | null;
  initialSearchQuery?: string;
  onStartStudy: (deckId: string, isPractice?: boolean) => void;
  onAddCardToDeck: (deckId: string) => void;
  onDeleteDeck: (deckId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onCardUpdated: (card: Flashcard) => void;
  onEditCard: (
    cardId: string,
    updates: { term: string; definition: string; ttsProvider: TTSProvider }
  ) => Promise<void> | void;
  onResetCard: (cardId: string) => void;
  onResetDeck: (deckId: string) => void;
}

type FilterType = 'all' | 'due' | 'recent';
type SortType = 'newest' | 'due' | 'count';

export const LibraryTab: React.FC<LibraryTabProps> = ({
  decks,
  cards,
  settings,
  initialDeckId,
  initialSearchQuery,
  onStartStudy,
  onDeleteDeck,
  onDeleteCard,
  onCardUpdated,
  onEditCard,
  onResetDeck,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(
    initialDeckId ?? null
  );
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery ?? '');
  const [activeFilter, setActiveFilter] = useState<FilterType>('all');
  const [sortBy, setSortBy] = useState<SortType>('newest');
  const [playingCardId, setPlayingCardId] = useState<string | null>(null);

  // 単語編集モーダル用ステート
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);
  const [editTerm, setEditTerm] = useState('');
  const [editDefinition, setEditDefinition] = useState('');
  const [editTtsProvider, setEditTtsProvider] =
    useState<TTSProvider>('web-speech');
  const [previewSide, setPreviewSide] = useState<'front' | 'back' | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  useEffect(() => {
    if (initialDeckId !== undefined) {
      setSelectedDeckId(initialDeckId);
      setSearchQuery(initialSearchQuery ?? '');
    }
  }, [initialDeckId, initialSearchQuery]);

  const selectedDeck = decks.find((d) => d.id === selectedDeckId);
  const deckCards = selectedDeckId
    ? cards.filter((c) => c.deckId === selectedDeckId)
    : [];

  const handlePlayWord = async (card: Flashcard) => {
    setPlayingCardId(card.id);
    try {
      await playCardAudio(card, 'front', settings, onCardUpdated);
    } finally {
      setPlayingCardId(null);
    }
  };

  const hasTtsKeyFor = (provider: TTSProvider): boolean => {
    if (provider === 'web-speech') return true;
    if (provider === 'elevenlabs') return Boolean(settings.elevenlabsApiKey?.trim());
    if (provider === 'google-cloud') return Boolean(settings.googleCloudApiKey?.trim());
    return false;
  };

  const openEditModal = (card: Flashcard) => {
    setEditingCard(card);
    setEditTerm(card.term);
    setEditDefinition(card.definition);
    setEditTtsProvider(card.ttsProvider || 'web-speech');
  };

  const closeEditModal = () => {
    if (isSavingEdit) return;
    setEditingCard(null);
    setPreviewSide(null);
  };

  const handlePreviewEditAudio = async (side: 'front' | 'back') => {
    const text = side === 'front' ? editTerm.trim() : editDefinition.trim();
    if (!text) return;
    if (!hasTtsKeyFor(editTtsProvider)) {
      alert('選択した発音モデルのAPIキーが設定されていません。設定画面で登録してください。');
      return;
    }
    setPreviewSide(side);
    try {
      await playTTSPreview(text, editTtsProvider, settings);
    } catch (err: any) {
      alert(err?.message || '試聴に失敗しました');
    } finally {
      setPreviewSide(null);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCard) return;

    const trimmedTerm = editTerm.trim();
    const trimmedDefinition = editDefinition.trim();

    if (!trimmedTerm || !trimmedDefinition) {
      alert('表面と裏面の両方を入力してください。');
      return;
    }

    if (!hasTtsKeyFor(editTtsProvider)) {
      alert('選択した発音モデルのAPIキーが設定されていません。設定画面で登録してください。');
      return;
    }

    setIsSavingEdit(true);
    try {
      await onEditCard(editingCard.id, {
        term: trimmedTerm,
        definition: trimmedDefinition,
        ttsProvider: editTtsProvider,
      });
      setEditingCard(null);
      setPreviewSide(null);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const decksWithStats = useMemo(() => {
    return decks.map((deck) => {
      const dCards = cards.filter((c) => c.deckId === deck.id);
      const dueCount = dCards.filter((c) => isCardDue(c)).length;
      return {
        ...deck,
        cardCount: dCards.length,
        dueCount,
      };
    });
  }, [decks, cards]);

  const filteredDecks = useMemo(() => {
    const result = decksWithStats.filter((deck) => {
      const matchSearch =
        deck.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (deck.description &&
          deck.description.toLowerCase().includes(searchQuery.toLowerCase()));

      if (!matchSearch) return false;
      if (activeFilter === 'due') return deck.dueCount > 0;
      return true;
    });

    return result.sort((a, b) => {
      if (sortBy === 'due') return b.dueCount - a.dueCount;
      if (sortBy === 'count') return b.cardCount - a.cardCount;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [decksWithStats, searchQuery, activeFilter, sortBy]);

  const groupedDecks = useMemo(() => {
    const groups: { [key: string]: typeof filteredDecks } = {};
    const now = new Date();

    filteredDecks.forEach((deck) => {
      const d = new Date(deck.createdAt);
      const diffDays = Math.floor(
        (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)
      );

      let section = '以前';
      if (diffDays <= 7) {
        section = '今週';
      } else if (
        d.getFullYear() === now.getFullYear() &&
        d.getMonth() === now.getMonth()
      ) {
        section = '今月';
      } else if (!isNaN(d.getFullYear())) {
        section = `${d.getFullYear()}年 ${d.getMonth() + 1}月`;
      }

      if (!groups[section]) groups[section] = [];
      groups[section].push(deck);
    });

    return groups;
  }, [filteredDecks]);

  if (selectedDeck) {
    const dueCount = deckCards.filter((c) => isCardDue(c)).length;
    const filteredCards = deckCards.filter(
      (c) =>
        c.term.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.definition.toLowerCase().includes(searchQuery.toLowerCase())
    );

    return (
      <div className="space-y-4 pb-28 pt-1">
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              setSelectedDeckId(null);
              setSearchQuery('');
            }}
            className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ライブラリーに戻る</span>
          </button>
        </div>

        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-start justify-between mb-3">
            <div className="flex-1 pr-3">
              <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full inline-block mb-1.5">
                学習セット
              </span>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                {selectedDeck.name}
              </h2>
              {selectedDeck.description && (
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {selectedDeck.description}
                </p>
              )}
            </div>

            <div className="flex items-center space-x-1">
              <button
                onClick={() => {
                  if (
                    confirm(
                      `${selectedDeck.name}内の全単語の学習進捗をリセットしますか？`
                    )
                  ) {
                    onResetDeck(selectedDeck.id);
                  }
                }}
                className="p-2 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition"
                title="進捗をリセット"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                onClick={() => {
                  if (confirm(`${selectedDeck.name}を削除しますか？`)) {
                    onDeleteDeck(selectedDeck.id);
                    setSelectedDeckId(null);
                  }
                }}
                className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition"
                title="削除"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex items-center space-x-3 text-xs text-slate-500 mb-5 font-medium border-t border-slate-100 pt-3">
            <span>
              全 <strong className="text-slate-800">{deckCards.length}</strong> 用語
            </span>
            <span>•</span>
            <span
              className={
                dueCount > 0 ? 'text-blue-600 font-bold' : 'text-slate-500'
              }
            >
              復習待ち {dueCount} 語
            </span>
          </div>

          <button
            onClick={() => onStartStudy(selectedDeck.id, true)}
            disabled={deckCards.length === 0}
            className={`w-full py-3.5 px-4 rounded-2xl flex items-center justify-center space-x-2 font-bold text-sm transition-all shadow-sm ${
              deckCards.length === 0
                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-600/20 active:scale-98'
            }`}
          >
            <Play className="w-4 h-4 fill-white" />
            <span>このセットを学習</span>
          </button>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder="このセットの単語を検索..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 outline-none transition shadow-2xs"
          />
        </div>

        <div className="space-y-2">
          {filteredCards.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs bg-white rounded-2xl border border-dashed border-slate-200">
              カードが見つかりません
            </div>
          ) : (
            filteredCards.map((card) => {
              const stateBadge = getStateBadge(card.fsrs.state);

              return (
                <div
                  key={card.id}
                  className="bg-white border border-slate-200/80 rounded-2xl p-3.5 flex items-center justify-between hover:border-blue-200 hover:shadow-xs transition"
                >
                  <div className="flex-1 min-w-0 pr-3">
                    <div className="flex items-center space-x-2 mb-1">
                      <span className="font-bold text-slate-900 text-sm">
                        {card.term}
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.2 rounded-full border font-medium ${stateBadge.color}`}
                      >
                        {stateBadge.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {card.definition}
                    </p>
                  </div>

                  <div className="flex items-center space-x-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => handlePlayWord(card)}
                      className={`p-2 rounded-xl transition ${
                        playingCardId === card.id
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-blue-600 hover:bg-blue-50'
                      }`}
                      title="発音を再生"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(card)}
                      className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition"
                      title="単語を編集"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (confirm(`単語「${card.term}」を削除しますか？`)) {
                          onDeleteCard(card.id);
                        }
                      }}
                      className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition"
                      title="削除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* 単語編集モーダル */}
        {editingCard && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fade-in"
            onClick={closeEditModal}
          >
            <div
              className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-extrabold text-slate-900">
                  単語カードを編集
                </h3>
                <button
                  type="button"
                  onClick={closeEditModal}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveEdit} className="space-y-4">
                {/* 表面 */}
                <div>
                  <div className="flex items-center justify-between mb-1.5 px-1">
                    <label className="text-xs font-bold text-slate-700">
                      表面（用語）
                    </label>
                    {editTerm.trim() && (
                      <button
                        type="button"
                        onClick={() => handlePreviewEditAudio('front')}
                        className={`flex items-center space-x-1 text-[11px] font-bold transition ${
                          previewSide === 'front'
                            ? 'text-blue-600 animate-pulse'
                            : 'text-slate-500 hover:text-blue-600'
                        }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>試聴</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={editTerm}
                    onChange={(e) => setEditTerm(e.target.value)}
                    placeholder="表を入力"
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none transition"
                  />
                </div>

                {/* 裏面 */}
                <div>
                  <div className="flex items-center justify-between mb-1.5 px-1">
                    <label className="text-xs font-bold text-slate-700">
                      裏面（意味・定義）
                    </label>
                    {editDefinition.trim() && (
                      <button
                        type="button"
                        onClick={() => handlePreviewEditAudio('back')}
                        className={`flex items-center space-x-1 text-[11px] font-bold transition ${
                          previewSide === 'back'
                            ? 'text-blue-600 animate-pulse'
                            : 'text-slate-500 hover:text-blue-600'
                        }`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>試聴</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={editDefinition}
                    onChange={(e) => setEditDefinition(e.target.value)}
                    placeholder="裏を入力"
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 outline-none transition"
                  />
                </div>

                {/* 発音モデル */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 px-1">
                    発音モデル
                  </label>
                  <select
                    value={editTtsProvider}
                    onChange={(e) =>
                      setEditTtsProvider(e.target.value as TTSProvider)
                    }
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-900 outline-none transition"
                  >
                    <option value="web-speech">端末標準音声 (無料)</option>
                    <option value="elevenlabs">
                      ElevenLabs
                      {settings.elevenlabsApiKey?.trim() ? '' : ' [キー未設定]'}
                    </option>
                    <option value="google-cloud">
                      Google Cloud TTS
                      {settings.googleCloudApiKey?.trim() ? '' : ' [キー未設定]'}
                    </option>
                  </select>
                  <p className="text-[11px] text-slate-400 mt-1.5 px-1">
                    ※ 表面・裏面や発音モデルを変更すると、次回再生時に新しい音声が生成されます。
                  </p>
                </div>

                <div className="flex items-center justify-end space-x-2.5 pt-2">
                  <button
                    type="button"
                    onClick={closeEditModal}
                    disabled={isSavingEdit}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingEdit}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm shadow-blue-600/20 transition active:scale-95"
                  >
                    {isSavingEdit ? '保存中...' : '保存する'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-28 pt-1">
      <div className="hidden md:block px-1">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          ライブラリー
        </h2>
      </div>

      <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar py-1">
        {[
          { key: 'all', label: '学習セット' },
          { key: 'due', label: '復習あり' },
          { key: 'recent', label: 'すべて' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveFilter(tab.key as FilterType)}
            className={`px-4 py-2 rounded-full text-xs font-bold whitespace-nowrap transition-all ${
              activeFilter === tab.key
                ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/25 ring-2 ring-blue-600/20'
                : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between px-1 pt-1">
        <button
          onClick={() => {
            setSortBy((prev) =>
              prev === 'newest' ? 'due' : prev === 'due' ? 'count' : 'newest'
            );
          }}
          className="flex items-center space-x-1.5 text-xs font-bold text-slate-600 hover:text-blue-600 transition"
        >
          <span>
            {sortBy === 'newest'
              ? '全部の学習セット'
              : sortBy === 'due'
              ? '復習待ちが多い順'
              : '単語数が多い順'}
          </span>
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
        </button>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="検索"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-white border border-slate-200 focus:border-blue-600 focus:ring-4 focus:ring-blue-100 rounded-2xl pl-10 pr-4 py-3 text-xs text-slate-900 placeholder-slate-400 outline-none transition shadow-2xs"
        />
      </div>

      {Object.keys(groupedDecks).length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-slate-200 p-6">
          <Layers className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">セットがありません</p>
          <p className="text-xs text-slate-400 mt-1">
            サイドバーの「新規作成」から作成できます
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {Object.entries(groupedDecks).map(([section, deckList]) => (
            <div key={section} className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider px-1">
                {section}
              </div>

              <div className="space-y-1.5">
                {deckList.map((deck) => (
                  <div
                    key={deck.id}
                    onClick={() => setSelectedDeckId(deck.id)}
                    className="group bg-white hover:bg-blue-50/40 border border-slate-200/80 hover:border-blue-200 rounded-2xl p-3.5 flex items-center justify-between cursor-pointer transition-all active:scale-[0.99] shadow-2xs"
                  >
                    <div className="flex items-center space-x-3.5 min-w-0 flex-1 pr-3">
                      <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 flex-shrink-0 group-hover:scale-105 group-hover:bg-blue-600 group-hover:text-white transition-all shadow-2xs">
                        <Layers className="w-5 h-5" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold text-[14px] sm:text-base text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                          {deck.name}
                        </h3>
                        <p className="text-[11px] text-slate-500 mt-0.5 flex items-center space-x-1.5 truncate">
                          <span>単語カードのセット</span>
                          <span>•</span>
                          <span>{deck.cardCount}用語</span>
                          {deck.dueCount > 0 && (
                            <>
                              <span>•</span>
                              <span className="font-bold text-blue-600">
                                復習 {deck.dueCount}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 flex-shrink-0">
                      {deck.dueCount > 0 ? (
                        <span className="text-[10px] font-bold bg-blue-600 text-white px-2 py-0.5 rounded-full shadow-2xs">
                          復習
                        </span>
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-blue-600 group-hover:translate-x-0.5 transition" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
