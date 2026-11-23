import React, { useState, useMemo, useRef } from 'react';
import { State } from 'ts-fsrs';
import {
  Network,
  Sparkles,
  Play,
  ArrowLeft,
  Eye,
  EyeOff,
  Volume2,
  Loader2,
  Square,
  Settings,
  ChevronRight,
  ChevronLeft,
} from 'lucide-react';
import type { Flashcard, AppSettings, CustomStudySession } from '../types';
import { PREFIX_MASTER, SUFFIX_MASTER, AFFIX_MAP } from '../data/affixMaster';
import { enrichCardWithEtymology } from '../services/etymologyService';
import { playTTS } from '../services/ttsService';

interface EtymologyTabProps {
  cards: Flashcard[];
  settings: AppSettings;
  onCardUpdated: (card: Flashcard) => void;
  onStartCustomStudy: (session: CustomStudySession) => void;
  onNavigateToSettings: () => void;
}

type MorphemeCategory = 'suffix' | 'root' | 'prefix';

interface MorphemeHub {
  id: string;
  category: MorphemeCategory;
  label: string;
  meaning: string;
  subTag?: string;
  cards: Flashcard[];
  masteredCount: number;
}

const PAGE_SIZE = 12; // 2D放射状マップでノードが重ならない最適上限数

