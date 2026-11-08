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
  RotateCcw,
} from 'lucide-react';
import type { Deck, Flashcard, AppSettings } from '../types';
import { isCardDue, getStateBadge } from '../services/fsrsService';
import { playTTS } from '../services/ttsService';

interface LibraryTabProps {
  decks: Deck[];
  cards: Flashcard[];
  settings: AppSettings;
  onStartStudy: (deckId: string, isPractice?: boolean) => void;
  onAddCardToDeck: (deckId: string) => void;
  onDeleteDeck: (deckId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onCardUpdated: (card: Flashcard) => void;
  onResetCard: (cardId: string) => void;
  onResetDeck: (deckId: string) => void;
}

export const LibraryTab: React.FC<LibraryTabProps> = ({
  decks,
  cards,
  settings,
  onStartStudy,
  onAddCardToDeck,
  onDeleteDeck,
  onDeleteCard,
  onResetCard,
  onResetDeck,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [playingCardId, setPlayingCardId] = useState<string | null>(null);

  const selectedDeck = decks.find((d) => d.id === selectedDeckId);
  const deckCards = selectedDeckId ? cards.filter((c) => c.deckId === selectedDeckId) : [];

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

  if (selectedDeck) {
    const dueCount = deckCards.filter((c) => isCardDue(c)).length;

    return (
      <div className="space-y-5 pb-24 pt-2">
        {/* ヘッダー・アクション（戻るボタンのみ） */}
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              setSelectedDeckId(null);
              setSearchQuery('');
            }}
            className="flex items-center space-x-1.5 text-xs text-slate-500 hover:text-slate-900 font-semibold py-1.5 px-2 -ml-2 rounded-xl transition-all hover:bg-slate-100"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ライブラリに戻る</span>
          </button>
        </div>

        {/* フォルダ情報カード */}
        <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm">
          <div className="flex items-start justify-between mb-4">
            <div className="flex-1 pr-4">
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">{selectedDeck.name}</h2>
              <p className="text-sm text-slate-500 mt-1">{selectedDeck.description}</p>
            </div>
            
            {/* リセットと削除ボタン */}
            <div className="flex items-center space-x-1 flex-shrink-0">
              <button
                onClick={() => {
                  if (
                    confirm(
                      `${selectedDeck.name}内のすべての単語の学習進捗をリセットして新規状態に戻しますか？`
                    )
                  ) {
                    onResetDeck(selectedDeck.id);
                  }
                }}
                className="p-2.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition-all active:scale-95"
                title="フォルダ内の全単語の進捗をリセット"
              >
                <RotateCcw className="w-5 h-5" />
              </button>

              <button
                onClick={() => {
                  if (confirm(`${selectedDeck.name}とその中のすべてのカードを削除しますか？`)) {
                    onDeleteDeck(selectedDeck.id);
                    setSelectedDeckId(null);
                  }
                }}
                className="p-2.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all active:scale-95"
                title="フォルダを削除"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="flex items-center space-x-3 text-sm text-slate-500 mb-6 font-medium">
            <span>全 {deckCards.length} 語</span>
            <span>•</span>
            <span className={dueCount > 0 ? 'text-slate-900 font-bold' : 'text-slate-500 font-medium'}>
              復習待ち {dueCount} 語
            </span>
          </div>

          <div className="flex space-x-3">
            <button
              onClick={() => onStartStudy(selectedDeck.id, true)} // 練習モード(2択)として起動
              disabled={deckCards.length === 0}
              className={`flex-1 py-3.5 px-4 rounded-2xl flex items-center justify-center space-x-2 font-bold text-sm transition-all duration-300 ease-out ${
                deckCards.length === 0
                  ? 'bg-slate-100 text-slate-400 cursor-not-allowed border border-slate-200'
                  : 'bg-slate-900 hover:bg-slate-800 text-white hover:-translate-y-0.5 hover:shadow-lg hover:shadow-slate-900/20 active:translate-y-0 active:scale-95'
              }`}
            >
              <Play className="w-4.5 h-4.5 fill-white" />
              <span>このフォルダを学習</span>
            </button>

            <button
              onClick={() => onAddCardToDeck(selectedDeck.id)}
              className="py-3.5 px-5 rounded-2xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 font-bold text-sm flex items-center space-x-2 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md hover:border-slate-300 active:translate-y-0 active:scale-95"
            >
              <Plus className="w-4.5 h-4.5" />
              <span>カード追加</span>
            </button>
          </div>
        </div>

        {/* 動的な検索バー */}
        <div className="relative group">
          <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-slate-800 transition-colors" />
          <input
            type="text"
            placeholder="このフォルダ内の単語・意味を検索..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-50 hover:bg-slate-100/70 border border-transparent focus:bg-white focus:border-slate-300 focus:ring-4 focus:ring-slate-900/5 rounded-2xl pl-11 pr-4 py-3.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition-all duration-300 shadow-sm focus:shadow-md"
          />
        </div>

        {/* 単語カードリスト */}
        <div className="space-y-2.5">
          {filteredCards.length === 0 ? (
            <div className="text-center py-16 text-slate-400 text-sm">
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
                  className="group bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between hover:border-slate-300 hover:shadow-sm transition-all duration-200"
                >
                  <div className="flex-1 min-w-0 pr-4">
                    <div className="flex items-center space-x-2 mb-1.5">
                      <span className="font-bold text-slate-900 text-base">{card.term}</span>
                      <span className={`text-[10px] px-2 py-0.5 rounded-full border ${
                        card.fsrs.state === 0 ? 'bg-slate-100 text-slate-600 border-slate-200' :
                        card.fsrs.state === 1 ? 'bg-slate-800 text-white border-slate-700' :
                        card.fsrs.state === 2 ? 'bg-slate-200 text-slate-800 border-slate-300' :
                        'bg-slate-100 text-slate-500 border-slate-200'
                      }`}>
                        {stateBadge.label}
                      </span>
                    </div>

                    <p className="text-sm text-slate-600 truncate">{card.definition}</p>

                    <div className="flex items-center space-x-2 mt-2 text-[11px] text-slate-500">
                      <span>復習: {card.fsrs.reps}回</span>
                      <span>•</span>
                      <span className={isDue ? 'text-slate-900 font-bold' : ''}>
                        次回: {due.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center space-x-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={() => handlePlayWord(card.term, card.id)}
                      className={`p-2.5 rounded-xl transition-all duration-300 flex items-center justify-center ${
                        playingCardId === card.id
                          ? 'bg-slate-900 text-white scale-95 shadow-inner'
                          : 'text-slate-400 hover:text-slate-900 hover:bg-slate-100 active:scale-95'
                      }`}
                      aria-label="発音"
                    >
                      <Volume2 className={`w-4.5 h-4.5 ${playingCardId === card.id ? 'animate-pulse' : ''}`} />
                    </button>

                    {/* 単語のリセットボタン */}
                    <button
                      onClick={() => {
                        if (confirm(`${card.term}の学習進捗をリセットして新規状態に戻しますか？`)) {
                          onResetCard(card.id);
                        }
                      }}
                      className="p-2.5 text-slate-400 hover:text-amber-600 hover:bg-amber-50 rounded-xl transition-all active:scale-95"
                      title="学習進捗をリセット"
                      aria-label="学習進捗をリセット"
                    >
                      <RotateCcw className="w-4.5 h-4.5" />
                    </button>

                    <button
                      onClick={() => {
                        if (confirm(`単語「${card.term}」を削除しますか？`)) {
                          onDeleteCard(card.id);
                        }
                      }}
                      className="p-2.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all active:scale-95"
                      aria-label="カードを削除"
                    >
                      <Trash2 className="w-4.5 h-4.5" />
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

  // フォルダ一覧グリッド
  return (
    <div className="space-y-5 pb-24 pt-2">
      <div>
        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">ライブラリ</h2>
        <p className="text-sm text-slate-500 mt-1">フォルダ別に単語カードを管理</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {decks.map((deck) => {
          const deckCardList = cards.filter((c) => c.deckId === deck.id);
          const dueCount = deckCardList.filter((c) => isCardDue(c)).length;

          return (
            <div
              key={deck.id}
              onClick={() => setSelectedDeckId(deck.id)}
              className="group bg-white border border-slate-200 rounded-3xl p-5 cursor-pointer transition-all duration-300 ease-out hover:shadow-xl hover:shadow-slate-900/5 hover:-translate-y-1 hover:border-slate-300 flex flex-col justify-between"
            >
              <div>
                <div className="flex items-center justify-between mb-4">
                  <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700 group-hover:bg-slate-900 group-hover:text-white group-hover:border-slate-800 transition-all duration-300">
                    <Folder className="w-6 h-6 group-hover:scale-90 transition-transform" />
                  </div>
                  {dueCount > 0 ? (
                    <span className="text-[11px] font-bold bg-slate-900 text-white px-2.5 py-1 rounded-full shadow-sm">
                      復習 {dueCount}
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 px-2.5 py-1 rounded-full font-medium">
                      完了
                    </span>
                  )}
                </div>

                <h3 className="font-bold text-lg text-slate-900 group-hover:text-black transition-colors">
                  {deck.name}
                </h3>
                <p className="text-sm text-slate-500 line-clamp-2 mt-1.5 mb-4 leading-relaxed">
                  {deck.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs text-slate-500 font-medium">
                <span>{deckCardList.length} 語</span>
                <span className="text-slate-900 font-bold opacity-0 -translate-x-3 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-300 ease-out flex items-center space-x-1">
                  <span>開く</span>
                  <span className="text-lg leading-none">→</span>
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
