import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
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
  zIndexClass?: string;
}

export const DictionarySheet: React.FC<DictionarySheetProps> = ({
  targetWord,
  contextSentence = '',
  settings,
  decks,
  cards,
  onClose,
  onAddWordToDeck,
  zIndexClass = 'z-50',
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

  // ドラッグ・フェードアウト用ステート
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const dragStartYRef = useRef<number | null>(null);

  // 最新の settings を ref で保持（5秒ごとの利用時間更新による再生成を防止）
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const dismissWithFade = useCallback(() => {
    if (isClosing) return;
    setIsClosing(true);
    setDragY(220);
    window.setTimeout(() => {
      setIsClosing(false);
      setDragY(0);
      onClose();
    }, 200);
  }, [isClosing, onClose]);

  const handleSheetPointerDown = (e: React.PointerEvent) => {
    if (isClosing) return;
    dragStartYRef.current = e.clientY;
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handleSheetPointerMove = (e: React.PointerEvent) => {
    if (!isDragging || dragStartYRef.current === null) return;
    const dy = e.clientY - dragStartYRef.current;
    setDragY(Math.max(0, dy));
  };

  const handleSheetPointerUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    dragStartYRef.current = null;

    if (dragY > 65) {
      dismissWithFade();
    } else {
      setDragY(0);
    }
  };

  useEffect(() => {
    if (!targetWord) {
      setDragY(0);
      setIsDragging(false);
      setIsClosing(false);
      return;
    }

    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;

    html.style.overflow = 'hidden';
    body.style.overflow = 'hidden';

    const preventBgTouchMove = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-dict-sheet-content]')) {
        e.preventDefault();
      }
    };

    document.addEventListener('touchmove', preventBgTouchMove, {
      passive: false,
    });

    return () => {
      document.removeEventListener('touchmove', preventBgTouchMove);
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, [targetWord]);

  // decksの同期完了・削除・追加時に、selectedDeckIdが常に有効なデッキを指すよう同期
  useEffect(() => {
    if (decks.length === 0) {
      if (selectedDeckId !== '') {
        setSelectedDeckId('');
      }
      return;
    }
    const isValid = decks.some((d) => d.id === selectedDeckId);
    if (!isValid) {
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

    lookupWordWithGemini(targetWord, contextSentence, settingsRef.current)
      .then((res) => {
        if (cancelled) return;
        setEntry(res.entry);
        setFromCache(res.entry ? res.fromCache : false);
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
  }, [targetWord, contextSentence, settings.geminiApiKey]);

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

    const validDeckId = decks.some((d) => d.id === selectedDeckId)
      ? selectedDeckId
      : decks[0]?.id;

    onAddWordToDeck(term, def, validDeckId);
    setJustAdded(true);
  };

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-end sm:items-center justify-center bg-slate-900/30 backdrop-blur-2xs p-0 sm:p-4 animate-fade-in overscroll-none touch-none`}
      onClick={dismissWithFade}
    >
      <div
        data-dict-sheet-content
        style={{
          transform: `translate3d(0, ${dragY}px, 0)`,
          opacity: isClosing ? 0 : 1,
          transition: isDragging
            ? 'none'
            : 'transform 0.2s cubic-bezier(0.2, 0.85, 0.35, 1), opacity 0.2s ease-out',
        }}
        className="w-full max-w-lg bg-slate-50 border border-slate-200 rounded-t-3xl sm:rounded-3xl px-5 sm:px-6 pt-2.5 pb-5 sm:pb-6 shadow-2xl space-y-4 overscroll-contain touch-auto max-h-[85dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 上部ドラッグハンドル（グレー） */}
        <div
          onPointerDown={handleSheetPointerDown}
          onPointerMove={handleSheetPointerMove}
          onPointerUp={handleSheetPointerUp}
          onPointerCancel={handleSheetPointerUp}
          title="下にスワイプして閉じる"
          className="flex justify-center pt-0.5 pb-1 cursor-grab active:cursor-grabbing touch-none"
        >
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        <div className="flex items-start justify-between gap-3 px-1">
          <div className="min-w-0">
            <div className="flex items-center space-x-2.5 flex-wrap gap-y-1">
              <h3 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight truncate">
                {entry?.displayWord || targetWord}
              </h3>

              <button
                type="button"
                onClick={() =>
                  playWebSpeech(
                    entry?.displayWord || targetWord,
                    settings.speechRate
                  )
                }
                className="p-2 rounded-full bg-white border border-slate-200/80 hover:bg-blue-50 text-slate-700 hover:text-blue-600 shadow-2xs transition flex-shrink-0"
                aria-label="発音を再生"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>

            {entry && (
              <div className="flex items-center space-x-2 mt-1.5 flex-wrap gap-y-1">
                {entry.partOfSpeech && (
                  <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-white border border-slate-200/80 text-slate-600">
                    {entry.partOfSpeech}
                  </span>
                )}
                {entry.cefr && (
                  <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200/80 text-blue-700">
                    {entry.cefr}
                  </span>
                )}
                <span
                  title={fromCache ? '保存済み辞書' : 'Gemini新規生成'}
                  className="inline-flex items-center space-x-1 text-[11px] font-bold text-slate-400"
                >
                  {fromCache ? (
                    <>
                      <Database className="w-3 h-3 text-emerald-500" />
                      <span>保存済み</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3 text-blue-500" />
                      <span>AI生成</span>
                    </>
                  )}
                </span>
              </div>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="bg-white border border-slate-200/80 rounded-2xl py-10 flex flex-col items-center justify-center space-y-2.5 text-slate-500">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span className="text-xs font-bold">辞書を引いています...</span>
          </div>
        ) : error ? (
          <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-start space-x-2.5 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        ) : (
          entry && (
            <div className="space-y-3">
              <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs space-y-1.5">
                <div className="text-[11px] font-bold text-blue-600 tracking-wide">
                  意味
                </div>
                <p className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
                  {entry.meaningJa}
                </p>
              </div>

              {entry.nuanceJa && (
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-400 tracking-wide">
                    ニュアンス
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {entry.nuanceJa}
                  </p>
                </div>
              )}

              {onAddWordToDeck && (
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 shadow-2xs space-y-3">
                  <div className="text-[11px] font-bold text-slate-400 tracking-wide">
                    単語帳へ登録
                  </div>

                  {existingCardInfo && !justAdded ? (
                    <div className="flex items-center justify-between bg-slate-100/80 rounded-xl px-3.5 py-3 text-xs">
                      <div className="flex items-center space-x-2 text-slate-800 font-bold min-w-0">
                        <BookMarked className="w-4 h-4 text-blue-600 flex-shrink-0" />
                        <span className="truncate">
                          「{existingCardInfo.deckName}」に登録済み
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-500 truncate max-w-[40%] ml-2">
                        {existingCardInfo.card.definition}
                      </span>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <label className="block text-[10px] font-bold text-slate-500 px-1">
                            表面
                          </label>
                          <input
                            type="text"
                            value={draftTerm}
                            onChange={(e) => setDraftTerm(e.target.value)}
                            disabled={justAdded}
                            placeholder="表面（英単語）"
                            className="w-full bg-slate-50 border border-slate-200 focus:bg-white disabled:opacity-70 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 outline-none focus:border-blue-600 transition"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[10px] font-bold text-slate-500 px-1">
                            裏面
                          </label>
                          <input
                            type="text"
                            value={draftDefinition}
                            onChange={(e) => setDraftDefinition(e.target.value)}
                            disabled={justAdded}
                            placeholder="裏面（意味）"
                            className="w-full bg-slate-50 border border-slate-200 focus:bg-white disabled:opacity-70 rounded-xl px-3 py-2 text-xs font-medium text-slate-900 outline-none focus:border-blue-600 transition"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-0.5">
                        {decks.length > 0 ? (
                          <select
                            value={selectedDeckId}
                            onChange={(e) => setSelectedDeckId(e.target.value)}
                            disabled={justAdded}
                            className="flex-1 min-w-0 bg-slate-50 border border-slate-200 disabled:opacity-70 rounded-xl px-3 py-2.5 text-xs font-bold text-slate-800 outline-none focus:border-blue-600"
                          >
                            {decks.map((d) => (
                              <option key={d.id} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="flex-1 text-xs text-slate-500 px-1 truncate">
                            新規デッキ「AI辞書から追加」に保存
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
                              : 'bg-[#B5DCFF] hover:bg-[#9BC6F0] disabled:bg-slate-200 disabled:text-slate-400 text-white shadow-xs active:scale-95'
                          }`}
                        >
                          {justAdded ? (
                            <>
                              <Check className="w-4 h-4" />
                              <span>追加済み</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-4 h-4" />
                              <span>追加する</span>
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
