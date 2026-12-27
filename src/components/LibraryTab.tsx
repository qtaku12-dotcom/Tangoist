import React, { useState, useMemo, useEffect } from 'react';
import {
  Play,
  Trash2,
  Volume2,
  ArrowLeft,
  RotateCcw,
  ChevronRight,
  Layers,
  Pencil,
  X,
  BookOpen,
  Timer,
  Clock,
  CheckCircle2,
  FileText,
  Shapes,
  Award,
} from 'lucide-react';
import type {
  Deck,
  Flashcard,
  AppSettings,
  TTSProvider,
  GeneratedStory,
  StoryCefrLevelType,
} from '../types';
import { isCardDue, getStateBadge } from '../services/fsrsService';
import { playCardAudio, playWebSpeech } from '../services/ttsService';
import {
  calculateStoryComprehensionRate,
  countTotalWordsInSentences,
} from '../services/storyService';
import {
  getCachedDictionaryCefrMap,
  getCardCefr,
  loadDictionaryCefrMap,
  subscribeDictionaryCefrMap,
} from '../services/dictionaryService';
import { DictionarySheet } from './DictionarySheet';

interface LibraryTabProps {
  decks: Deck[];
  cards: Flashcard[];
  stories: GeneratedStory[];
  settings: AppSettings;
  initialDeckId?: string | null;
  initialSearchQuery?: string;
  onStartStudy: (deckId: string, isPractice?: boolean) => void;
  onAddWordToDeck?: (term: string, definition: string, deckId?: string) => void;
  onEditDeck: (
    deckId: string,
    updates: {
      name: string;
      description: string;
      ttsProvider?: TTSProvider;
    }
  ) => Promise<void> | void;
  onDeleteDeck: (deckId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onEditCard: (
    cardId: string,
    updates: { term: string; definition: string; ttsProvider: TTSProvider }
  ) => Promise<void> | void;
  onResetDeck: (deckId: string) => void;
  onOpenStory: (storyId: string) => void;
  onDeleteStory: (storyId: string) => void;
}

const CEFR_LEVEL_ORDER: StoryCefrLevelType[] = [
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
];

type DeckCefrFilter = 'ALL' | StoryCefrLevelType | 'UNSET';

const CEFR_SUB_LABEL: Record<string, string> = {
  A1: '初級レベル',
  A2: '初中級レベル',
  B1: 'TOEFL 42〜71点',
  B2: 'TOEFL 72〜94点',
  C1: 'TOEFL 95〜113点',
  C2: 'TOEFL 114〜120点',
};

function formatDateTime(isoString: string): string {
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${year}年${month}月${day}日 ${hours}:${minutes}`;
}

function formatReadingDuration(seconds?: number): string {
  if (typeof seconds !== 'number' || seconds <= 0) return '未計測';
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (mins === 0) return `${rem}秒`;
  return `${mins}分${String(rem).padStart(2, '0')}秒`;
}

export const LibraryTab: React.FC<LibraryTabProps> = ({
  decks,
  cards,
  stories,
  settings,
  initialDeckId,
  initialSearchQuery,
  onStartStudy,
  onAddWordToDeck,
  onEditDeck,
  onDeleteDeck,
  onDeleteCard,
  onEditCard,
  onResetDeck,
  onOpenStory,
  onDeleteStory,
}) => {
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(
    initialDeckId ?? null
  );
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [highlightQuery, setHighlightQuery] = useState(initialSearchQuery ?? '');
  const [playingCardId, setPlayingCardId] = useState<string | null>(null);

  // CEFRキャッシュ・フィルタ用ステート
  const [cefrMap, setCefrMap] = useState<Record<string, StoryCefrLevelType>>(
    () => getCachedDictionaryCefrMap()
  );
  const [cefrFilter, setCefrFilter] = useState<DeckCefrFilter>('ALL');

  // 辞書ポップアップ用ステート
  const [dictTarget, setDictTarget] = useState<{
    word: string;
    sentence: string;
  } | null>(null);

  const [showAllDecks, setShowAllDecks] = useState(false);
  const [showAllStories, setShowAllStories] = useState(false);

  // デッキ編集モーダル用ステート
  const [isEditingDeck, setIsEditingDeck] = useState(false);
  const [editDeckName, setEditDeckName] = useState('');
  const [editDeckDescription, setEditDeckDescription] = useState('');
  const [isSavingDeck, setIsSavingDeck] = useState(false);

  // 単語編集モーダル用ステート
  const [editingCard, setEditingCard] = useState<Flashcard | null>(null);
  const [editTerm, setEditTerm] = useState('');
  const [editDefinition, setEditDefinition] = useState('');
  const [previewSide, setPreviewSide] = useState<'front' | 'back' | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeDictionaryCefrMap(() => {
      setCefrMap(getCachedDictionaryCefrMap());
    });
    loadDictionaryCefrMap().then((map) => setCefrMap(map));
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (initialDeckId !== undefined) {
      setSelectedDeckId(initialDeckId);
      setSelectedStoryId(null);
      setHighlightQuery(initialSearchQuery ?? '');
    }
  }, [initialDeckId, initialSearchQuery]);

  useEffect(() => {
    setCefrFilter('ALL');
  }, [selectedDeckId]);

  const selectedDeck = decks.find((d) => d.id === selectedDeckId);
  const selectedStory = stories.find((s) => s.id === selectedStoryId);

  const deckCards = useMemo(
    () => (selectedDeckId ? cards.filter((c) => c.deckId === selectedDeckId) : []),
    [selectedDeckId, cards]
  );

  const deckCefrCounts = useMemo(() => {
    const counts: Record<StoryCefrLevelType | 'UNSET', number> = {
      A1: 0,
      A2: 0,
      B1: 0,
      B2: 0,
      C1: 0,
      C2: 0,
      UNSET: 0,
    };
    for (const card of deckCards) {
      const level = getCardCefr(card.term, cefrMap);
      if (level) counts[level]++;
      else counts.UNSET++;
    }
    return counts;
  }, [deckCards, cefrMap]);

  const visibleCefrLevels = useMemo(
    () =>
      CEFR_LEVEL_ORDER.filter(
        (level) => deckCefrCounts[level] > 0 || cefrFilter === level
      ),
    [deckCefrCounts, cefrFilter]
  );

  const displayCards = useMemo(() => {
    const q = highlightQuery.trim().toLowerCase();
    return deckCards.filter((c) => {
      if (
        q &&
        !c.term.toLowerCase().includes(q) &&
        !c.definition.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (cefrFilter === 'ALL') return true;
      const level = getCardCefr(c.term, cefrMap);
      if (cefrFilter === 'UNSET') return !level;
      return level === cefrFilter;
    });
  }, [deckCards, highlightQuery, cefrFilter, cefrMap]);

  const openDeckEditModal = () => {
    if (!selectedDeck) return;
    setEditDeckName(selectedDeck.name);
    setEditDeckDescription(selectedDeck.description || '');
    setIsEditingDeck(true);
  };

  const closeDeckEditModal = () => {
    if (isSavingDeck) return;
    setIsEditingDeck(false);
  };

  const handleSaveDeckEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDeck) return;

    const trimmedName = editDeckName.trim();
    if (!trimmedName) {
      alert('デッキ名を入力してください。');
      return;
    }

    setIsSavingDeck(true);
    try {
      await onEditDeck(selectedDeck.id, {
        name: trimmedName,
        description: editDeckDescription.trim(),
      });
      setIsEditingDeck(false);
    } finally {
      setIsSavingDeck(false);
    }
  };

  const handlePlayWord = async (card: Flashcard) => {
    setPlayingCardId(card.id);
    try {
      await playCardAudio(card, 'front', settings);
    } finally {
      setPlayingCardId(null);
    }
  };

  const openEditModal = (card: Flashcard) => {
    setEditingCard(card);
    setEditTerm(card.term);
    setEditDefinition(card.definition);
  };

  const closeEditModal = () => {
    if (isSavingEdit) return;
    setEditingCard(null);
    setPreviewSide(null);
  };

  const handlePreviewEditAudio = async (side: 'front' | 'back') => {
    const text = side === 'front' ? editTerm.trim() : editDefinition.trim();
    if (!text) return;
    setPreviewSide(side);
    try {
      await playWebSpeech(text, settings.speechRate);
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

    setIsSavingEdit(true);
    try {
      await onEditCard(editingCard.id, {
        term: trimmedTerm,
        definition: trimmedDefinition,
        ttsProvider: 'web-speech',
      });
      setEditingCard(null);
      setPreviewSide(null);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const sortedDecks = useMemo(() => {
    return [...decks]
      .map((deck) => {
        const dCards = cards.filter((c) => c.deckId === deck.id);
        const dueCount = dCards.filter((c) => isCardDue(c)).length;
        return {
          ...deck,
          cardCount: dCards.length,
          dueCount,
        };
      })
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
  }, [decks, cards]);

  const sortedStories = useMemo(() => {
    return [...stories].sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [stories]);

  const visibleDecks = showAllDecks ? sortedDecks : sortedDecks.slice(0, 3);
  const visibleStories = showAllStories
    ? sortedStories
    : sortedStories.slice(0, 4);

  // ==========================================
  // ストーリー詳細（メタデータ確認画面）
  // ==========================================
  if (selectedStory) {
    const comp = calculateStoryComprehensionRate(selectedStory);
    const totalWords =
      typeof selectedStory.totalWordCount === 'number' &&
      selectedStory.totalWordCount > 0
        ? selectedStory.totalWordCount
        : countTotalWordsInSentences(selectedStory.sentences);
    const uniqueWords = comp.totalUnique;
    const ttrPercent =
      totalWords > 0 ? Math.round((uniqueWords / totalWords) * 1000) / 10 : 0;
    const lookedUpWords = selectedStory.lookedUpWords || [];

    return (
      <div className="space-y-4 pb-28 pt-1">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelectedStoryId(null)}
            className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ライブラリーに戻る</span>
          </button>
        </div>

        {/* ストーリー概要カード */}
        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-start justify-between mb-3">
            <div className="flex-1 pr-3 min-w-0">
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight break-words">
                {selectedStory.titleEn}
              </h2>
              {selectedStory.titleJa && (
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  {selectedStory.titleJa}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (
                  confirm(`ストーリー「${selectedStory.titleEn}」を削除しますか？`)
                ) {
                  onDeleteStory(selectedStory.id);
                  setSelectedStoryId(null);
                }
              }}
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition flex-shrink-0"
              title="ストーリーを削除"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mb-5 font-medium border-t border-slate-100 pt-3">
            <span>{formatDateTime(selectedStory.createdAt)}</span>
          </div>

          <button
            type="button"
            onClick={() => onOpenStory(selectedStory.id)}
            className="w-full py-3.5 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm flex items-center justify-center space-x-2 shadow-sm shadow-blue-600/20 transition-all active:scale-98"
          >
            <BookOpen className="w-4 h-4" />
            <span>このストーリーを開く</span>
          </button>
        </div>

        {/* メタデータ統計グリッド */}
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold text-slate-500">
                  語彙カバー率
                </span>
                <CheckCircle2 className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                <div
                  className={`text-2xl font-black font-mono tracking-tight ${
                    comp.rate >= 96
                      ? 'text-emerald-600'
                      : comp.rate >= 95
                      ? 'text-blue-600'
                      : 'text-amber-600'
                  }`}
                >
                  {comp.rate}%
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  未知語: {comp.unknownCount}語
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold text-slate-500">CEFR</span>
                <Award className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                {selectedStory.cefrLevel ? (
                  <>
                    <div className="text-2xl font-black font-mono text-slate-900 tracking-tight">
                      {selectedStory.cefrLevel}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      {CEFR_SUB_LABEL[selectedStory.cefrLevel] || '推定レベル'}
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-lg font-black text-slate-400">
                      未判定
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      判定データなし
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold text-slate-500">
                  総合単語数
                </span>
                <FileText className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                <div className="text-xl sm:text-2xl font-black font-mono text-slate-900 tracking-tight">
                  {totalWords.toLocaleString()}
                  <span className="text-xs font-bold text-slate-500 ml-1">
                    語
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  設定: 約{selectedStory.length}語
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold text-slate-500">
                  単語の種類
                </span>
                <Shapes className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                <div className="text-xl sm:text-2xl font-black font-mono text-slate-900 tracking-tight">
                  {uniqueWords.toLocaleString()}
                  <span className="text-xs font-bold text-slate-500 ml-1">
                    種類
                  </span>
                </div>
                <p className="text-[11px] font-mono text-slate-400 mt-1">
                  TTR {ttrPercent}%
                </p>
              </div>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold text-slate-500">WPM</span>
                <Timer className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                {typeof selectedStory.measuredWpm === 'number' &&
                selectedStory.measuredWpm > 0 ? (
                  <>
                    <div className="text-xl sm:text-2xl font-black font-mono text-slate-900 tracking-tight">
                      {selectedStory.measuredWpm}
                      <span className="text-xs font-bold text-slate-500 ml-1">
                        WPM
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      読解スピード
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-lg font-black text-slate-400">
                      未計測
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      WPM測定なし
                    </p>
                  </>
                )}
              </div>
            </div>

            <div className="bg-white border border-slate-200/80 rounded-3xl p-4 shadow-2xs flex flex-col justify-between">
              <div className="flex items-center justify-between text-slate-400 mb-2">
                <span className="text-xs font-bold text-slate-500">
                  読んだ時間
                </span>
                <Clock className="w-4 h-4 text-blue-600" />
              </div>
              <div>
                <div className="text-lg sm:text-xl font-black font-mono text-slate-900 tracking-tight">
                  {formatReadingDuration(selectedStory.readingSeconds)}
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  辞書参照を除く
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 辞書を引いた単語リスト */}
        <section className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center space-x-2">
              <h3 className="text-sm font-extrabold text-slate-900">
                辞書を引いた単語
              </h3>
            </div>
            <span className="text-xs font-mono font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
              {lookedUpWords.length} 語
            </span>
          </div>

          {lookedUpWords.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-200">
              辞書を引いた単語はありません
            </p>
          ) : (
            <div className="flex flex-wrap gap-2 pt-1">
              {lookedUpWords.map((word) => (
                <button
                  key={word}
                  type="button"
                  onClick={() => setDictTarget({ word, sentence: '' })}
                  title="タップしてAI辞書を確認"
                  className="px-3.5 py-1.5 rounded-full bg-amber-50 hover:bg-amber-100 border border-amber-200/80 text-amber-900 text-xs font-bold transition active:scale-95"
                >
                  {word}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* 出題ターゲット単語リスト */}
        {selectedStory.usedTerms.length > 0 && (
          <section className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                ターゲット単語
              </h3>
              <span className="text-xs font-mono font-bold text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
                {selectedStory.usedTerms.length} 語
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedStory.usedTerms.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setDictTarget({ word: term, sentence: '' })}
                  title="タップしてAI辞書を確認"
                  className="px-3.5 py-1.5 rounded-full bg-blue-50 hover:bg-blue-100 border border-blue-200/80 text-blue-800 text-xs font-bold transition active:scale-95"
                >
                  {term}
                </button>
              ))}
            </div>
          </section>
        )}

        <DictionarySheet
          targetWord={dictTarget?.word ?? null}
          contextSentence={dictTarget?.sentence}
          settings={settings}
          decks={decks}
          cards={cards}
          onClose={() => setDictTarget(null)}
          onAddWordToDeck={onAddWordToDeck}
        />
      </div>
    );
  }

  // ==========================================
  // デッキ詳細（単語一覧・CEFRフィルタ・編集・AI辞書画面）
  // ==========================================
  if (selectedDeck) {
    const dueCount = deckCards.filter((c) => isCardDue(c)).length;
    const isFiltering = Boolean(highlightQuery.trim()) || cefrFilter !== 'ALL';

    return (
      <div className="space-y-4 pb-28 pt-1">
        <div className="flex items-center justify-between">
          <button
            onClick={() => {
              setSelectedDeckId(null);
              setHighlightQuery('');
              setCefrFilter('ALL');
            }}
            className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>ライブラリーに戻る</span>
          </button>

          {isFiltering && (
            <button
              type="button"
              onClick={() => {
                setHighlightQuery('');
                setCefrFilter('ALL');
              }}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg bg-slate-100"
            >
              全カードを表示 ({deckCards.length}語)
            </button>
          )}
        </div>

        <div className="bg-white border border-slate-200/80 rounded-3xl p-5 shadow-xs">
          <div className="flex items-start justify-between mb-3">
            <div className="flex-1 pr-3">
              <span className="text-[11px] font-bold text-blue-600 bg-blue-50 px-2.5 py-0.5 rounded-full inline-block mb-1.5">
                デッキ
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
                type="button"
                onClick={openDeckEditModal}
                className="p-2 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition"
                title="デッキを編集"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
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
                type="button"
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
            <span>このデッキを学習</span>
          </button>
        </div>

        {/* CEFRフィルタバー */}
        {deckCards.length > 0 && (
          <div className="bg-white border border-slate-200/80 rounded-2xl px-3.5 py-2.5 shadow-2xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-500">
                CEFR 絞り込み
              </span>
              {visibleCefrLevels.length === 0 && (
                <span className="text-[10px] text-slate-400">
                  単語をタップして辞書を開くとCEFRが付与されます
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => setCefrFilter('ALL')}
                className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition flex-shrink-0 ${
                  cefrFilter === 'ALL'
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                すべて{' '}
                <span className="font-mono opacity-75">{deckCards.length}</span>
              </button>

              {visibleCefrLevels.map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setCefrFilter(level)}
                  className={`px-3 py-1.5 rounded-full text-xs font-mono font-bold whitespace-nowrap transition flex-shrink-0 ${
                    cefrFilter === level
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/70'
                  }`}
                >
                  {level}{' '}
                  <span className="opacity-75">{deckCefrCounts[level]}</span>
                </button>
              ))}

              {(deckCefrCounts.UNSET > 0 || cefrFilter === 'UNSET') && (
                <button
                  type="button"
                  onClick={() => setCefrFilter('UNSET')}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition flex-shrink-0 ${
                    cefrFilter === 'UNSET'
                      ? 'bg-slate-700 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  未設定{' '}
                  <span className="font-mono opacity-75">
                    {deckCefrCounts.UNSET}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        <div className="space-y-2">
          {displayCards.length === 0 ? (
            <div className="text-center py-12 text-slate-400 text-xs bg-white rounded-2xl border border-dashed border-slate-200">
              {isFiltering ? '条件に一致するカードがありません' : 'カードがありません'}
            </div>
          ) : (
            displayCards.map((card) => {
              const stateBadge = getStateBadge(card.fsrs.state);
              const cardCefr = getCardCefr(card.term, cefrMap);

              return (
                <div
                  key={card.id}
                  onClick={() =>
                    setDictTarget({ word: card.term, sentence: '' })
                  }
                  title="タップしてAI辞書を表示・生成"
                  className="bg-white border border-slate-200/80 rounded-2xl p-3.5 flex items-center justify-between hover:border-blue-300 hover:shadow-xs cursor-pointer transition active:scale-[0.99]"
                >
                  <div className="flex-1 min-w-0 pr-3">
                    <div className="flex items-center flex-wrap gap-1.5 mb-1">
                      <span className="font-bold text-slate-900 text-sm">
                        {card.term}
                      </span>
                      <span
                        className={`text-[10px] px-2 py-0.2 rounded-full border font-medium ${stateBadge.color}`}
                      >
                        {stateBadge.label}
                      </span>
                      {cardCefr && (
                        <span className="text-[10px] font-mono px-2 py-0.2 rounded-full border font-bold bg-blue-50 text-blue-700 border-blue-200">
                          {cardCefr}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 truncate">
                      {card.definition}
                    </p>
                  </div>

                  <div
                    className="flex items-center space-x-1 flex-shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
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

        <DictionarySheet
          targetWord={dictTarget?.word ?? null}
          contextSentence={dictTarget?.sentence}
          settings={settings}
          decks={decks}
          cards={cards}
          onClose={() => setDictTarget(null)}
          onAddWordToDeck={onAddWordToDeck}
        />

        {/* デッキ編集モーダル */}
        {isEditingDeck && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-fade-in"
            onClick={closeDeckEditModal}
          >
            <div
              className="w-full max-w-md bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-2xl space-y-5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-base font-extrabold text-slate-900">
                  デッキを編集
                </h3>
                <button
                  type="button"
                  onClick={closeDeckEditModal}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition"
                  aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveDeckEdit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 px-1">
                    デッキ名
                  </label>
                  <input
                    type="text"
                    value={editDeckName}
                    onChange={(e) => setEditDeckName(e.target.value)}
                    placeholder="デッキ名を入力"
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-900 outline-none transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 px-1">
                    説明（任意）
                  </label>
                  <textarea
                    value={editDeckDescription}
                    onChange={(e) => setEditDeckDescription(e.target.value)}
                    placeholder="説明を入力..."
                    rows={3}
                    className="w-full bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-600 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 outline-none transition resize-none"
                  />
                </div>

                <div className="flex items-center justify-end space-x-2.5 pt-2">
                  <button
                    type="button"
                    onClick={closeDeckEditModal}
                    disabled={isSavingDeck}
                    className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition"
                  >
                    キャンセル
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingDeck}
                    className="px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm shadow-blue-600/20 transition active:scale-95"
                  >
                    {isSavingDeck ? '保存中...' : '保存する'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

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

  // ==========================================
  // ライブラリートップ（上：デッキ / 下：ストーリー）
  // ==========================================
  return (
    <div className="space-y-8 pb-28 pt-2">
      <div className="hidden md:block px-1">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          ライブラリ
        </h2>
      </div>

      {/* 上段セクション：デッキ */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
            デッキ
          </h3>
          {sortedDecks.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAllDecks((prev) => !prev)}
              className="w-9 h-9 rounded-full bg-slate-200/75 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition active:scale-95"
              aria-label={showAllDecks ? '折りたたむ' : 'すべてのデッキを表示'}
              title={showAllDecks ? '折りたたむ' : 'すべて表示'}
            >
              <ChevronRight
                className={`w-4 h-4 transition-transform duration-200 ${
                  showAllDecks ? 'rotate-90' : ''
                }`}
              />
            </button>
          )}
        </div>

        {sortedDecks.length === 0 ? (
          <div className="bg-slate-100/80 rounded-3xl p-8 text-center">
            <Layers className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700">
              デッキがありません
            </p>
            <p className="text-xs text-slate-400 mt-1">
              「新規作成」から単語セットを作成できます
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {visibleDecks.map((deck) => (
              <div
                key={deck.id}
                onClick={() => setSelectedDeckId(deck.id)}
                className="group bg-slate-100/85 hover:bg-slate-200/75 rounded-3xl px-5 py-4 flex items-center justify-between cursor-pointer transition-all active:scale-[0.99]"
              >
                <div className="flex items-start space-x-4 min-w-0 flex-1 pr-3">
                  <div className="pt-0.5 text-slate-700 flex-shrink-0">
                    <Layers className="w-5 h-5 stroke-[1.8]" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <h4 className="text-[15px] sm:text-base font-bold text-slate-900 truncate">
                      {deck.name}
                    </h4>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
                      <span>{formatDateTime(deck.createdAt)}</span>
                      <span>•</span>
                      <span>{deck.cardCount}語</span>
                    </div>
                  </div>
                </div>

                {deck.dueCount > 0 && (
                  <span className="text-[11px] font-bold bg-blue-600 text-white px-2.5 py-0.5 rounded-full flex-shrink-0">
                    復習 {deck.dueCount}
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 下段セクション：ストーリー */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
            ストーリー
          </h3>
          {sortedStories.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllStories((prev) => !prev)}
              className="w-9 h-9 rounded-full bg-slate-200/75 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition active:scale-95"
              aria-label={
                showAllStories ? '折りたたむ' : 'すべてのストーリーを表示'
              }
              title={showAllStories ? '折りたたむ' : 'すべて表示'}
            >
              <ChevronRight
                className={`w-4 h-4 transition-transform duration-200 ${
                  showAllStories ? 'rotate-90' : ''
                }`}
              />
            </button>
          )}
        </div>

        {sortedStories.length === 0 ? (
          <div className="bg-slate-100/80 rounded-3xl p-8 text-center">
            <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-bold text-slate-700">
              ストーリーがありません
            </p>
            <p className="text-xs text-slate-400 mt-1">
              「新規作成」のストーリー生成から作成できます
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {visibleStories.map((story) => {
              const { rate } = calculateStoryComprehensionRate(story);
              return (
                <div
                  key={story.id}
                  onClick={() => setSelectedStoryId(story.id)}
                  className="group bg-slate-100/85 hover:bg-slate-200/75 rounded-3xl px-5 py-4 flex items-start justify-between cursor-pointer transition-all active:scale-[0.99]"
                >
                  <div className="flex items-start space-x-3.5 min-w-0 flex-1 pr-2">
                    <div className="pt-0.5 text-slate-700 flex-shrink-0">
                      <BookOpen className="w-5 h-5 stroke-[1.8]" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <h4 className="text-[15px] font-bold text-slate-900 truncate">
                        {story.titleEn}
                      </h4>
                      <p className="text-xs text-slate-600 truncate mt-0.5">
                        {story.titleJa}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-400 mt-1.5">
                        <span>{formatDateTime(story.createdAt)}</span>
                        <span>•</span>
                        <span
                          className={`font-mono font-bold ${
                            rate >= 96
                              ? 'text-emerald-600'
                              : rate >= 85
                              ? 'text-blue-600'
                              : 'text-amber-600'
                          }`}
                        >
                          理解率 {rate}%
                        </span>
                        {story.cefrLevel && (
                          <>
                            <span>•</span>
                            <span className="font-mono font-bold text-slate-600">
                              {story.cefrLevel}
                            </span>
                          </>
                        )}
                        {typeof story.measuredWpm === 'number' &&
                          story.measuredWpm > 0 && (
                            <>
                              <span>•</span>
                              <span className="font-mono font-bold text-slate-600">
                                {story.measuredWpm} WPM
                              </span>
                            </>
                          )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (
                        confirm(`ストーリー「${story.titleEn}」を削除しますか？`)
                      ) {
                        onDeleteStory(story.id);
                      }
                    }}
                    className="p-1.5 -mr-1 text-slate-400 hover:text-rose-600 hover:bg-white/80 rounded-xl transition flex-shrink-0"
                    title="ストーリーを削除"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