export const EtymologyTab: React.FC<EtymologyTabProps> = ({
  cards,
  settings,
  onCardUpdated,
  onStartCustomStudy,
  onNavigateToSettings,
}) => {
  const [category, setCategory] = useState<MorphemeCategory>('suffix');
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);

  // マップ上の穴埋めクイズ状態（true = 日本語訳のみ表示、タップで英語解放）
  const [isQuizMode, setIsQuizMode] = useState(true);
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());
  const [focusedCardId, setFocusedCardId] = useState<string | null>(null);
  const [playingCardId, setPlayingCardId] = useState<string | null>(null);

  // 未解析カードの一括解析ステート
  const [isBatchAnalyzing, setIsBatchAnalyzing] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ current: 0, total: 0 });
  const abortBatchRef = useRef(false);

  const hasApiKey = Boolean(
    settings.geminiApiKey?.trim() ||
      settings.googleCloudApiKey?.trim() ||
      settings.openaiApiKey?.trim()
  );

  // 未解析のカード一覧
  const unanalyzedCards = useMemo(
    () => cards.filter((c) => c.etymology === undefined),
    [cards]
  );

  // カテゴリごとのハブ集計
  const hubs = useMemo<MorphemeHub[]>(() => {
    const analyzableCards = cards.filter((c) => c.etymology?.isAnalyzable);

    if (category === 'suffix') {
      return SUFFIX_MASTER.map((def) => {
        const matched = analyzableCards.filter((c) =>
          c.etymology?.suffixIds.includes(def.id)
        );
        const masteredCount = matched.filter(
          (c) => c.fsrs.state === State.Review
        ).length;
        return {
          id: def.id,
          category: 'suffix' as const,
          label: def.label,
          meaning: def.meaning,
          subTag: def.pos,
          cards: matched,
          masteredCount,
        };
      })
        .filter((h) => h.cards.length > 0)
        .sort((a, b) => b.cards.length - a.cards.length);
    }

    if (category === 'prefix') {
      return PREFIX_MASTER.map((def) => {
        const matched = analyzableCards.filter((c) =>
          c.etymology?.prefixIds.includes(def.id)
        );
        const masteredCount = matched.filter(
          (c) => c.fsrs.state === State.Review
        ).length;
        return {
          id: def.id,
          category: 'prefix' as const,
          label: def.label,
          meaning: def.meaning,
          cards: matched,
          masteredCount,
        };
      })
        .filter((h) => h.cards.length > 0)
        .sort((a, b) => b.cards.length - a.cards.length);
    }

    // 語根（Root）の集計
    const rootMap = new Map<
      string,
      { meaning: string; origin?: string; cards: Flashcard[] }
    >();

    for (const card of analyzableCards) {
      const roots = card.etymology?.roots || [];
      const seenKeys = new Set<string>();
      for (const r of roots) {
        if (!r.canonicalKey || seenKeys.has(r.canonicalKey)) continue;
        seenKeys.add(r.canonicalKey);

        const existing = rootMap.get(r.canonicalKey);
        if (existing) {
          existing.cards.push(card);
        } else {
          rootMap.set(r.canonicalKey, {
            meaning: r.meaning,
            origin: r.origin,
            cards: [card],
          });
        }
      }
    }

    return Array.from(rootMap.entries())
      .map(([key, val]) => ({
        id: key,
        category: 'root' as const,
        label: key,
        meaning: val.meaning,
        subTag: val.origin,
        cards: val.cards,
        masteredCount: val.cards.filter((c) => c.fsrs.state === State.Review)
          .length,
      }))
      .sort((a, b) => b.cards.length - a.cards.length);
  }, [cards, category]);

  const selectedHub = useMemo(
    () => hubs.find((h) => h.id === selectedHubId) || null,
    [hubs, selectedHubId]
  );

  // 一括解析の実行
  const handleRunBatchAnalysis = async () => {
    if (!hasApiKey || unanalyzedCards.length === 0 || isBatchAnalyzing) return;

    abortBatchRef.current = false;
    setIsBatchAnalyzing(true);
    const targets = [...unanalyzedCards];
    setBatchProgress({ current: 0, total: targets.length });

    for (let i = 0; i < targets.length; i++) {
      if (abortBatchRef.current) break;
      try {
        const updated = await enrichCardWithEtymology(targets[i], settings);
        onCardUpdated(updated);
      } catch (err) {
        console.error('語源解析エラー:', targets[i].term, err);
      }
      setBatchProgress({ current: i + 1, total: targets.length });
    }

    setIsBatchAnalyzing(false);
  };

  const handleStopBatch = () => {
    abortBatchRef.current = true;
  };

  const handleOpenHub = (hubId: string) => {
    setSelectedHubId(hubId);
    setPageIndex(0);
    setRevealedIds(new Set());
    setFocusedCardId(null);
  };

  const handleNodeClick = async (card: Flashcard) => {
    setFocusedCardId(card.id);

    if (isQuizMode && !revealedIds.has(card.id)) {
      setRevealedIds((prev) => new Set(prev).add(card.id));
    }

    setPlayingCardId(card.id);
    try {
      await playTTS(card.term, settings);
    } finally {
      setPlayingCardId(null);
    }
  };

  // FSRS状態に応じたノードカラー
  const getNodeStateStyle = (state: State) => {
    switch (state) {
      case State.Review:
        return 'border-emerald-300 bg-emerald-50/70 text-emerald-950';
      case State.Relearning:
        return 'border-rose-300 bg-rose-50/70 text-rose-950';
      case State.Learning:
        return 'border-amber-300 bg-amber-50/70 text-amber-950';
      default:
        return 'border-blue-200 bg-white text-slate-900';
    }
  };

  // =========================================================
  // 2. タップ展開後の「2D放射状マインドマップ」ビュー
  // =========================================================
  if (selectedHub) {
    const totalPages = Math.max(
      1,
      Math.ceil(selectedHub.cards.length / PAGE_SIZE)
    );
    const safePage = Math.min(pageIndex, totalPages - 1);
    const visibleCards = selectedHub.cards.slice(
      safePage * PAGE_SIZE,
      (safePage + 1) * PAGE_SIZE
    );
    const unmasteredCards = selectedHub.cards.filter(
      (c) => c.fsrs.state !== State.Review
    );
    const focusedCard =
      visibleCards.find((c) => c.id === focusedCardId) || null;

    const categoryTitle =
      selectedHub.category === 'suffix'
        ? '接尾辞'
        : selectedHub.category === 'prefix'
        ? '接頭辞'
        : '語根';

    return (
      <div className="space-y-4 pb-24 pt-1">
        {/* 上部ナビゲーション */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setSelectedHubId(null)}
            className="flex items-center space-x-1 text-xs text-blue-600 hover:text-blue-700 font-bold py-1.5 px-2 -ml-2 rounded-xl transition hover:bg-blue-50"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>一覧に戻る</span>
          </button>

          {/* 穴埋め想起モード切替 */}
          <button
            type="button"
            onClick={() => {
              setIsQuizMode((prev) => !prev);
              setRevealedIds(new Set());
            }}
            className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold border transition ${
              isQuizMode
                ? 'bg-slate-900 text-white border-slate-900 shadow-2xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
          >
            {isQuizMode ? (
              <>
                <EyeOff className="w-3.5 h-3.5" />
                <span>穴埋め想起: ON</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>すべて表示中</span>
              </>
            )}
          </button>
        </div>

        {/* 2D 放射状マインドマップキャンバス */}
        <div className="bg-white border border-slate-200/90 rounded-3xl p-3 sm:p-4 shadow-xs">
          <div className="relative w-full aspect-square max-w-[520px] mx-auto select-none">
            {/* SVG 接続ライン層 */}
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 w-full h-full pointer-events-none"
            >
              {visibleCards.map((card, idx) => {
                const angle =
                  (2 * Math.PI * idx) / visibleCards.length - Math.PI / 2;
                const radius = 37;
                const x = 50 + radius * Math.cos(angle);
                const y = 50 + radius * Math.sin(angle);
                const isFocused = card.id === focusedCardId;

                return (
                  <line
                    key={card.id}
                    x1="50"
                    y1="50"
                    x2={x}
                    y2={y}
                    stroke={isFocused ? '#2563eb' : '#cbd5e1'}
                    strokeWidth={isFocused ? '0.7' : '0.45'}
                    strokeDasharray={
                      isQuizMode && !revealedIds.has(card.id) ? '1.2 1.2' : 'none'
                    }
                  />
                );
              })}
            </svg>

            {/* 中心ハブノード */}
            <div
              style={{ left: '50%', top: '50%' }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-20 w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-slate-900 text-white shadow-lg shadow-slate-900/20 border-4 border-white flex flex-col items-center justify-center text-center p-2"
            >
              <span className="text-[9px] font-bold uppercase tracking-wider text-slate-400">
                {categoryTitle}
                {selectedHub.subTag ? ` · ${selectedHub.subTag}` : ''}
              </span>
              <span className="text-sm sm:text-base font-black tracking-tight leading-tight mt-0.5 break-all">
                {selectedHub.label}
              </span>
              <span className="text-[10px] text-slate-300 mt-1 line-clamp-2 leading-tight px-1">
                {selectedHub.meaning}
              </span>
            </div>

            {/* 周囲の放射状単語ノード */}
            {visibleCards.map((card, idx) => {
              const angle =
                (2 * Math.PI * idx) / visibleCards.length - Math.PI / 2;
              const radius = 37;
              const leftPct = 50 + radius * Math.cos(angle);
              const topPct = 50 + radius * Math.sin(angle);

              const isRevealed = !isQuizMode || revealedIds.has(card.id);
              const isFocused = card.id === focusedCardId;
              const stateStyle = getNodeStateStyle(card.fsrs.state);

              return (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => handleNodeClick(card)}
                  style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 z-10 max-w-[104px] sm:max-w-[126px] px-2.5 py-1.5 rounded-2xl border text-center shadow-xs transition-all active:scale-95 ${stateStyle} ${
                    isFocused
                      ? 'ring-2 ring-blue-600 scale-105 z-30 shadow-md'
                      : 'hover:scale-105'
                  }`}
                >
                  {isRevealed ? (
                    <>
                      <div className="text-[11px] sm:text-xs font-extrabold truncate">
                        {card.term}
                      </div>
                      <div className="text-[9px] text-slate-500 truncate">
                        {card.definition}
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[10px] sm:text-[11px] font-bold text-slate-800 line-clamp-2 leading-tight">
                        {card.definition}
                      </div>
                      <div className="text-[9px] font-mono font-bold text-blue-600 mt-0.5">
                        ？？？
                      </div>
                    </>
                  )}
                </button>
              );
            })}
          </div>

          {/* ページネーション（12語を超える場合） */}
          {totalPages > 1 && (
            <div className="flex items-center justify-center space-x-3 pt-2 border-t border-slate-100 mt-2">
              <button
                type="button"
                disabled={safePage === 0}
                onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                className="p-1.5 rounded-lg text-slate-600 disabled:opacity-30 hover:bg-slate-100"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono font-bold text-slate-500">
                {safePage + 1} / {totalPages} グループ (全{selectedHub.cards.length}語)
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages - 1}
                onClick={() =>
                  setPageIndex((p) => Math.min(totalPages - 1, p + 1))
                }
                className="p-1.5 rounded-lg text-slate-600 disabled:opacity-30 hover:bg-slate-100"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* タップした単語の詳細＆別の形態素への乗り換えカード */}
        {focusedCard && (
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs space-y-2.5 animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-base font-black text-slate-900">
                  {focusedCard.term}
                </h4>
                <p className="text-xs text-slate-600">
                  {focusedCard.definition}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleNodeClick(focusedCard)}
                className={`p-2.5 rounded-full border border-slate-200 transition ${
                  playingCardId === focusedCard.id
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>

            {focusedCard.etymology?.nuanceNote && (
              <p className="text-xs text-slate-700 bg-slate-50 rounded-xl px-3 py-2 border border-slate-100">
                {focusedCard.etymology.nuanceNote}
              </p>
            )}

            {/* 構成パーツバッジ（タップで他のハブへ中心を乗り換え） */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {focusedCard.etymology?.prefixIds.map((pid) => {
                const def = AFFIX_MAP.get(pid);
                if (!def) return null;
                return (
                  <button
                    key={pid}
                    type="button"
                    onClick={() => {
                      setCategory('prefix');
                      handleOpenHub(pid);
                    }}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200/70 hover:bg-indigo-100 transition"
                  >
                    接頭辞: {def.label}
                  </button>
                );
              })}

              {focusedCard.etymology?.roots.map((r) => (
                <button
                  key={r.canonicalKey}
                  type="button"
                  onClick={() => {
                    setCategory('root');
                    handleOpenHub(r.canonicalKey);
                  }}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200/70 hover:bg-amber-100 transition"
                >
                  語根: {r.surfaceForm} ({r.meaning})
                </button>
              ))}

              {focusedCard.etymology?.suffixIds.map((sid) => {
                const def = AFFIX_MAP.get(sid);
                if (!def) return null;
                return (
                  <button
                    key={sid}
                    type="button"
                    onClick={() => {
                      setCategory('suffix');
                      handleOpenHub(sid);
                    }}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/70 hover:bg-emerald-100 transition"
                  >
                    接尾辞: {def.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 3Dスワイプ特訓起動ボタン */}
        <div className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() =>
              onStartCustomStudy({
                title: `${selectedHub.label} (${selectedHub.meaning})`,
                hintBadge: `${categoryTitle}: ${selectedHub.label} · ${selectedHub.meaning}`,
                cards: selectedHub.cards,
                reverseCard: true,
              })
            }
            className="w-full py-3.5 px-4 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm shadow-md shadow-blue-600/20 flex items-center justify-center space-x-2 transition active:scale-98"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>
              「{selectedHub.label}」を3Dカードで特訓する（{selectedHub.cards.length}語）
            </span>
          </button>

          {unmasteredCards.length > 0 &&
            unmasteredCards.length < selectedHub.cards.length && (
              <button
                type="button"
                onClick={() =>
                  onStartCustomStudy({
                    title: `${selectedHub.label} (未定着のみ)`,
                    hintBadge: `${categoryTitle}: ${selectedHub.label} · ${selectedHub.meaning}`,
                    cards: unmasteredCards,
                    reverseCard: true,
                  })
                }
                className="w-full py-3 px-4 rounded-2xl bg-white hover:bg-slate-100 text-slate-800 border border-slate-200 font-bold text-xs flex items-center justify-center space-x-1.5 transition active:scale-98"
              >
                <span>未定着の単語だけ特訓する（{unmasteredCards.length}語）</span>
              </button>
            )}
        </div>
      </div>
    );
  }

  // =========================================================
  // 1. 初期画面：ハブ一覧ビュー（段階的開示）
  // =========================================================
  return (
    <div className="space-y-4 pb-24 pt-1">
      <div className="hidden md:block px-1">
        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
          語源マップ
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          接尾辞・語根・接頭辞をタップして展開し、日本語訳から英単語を組み立てる3D特訓ができます
        </p>
      </div>

      {/* モード切り替えスイッチャー [ 接尾辞 | 語根 | 接頭辞 ] */}
      <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-1 rounded-2xl">
        {(
          [
            { key: 'suffix', label: '接尾辞' },
            { key: 'root', label: '語根' },
            { key: 'prefix', label: '接頭辞' },
          ] as { key: MorphemeCategory; label: string }[]
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setCategory(tab.key)}
            className={`py-2 rounded-xl text-xs font-bold transition-all ${
              category === tab.key
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 未解析カードの一括解析バナー */}
      {unanalyzedCards.length > 0 && (
        <div className="bg-white border border-slate-200/90 rounded-2xl p-4 shadow-2xs flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center space-x-1.5 text-xs font-bold text-slate-900">
              <Sparkles className="w-4 h-4 text-blue-600 flex-shrink-0" />
              <span>未解析の単語が {unanalyzedCards.length} 語あります</span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {hasApiKey
                ? 'LLMで語源と活用形を自動分解してマップに追加します'
                : '設定画面で Gemini または OpenAI のAPIキーを入力してください'}
            </p>
          </div>

          {!hasApiKey ? (
            <button
              type="button"
              onClick={onNavigateToSettings}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center space-x-1 flex-shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>設定へ</span>
            </button>
          ) : isBatchAnalyzing ? (
            <button
              type="button"
              onClick={handleStopBatch}
              className="px-3 py-2 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 text-xs font-bold flex items-center space-x-1.5 flex-shrink-0"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span className="font-mono">
                {batchProgress.current}/{batchProgress.total}
              </span>
              <Square className="w-3 h-3 fill-rose-600" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleRunBatchAnalysis}
              className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex-shrink-0 transition active:scale-95"
            >
              一括解析
            </button>
          )}
        </div>
      )}

      {/* ハブ一覧グリッド */}
      {hubs.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-3xl border border-dashed border-slate-200 p-6">
          <Network className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">
            表示できるマップデータがまだありません
          </p>
          <p className="text-xs text-slate-400 mt-1">
            単語を追加するか、上の「一括解析」を実行するとハブが自動生成されます
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {hubs.map((hub) => {
            const masteryPct = Math.round(
              (hub.masteredCount / hub.cards.length) * 100
            );

            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => handleOpenHub(hub.id)}
                className="group bg-white hover:bg-blue-50/40 border border-slate-200/90 hover:border-blue-300 rounded-2xl p-3.5 text-left transition-all active:scale-[0.98] shadow-2xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <span className="text-[10px] font-bold text-slate-400">
                      {hub.subTag || (category === 'root' ? '語根' : '接頭辞')}
                    </span>
                    <span className="text-[11px] font-mono font-extrabold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full">
                      {hub.cards.length}語
                    </span>
                  </div>

                  <div className="text-sm sm:text-base font-black text-slate-900 group-hover:text-blue-600 transition-colors break-words leading-snug">
                    {hub.label}
                  </div>

                  <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-tight">
                    {hub.meaning}
                  </p>
                </div>

                {/* FSRS 定着率ミニバー */}
                <div className="mt-3 pt-2 border-t border-slate-100">
                  <div className="flex justify-between text-[10px] text-slate-400 font-mono mb-1">
                    <span>定着</span>
                    <span>
                      {hub.masteredCount}/{hub.cards.length}
                    </span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all"
                      style={{ width: `${masteryPct}%` }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
