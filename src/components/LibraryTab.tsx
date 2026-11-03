import React, { useState } from 'react';
import {
  Folder,
  BookOpen,
  Search,
  Play,
  Plus,
  Trash2,
  Volume2,
  ArrowLeft,
  Calendar,
  MoreVertical,
  CheckCircle,
} from 'lucide-react';
import type { Deck, Flashcard, AppSettings } from '../types';
import { isCardDue, getStateBadge } from '../services/fsrsService';
import { playTTS } from '../services/ttsService';

interface LibraryTabProps {
  decks: Deck[];
  cards: Flashcard[];
  settings: AppSettings;
  onStartStudy: (deckId: string) => void;
  onAddCardToDeck: (deckId: string) => void;
  onDeleteDeck: (deckId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onCardUpdated: (card: Flashcard) => void;
}

export const LibraryTab: React.FC<LibraryTabProps> = ({
  decks,
  cards,
  settings,
  onStartStudy,
  onAddCardToDeck,
  onDeleteDeck,
  onDeleteCard,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [playingCardId, setPlayingCardId] = useState<string | null>(null);

  const selectedDeck = decks.find((d) => d.id === selectedDeckId);
  const deckCards = selectedDeckId ? cards.filter((c) => c.deckId === selectedDeckId) : [];

  // Filter cards by search query
  const filteredCards = deckCards.filter(
    (c) =>
      c.term.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.definition.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handlePlayWord = async (text: string, cardId: string) => {
    setPlayingCardId(cardId);
    try {
      await playTTS(text, settings);
    } finally {
      setPlayingCardId(null);
    }
  };

  // If a specific folder is open, render Folder Detail View
  if (selectedDeck) {
    const dueCount = deckCards.filter((c) => isCardDue(c)).length;

    return (
      <div className="space-y-4 pb-24 pt-2">
        {/* Back navigation & Folder Title */}
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              setSelectedDeckId(null);
              setSearchQuery('');
            }}
            className="flex items-center space-x-1.5 text-xs text-indigo-400 hover:text-indigo-300 font-medium py-1 px-2 -ml-2 rounded-lg"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ライブラリに戻る</span>
          </button>

          <button
            onClick={() => {
              if (confirm(`フォルダ「${selectedDeck.name}」とその中のすべてのカードを削除しますか？`)) {
                onDeleteDeck(selectedDeck.id);
                setSelectedDeckId(null);
              }
            }}
            className="p-1.5 text-slate-500 hover:text-rose-400 rounded-lg transition"
            title="フォルダを削除"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {/* Folder Header Card */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h2 className="text-xl font-bold text-white tracking-tight">{selectedDeck.name}</h2>
              <p className="text-xs text-slate-400 mt-1">{selectedDeck.description}</p>
            </div>
            <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 flex-shrink-0">
              <BookOpen className="w-5 h-5" />
            </div>
          </div>

          <div className="flex items-center space-x-3 text-xs text-slate-400 mb-4">
            <span>全 {deckCards.length} 語</span>
            <span>•</span>
            <span className={dueCount > 0 ? 'text-rose-400 font-semibold' : 'text-emerald-400'}>
              復習待ち {dueCount} 語
            </span>
          </div>

          <div className="flex space-x-2">
            <button
              onClick={() => onStartStudy(selectedDeck.id)}
              disabled={deckCards.length === 0}
              className={`flex-1 py-2.5 px-4 rounded-xl flex items-center justify-center space-x-2 font-semibold text-sm transition-all ${
                deckCards.length === 0
                  ? 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  : 'bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/30 active:scale-98'
              }`}
            >
              <Play className="w-4 h-4 fill-white" />
              <span>このフォルダを学習</span>
            </button>

            <button
              onClick={() => onAddCardToDeck(selectedDeck.id)}
              className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 font-medium text-sm flex items-center space-x-1.5 transition"
            >
              <Plus className="w-4 h-4" />
              <span>カード追加</span>
            </button>
          </div>
        </div>

        {/* Search inside deck */}
        <div className="relative">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="このフォルダ内の単語・意味を検索..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-900/90 border border-slate-800 rounded-xl pl-9 pr-4 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition"
          />
        </div>

        {/* Card List */}
        <div className="space-y-2">
          {filteredCards.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs">
              カードが見つかりません
            </div>
          ) : (
            filteredCards.map((card) => {
              const stateBadge = getStateBadge(card.fsrs.state);
              const due = new Date(card.fsrs.due);
              const isDue = isCardDue(card);

              return (
                <div
                  key={card.id}
                  className="bg-slate-900/70 border border-slate-800/80 rounded-xl p-3.5 flex items-center justify-between hover:border-slate-700 transition"
                >
                  <div className="flex-1 min-w-0 pr-3">
                    <div className="flex items-center space-x-2 mb-1">
                      <span className="font-bold text-white text-sm">{card.term}</span>
                      {card.phonetic && (
                        <span className="text-[11px] font-mono text-indigo-400/90 bg-indigo-950/40 px-1.5 py-0.2 rounded border border-indigo-800/30">
                          {card.phonetic}
                        </span>
                      )}
                      <span className={`text-[9px] px-1.5 py-0.2 rounded-full border ${stateBadge.color}`}>
                        {stateBadge.label}
                      </span>
                    </div>

                    <p className="text-xs text-slate-300 truncate">{card.definition}</p>

                    <div className="flex items-center space-x-2 mt-1.5 text-[10px] text-slate-500">
                      <span>復習: {card.fsrs.reps}回</span>
                      <span>•</span>
                      <span className={isDue ? 'text-rose-400 font-semibold' : ''}>
                        次回: {due.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1">
                    <button
                      onClick={() => handlePlayWord(card.term, card.id)}
                      className={`p-2 rounded-lg transition ${
                        playingCardId === card.id
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-400 hover:text-white hover:bg-slate-800'
                      }`}
                      aria-label="発音"
                    >
                      <Volume2 className="w-4 h-4" />
                    </button>

                    <button
                      onClick={() => {
                        if (confirm(`単語「${card.term}」を削除しますか？`)) {
                          onDeleteCard(card.id);
                        }
                      }}
                      className="p-2 text-slate-500 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition"
                      aria-label="カードを削除"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // Decks Overview Grid
  return (
    <div className="space-y-4 pb-24 pt-2">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold text-white tracking-tight">単語カードライブラリ</h2>
          <p className="text-xs text-slate-400">フォルダ別にカードを管理・学習できます</p>
        </div>
      </div>

      {/* Decks Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {decks.map((deck) => {
          const deckCardList = cards.filter((c) => c.deckId === deck.id);
          const dueCount = deckCardList.filter((c) => isCardDue(c)).length;

          return (
            <div
              key={deck.id}
              onClick={() => setSelectedDeckId(deck.id)}
              className="bg-slate-900 border border-slate-800 hover:border-indigo-500/50 rounded-2xl p-4 cursor-pointer transition-all hover:shadow-lg hover:shadow-indigo-500/5 group flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 group-hover:scale-105 transition-transform">
                    <Folder className="w-5 h-5" />
                  </div>
                  {dueCount > 0 ? (
                    <span className="text-[11px] font-bold bg-rose-500/15 border border-rose-500/30 text-rose-400 px-2 py-0.5 rounded-full">
                      復習 {dueCount}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full">
                      完了
                    </span>
                  )}
                </div>

                <h3 className="font-bold text-white text-sm group-hover:text-indigo-300 transition-colors">
                  {deck.name}
                </h3>
                <p className="text-xs text-slate-400 line-clamp-2 mt-1 mb-3">
                  {deck.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs text-slate-500">
                <span>{deckCardList.length} 語</span>
                <span className="text-indigo-400 group-hover:translate-x-0.5 transition-transform flex items-center space-x-0.5">
                  <span>詳細を開く</span>
                  <span>→</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
