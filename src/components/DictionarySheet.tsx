import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Volume2,
  Loader2,
  Plus,
  Check,
  Sparkles,
  Database,
  AlertCircle,
  BookMarked,
} from 'lucide-react';
import type { AppSettings, Deck, DictionaryEntry, Flashcard } from '../types';
import {
  lookupWordWithGemini,
  normalizeDictionaryWord,
} from '../services/dictionaryService';
import { playWebSpeech } from '../services/ttsService';

interface DictionarySheetProps {
  targetWord: string | null;
  contextSentence?: string;
  settings: AppSettings;
  decks: Deck[];
  cards: Flashcard[];
  onClose: () => void;
  onAddWordToDeck?: (term: string, definition: string, deckId?: string) => void;
}

export const DictionarySheet: React.FC<DictionarySheetProps> = ({
  targetWord,
  contextSentence = '',
  settings,
  decks,
  cards,
  onClose,
  onAddWordToDeck,
}) => {
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [draftTerm, setDraftTerm] = useState('');
  const [draftDefinition, setDraftDefinition] = useState('');
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    decks[0]?.id || ''
  );
  const [justAdded, setJustAdded] = useState(false);

  useEffect(() => {
    if (!selectedDeckId && decks.length > 0) {
      setSelectedDeckId(decks[0].id);
    }
  }, [decks, selectedDeckId]);

  useEffect(() => {
    if (!targetWord) {
      setEntry(null);
      setError(null);
      setJustAdded(false);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);
    setJustAdded(false);

    lookupWordWithGemini(targetWord, contextSentence, settings)
      .then((res) => {
        if (cancelled) return;
        setEntry(res.entry);
        setFromCache(res.fromCache);
        setDraftTerm(res.entry.displayWord);
        setDraftDefinition(res.entry.meaningJa);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err?.message || '辞書の取得に失敗しました');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetWord, contextSentence, settings]);

  const existingCardInfo = useMemo(() => {
    if (!targetWord) return null;
    const normTarget = normalizeDictionaryWord(entry?.displayWord || targetWord);
    const normRaw = normalizeDictionaryWord(targetWord);

    const found = cards.find((c) => {
      const normCard = normalizeDictionaryWord(c.term);
      return normCard === normTarget || normCard === normRaw;
    });

    if (!found) return null;
    const deckName =
      decks.find((d) => d.id === found.deckId)?.name || '単語帳';
    return { card: found, deckName };
  }, [targetWord, entry, cards, decks]);

  if (!targetWord) return null;

  const handleAddCard = () => {
    if (!onAddWordToDeck || justAdded) return;
    const term = draftTerm.trim();
    const def = draftDefinition.trim();
    if (!term || !def) return;

    onAddWordToDeck(term, def, selectedDeckId || undefined);
    setJustAdded(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/35 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[85dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center space-x-2 flex-wrap gap-y-1">
              <h3 className="text-2xl font-black text-slate-900 tracking-tight">
                {entry?.displayWord || targetWord}
              </h3>
              {entry?.phonetic && (
                <span className="text-xs font-mono text-slate-500">
                  {entry.phonetic}
                </span>
              )}
              <button
                type="button"
                onClick={() =>
                  playWebSpeech(
                    entry?.displayWord || targetWord,
                    settings.speechRate
                  )
                }
                className="p-1.5 rounded-full bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-600 transition"
                aria-label="発音を再生"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>

            {entry && (
              <div className="flex items-center space-x-2 mt-1">
                {entry.partOfSpeech && (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                    {entry.partOfSpeech}
                  </span>
                )}
                <span className="inline-flex items-center space-x-1 text-[10px] font-bold text-slate-400">
                  {fromCache ? (
                    <>
                      <Database className="w-3 h-3 text-emerald-500" />
                      <span>保存済み辞書</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3 text-blue-500" />
                      <span>Gemini 生成・保存完了</span>
                    </>
                  )}
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition flex-shrink-0"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* コンテンツ本体 */}
        {isLoading ? (
          <div className="py-10 flex flex-col items-center justify-center text-slate-500 space-y-2.5">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span className="text-xs font-bold">
              AI辞書を検索・生成しています...
            </span>
          </div>
        ) : error ? (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start space-x-2.5 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        ) : (
          entry && (
            <div className="space-y-4">
              {/* 意味 */}
              <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-4">
                <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mb-1">
                  意味
                </div>
                <p className="text-base font-extrabold text-slate-900">
                  {entry.meaningJa}
                </p>
              </div>

              {/* コアイメージ・ニュアンス */}
              {entry.nuanceJa && (
                <div className="space-y-1">
                  <div className="text-[11px] font-bold text-slate-400">
                    ニュアンス・解説
                  </div>
                  <p className="text-xs sm:text-[13px] text-slate-700 leading-relaxed">
                    {entry.nuanceJa}
                  </p>
                </div>
              )}

              {/* 例文 */}
              {entry.exampleEn && (
                <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3.5 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-slate-400">
                      例文
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        playWebSpeech(entry.exampleEn, settings.speechRate)
                      }
                      className="text-slate-400 hover:text-blue-600 transition"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs sm:text-sm font-semibold text-slate-800 leading-relaxed">
                    {entry.exampleEn}
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    {entry.exampleJa}
                  </p>
                </div>
              )}

              {/* 類義語 */}
              {entry.synonyms.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-400 mr-1">
                    類義語:
                  </span>
                  {entry.synonyms.map((syn) => (
                    <span
                      key={syn}
                      className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700"
                    >
                      {syn}
                    </span>
                  ))}
                </div>
              )}

              {/* 単語帳ステータス＆ワンタップ登録 */}
              {onAddWordToDeck && (
                <div className="pt-3 border-t border-slate-100">
                  {existingCardInfo && !justAdded ? (
                    <div className="flex items-center justify-between bg-slate-100/80 rounded-2xl px-4 py-3 text-xs">
                      <div className="flex items-center space-x-2 text-slate-700 font-bold">
                        <BookMarked className="w-4 h-4 text-blue-600 flex-shrink-0" />
                        <span>「{existingCardInfo.deckName}」に登録済み</span>
                      </div>
                      <span className="text-[11px] text-slate-500 truncate max-w-[40%]">
                        {existingCardInfo.card.definition}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2.5 bg-slate-50 border border-slate-200/80 rounded-2xl p-3">
                      <div className="text-[11px] font-bold text-slate-500">
                        フラッシュカードに登録（表面・裏面を編集可）
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={draftTerm}
                          onChange={(e) => setDraftTerm(e.target.value)}
                          placeholder="表面（英単語）"
                          className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-blue-600"
                        />
                        <input
                          type="text"
                          value={draftDefinition}
                          onChange={(e) => setDraftDefinition(e.target.value)}
                          placeholder="裏面（意味）"
                          className="bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600"
                        />
                      </div>

                      <div className="flex items-center gap-2">
                        {decks.length > 0 ? (
                          <select
                            value={selectedDeckId}
                            onChange={(e) => setSelectedDeckId(e.target.value)}
                            className="flex-1 bg-white border border-slate-200 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none"
                          >
                            {decks.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="flex-1 text-[11px] text-slate-500 px-1">
                            新規デッキ「AI辞書から追加」を作成して保存
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={handleAddCard}
                          disabled={
                            justAdded ||
                            !draftTerm.trim() ||
                            !draftDefinition.trim()
                          }
                          className={`px-4 py-2.5 rounded-xl text-xs font-bold flex items-center space-x-1.5 transition flex-shrink-0 ${
                            justAdded
                              ? 'bg-emerald-600 text-white'
                              : 'bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white shadow-xs active:scale-95'
                          }`}
                        >
                          {justAdded ? (
                            <>
                              <Check className="w-4 h-4" />
                              <span>登録しました</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-4 h-4" />
                              <span>単語帳へ追加</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
};
