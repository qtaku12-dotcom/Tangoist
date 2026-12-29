import React, { useState, useMemo, useEffect } from 'react';
import { State } from 'ts-fsrs';
import {
  Volume2,
  VolumeX,
  Trash2,
  Plus,
  FileText,
  X,
  Folder,
  ChevronDown,
  ChevronRight,
  Check,
  BookOpen,
  Loader2,
  AlertCircle,
  Settings,
  Timer,
  Layers,
  Cpu,
  Languages,
  Clock,
  SlidersHorizontal,
  Search,
  Menu,
  ArrowLeft,
  SquarePen,
  List,
} from 'lucide-react';
import type {
  Deck,
  Flashcard,
  AppSettings,
  TTSProvider,
  GeneratedStory,
  StoryModelType,
  StoryThemeType,
  StoryCefrLevelType,
  StorySyntaxType,
} from '../types';
import {
  generateStoryFromCards,
  loadStoryGenPrefs,
  STORY_GEN_PREFS_KEY,
  type StoryCardStatusFilter,
  type StoryGeneratorPrefs,
} from '../services/storyService';
import {
  getCachedDictionaryCefrMap,
  getCardCefr,
  loadDictionaryCefrMap,
  subscribeDictionaryCefrMap,
} from '../services/dictionaryService';

export interface CardRow {
  id: string;
  term: string;
  definition: string;
  source?: 'auto' | 'manual';
}

type TTSMode = 'front' | 'back' | 'both' | 'none';
type CreateSubTab = 'flashcard' | 'story';
type TargetCefrFilterValue = StoryCefrLevelType | 'UNSET';
type BottomSheetType =
  | null
  | 'model'
  | 'tts'
  | 'cefr'
  | 'source'
  | 'length'
  | 'flashcard-tts'
  | 'flashcard-auto-import'
  | 'flashcard-manual-import'
  | 'flashcard-list';

const NEW_DECK_VALUE = '__new__';

const STORY_TARGET_CEFR_PREFS_KEY = 'tangoist_story_target_cefr_filters_v1';
const CEFR_LEVEL_ORDER: StoryCefrLevelType[] = [
  'A1',
  'A2',
  'B1',
  'B2',
  'C1',
  'C2',
];
const VALID_TARGET_CEFR_VALUES = new Set<string>([
  ...CEFR_LEVEL_ORDER,
  'UNSET',
]);

const STORY_MODEL_OPTIONS: {
  value: StoryModelType;
  label: string;
  description: string;
}[] = [
  {
    value: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    description: '高品質で自然な文脈のストーリーを生成します',
  },
  {
    value: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    description: '速度と品質のバランスに優れた標準モデル',
  },
  {
    value: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    description: '軽量・高速にストーリーを生成します',
  },
];

const LENGTH_OPTIONS: { value: number; label: string }[] = [
  { value: 250, label: '短め' },
  { value: 700, label: '標準' },
  { value: 1000, label: '長め' },
];

const TTS_MODE_OPTIONS: { mode: TTSMode; label: string; description: string }[] = [
  {
    mode: 'front',
    label: '表のみ',
    description: '表面（単語・質問）のみ音声を再生します',
  },
  {
    mode: 'back',
    label: '裏のみ',
    description: '裏面（意味・解答）のみ音声を再生します',
  },
  {
    mode: 'both',
    label: '両方',
    description: '表面と裏面の両方で音声を再生します',
  },
  {
    mode: 'none',
    label: 'オフ',
    description: '音声の自動再生を使用しません',
  },
];

function normalizeStoryLength(length: number): number {
  if (length <= 450) return 250;
  if (length <= 850) return 700;
  return 1000;
}

function loadTargetCefrFilters(): TargetCefrFilterValue[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORY_TARGET_CEFR_PREFS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (v): v is TargetCefrFilterValue =>
        typeof v === 'string' && VALID_TARGET_CEFR_VALUES.has(v)
    );
  } catch {
    return [];
  }
}

// ユーザーには見せず内部でTOEFL自動選定を使用する
const INTERNAL_TOEFL_AUTO_THEME = 'auto' as StoryThemeType;
const INTERNAL_DEFAULT_SYNTAX: StorySyntaxType = 'standard';

function matchesStatusFilter(
  card: Flashcard,
  filter: StoryCardStatusFilter
): boolean {
  if (filter === 'all') return true;
  const state = card.fsrs?.state ?? State.New;
  if (filter === 'new') return state === State.New;
  if (filter === 'learning') {
    return state === State.Learning || state === State.Relearning;
  }
  if (filter === 'review') return state === State.Review;
  return true;
}

/**
 * 総語数の2%（50語に1語、最小1語）で挿入単語数を自動決定
 */
function calculateAutoTargetWordCount(totalLength: number): number {
  return Math.max(1, Math.round(totalLength * 0.02));
}

function createEmptyManualRow(): CardRow {
  return {
    id: `manual-${Date.now()}-${Math.random()}`,
    term: '',
    definition: '',
    source: 'manual',
  };
}

interface BottomSheetProps {
  isOpen: boolean;
  title: string;
  onClose: () => void;
  fullHeight?: boolean;
  children: React.ReactNode;
}

const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  title,
  onClose,
  fullHeight = false,
  children,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px] transition-opacity"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-2xl bg-white rounded-t-[28px] shadow-2xl flex flex-col overflow-hidden ${
          fullHeight ? 'h-[96vh] max-h-[96vh]' : 'max-h-[82vh]'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ドラッグハンドル */}
        <div className="flex justify-center pt-3 pb-1 flex-shrink-0">
          <div className="w-10 h-1 rounded-full bg-gray-300" />
        </div>

        {/* シートヘッダー（区切り線なし） */}
        <div className="relative flex items-center justify-center px-5 pt-2 pb-3 flex-shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="absolute left-5 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 transition"
          >
            <X className="w-4 h-4" />
          </button>
          <h3 className="text-base font-bold text-gray-900">{title}</h3>
        </div>

        {/* シート本文 */}
        <div className="flex-1 overflow-y-auto px-5 py-2 pb-8">{children}</div>
      </div>
    </div>
  );
};

interface AddModalProps {
  decks: Deck[];
  cards: Flashcard[];
  stories?: GeneratedStory[];
  settings: AppSettings;
  defaultDeckId?: string;
  initialSubTab?: CreateSubTab;
  onCreateSet: (
    deckInfo: { name: string; description: string; existingDeckId?: string },
    cards: { term: string; definition: string }[],
    ttsProvider: TTSProvider,
    autoStudy?: boolean
  ) => void;
  onStoryCreated: (story: GeneratedStory, autoOpen?: boolean) => void;
  onUpdateSettings?: (settings: AppSettings) => void;
  onNavigateToSettings: () => void;
  onOpenSidebar?: () => void;
  onClose?: () => void;
}

export const AddModal: React.FC<AddModalProps> = ({
  decks,
  cards,
  stories = [],
  settings,
  defaultDeckId,
  initialSubTab = 'flashcard',
  onCreateSet,
  onStoryCreated,
  onUpdateSettings,
  onNavigateToSettings,
  onOpenSidebar,
  onClose,
}) => {
  const [activeSubTab, setActiveSubTab] = useState<CreateSubTab>(initialSubTab);

  // ==========================================
  // フラッシュカード作成用ステート
  // ==========================================
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    defaultDeckId || NEW_DECK_VALUE
  );
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  // 合算された追加済みカードリスト（リストシートでのみ表示）
  const [stagedCards, setStagedCards] = useState<CardRow[]>([]);
  // 手動インポート用の下書き行（追加後は空にリセット）
  const [manualDraftRows, setManualDraftRows] = useState<CardRow[]>(() => [
    createEmptyManualRow(),
  ]);
  // 自動インポート用の下書きテキスト（追加後は空にリセット）
  const [importText, setImportText] = useState('');

  const isNewDeck = selectedDeckId === NEW_DECK_VALUE;

  const autoCardCount = useMemo(
    () =>
      stagedCards.filter(
        (r) => r.source === 'auto' && r.term.trim() && r.definition.trim()
      ).length,
    [stagedCards]
  );

  const manualCardCount = useMemo(
    () =>
      stagedCards.filter(
        (r) => r.source === 'manual' && r.term.trim() && r.definition.trim()
      ).length,
    [stagedCards]
  );

  const totalCardCount = autoCardCount + manualCardCount;

  const validManualDraftCount = useMemo(
    () =>
      manualDraftRows.filter((r) => r.term.trim() && r.definition.trim())
        .length,
    [manualDraftRows]
  );

  // ==========================================
  // ストーリー生成用ステート（LocalStorageから初期復元）
  // ==========================================
  const initialStoryPrefs = useMemo(() => loadStoryGenPrefs(), []);
  const [storyModel, setStoryModel] = useState<StoryModelType>(
    initialStoryPrefs.model
  );
  const [storyTtsProvider, setStoryTtsProvider] = useState<TTSProvider>(
    initialStoryPrefs.ttsProvider
  );
  const [storyDeckId, setStoryDeckId] = useState<string>(
    initialStoryPrefs.deckId
  );
  const [storyStatusFilter, setStoryStatusFilter] =
    useState<StoryCardStatusFilter>(initialStoryPrefs.statusFilter);
  const [storyCefrLevel, setStoryCefrLevel] = useState<StoryCefrLevelType>(
    initialStoryPrefs.cefrLevel
  );
  const [storyLength, setStoryLength] = useState<number>(() =>
    normalizeStoryLength(initialStoryPrefs.length)
  );
  const [storyWpmMode, setStoryWpmMode] = useState<boolean>(
    initialStoryPrefs.wpmMode
  );
  const [isGeneratingStory, setIsGeneratingStory] = useState(false);
  const [generatingAction, setGeneratingAction] = useState<
    'save' | 'open' | null
  >(null);
  const [storyErrorMsg, setStoryErrorMsg] = useState<string | null>(null);
  const [storySuccessMsg, setStorySuccessMsg] = useState<string | null>(null);

  // ボトムシート管理（共通）
  const [activeSheet, setActiveSheet] = useState<BottomSheetType>(null);
  const [deckSearchQuery, setDeckSearchQuery] = useState('');

  // ソース単語用CEFRキャッシュ＆複数選択フィルタ
  const [cefrMap, setCefrMap] = useState<Record<string, StoryCefrLevelType>>(
    () => getCachedDictionaryCefrMap()
  );
  const [targetCefrFilters, setTargetCefrFilters] = useState<
    TargetCefrFilterValue[]
  >(() => loadTargetCefrFilters());

  useEffect(() => {
    const unsubscribe = subscribeDictionaryCefrMap(() => {
      setCefrMap(getCachedDictionaryCefrMap());
    });
    loadDictionaryCefrMap().then((map) => setCefrMap(map));
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        STORY_TARGET_CEFR_PREFS_KEY,
        JSON.stringify(targetCefrFilters)
      );
    } catch {
      // ストレージ容量超過時は無視
    }
  }, [targetCefrFilters]);

  // 保存されていたデッキが削除済みの場合は 'all' に戻す
  useEffect(() => {
    if (
      storyDeckId !== 'all' &&
      decks.length > 0 &&
      !decks.some((d) => d.id === storyDeckId)
    ) {
      setStoryDeckId('all');
    }
  }, [decks, storyDeckId]);

  // ストーリー生成の各選択項目が変更されたらLocalStorageへ自動保存
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const prefs: StoryGeneratorPrefs = {
        deckId: storyDeckId,
        statusFilter: storyStatusFilter,
        model: storyModel,
        ttsProvider: storyTtsProvider,
        length: storyLength,
        cefrLevel: storyCefrLevel,
        wpmMode: storyWpmMode,
      };
      localStorage.setItem(STORY_GEN_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ストレージ容量超過時は無視
    }
  }, [
    storyDeckId,
    storyStatusFilter,
    storyModel,
    storyTtsProvider,
    storyLength,
    storyCefrLevel,
    storyWpmMode,
  ]);

  // --- 手動インポート下書き操作 ---
  const handleAddManualDraftRow = () => {
    setManualDraftRows((prev) => [...prev, createEmptyManualRow()]);
  };

  const handleDeleteManualDraftRow = (id: string) => {
    if (manualDraftRows.length <= 1) {
      setManualDraftRows([createEmptyManualRow()]);
      return;
    }
    setManualDraftRows((prev) => prev.filter((row) => row.id !== id));
  };

  const handleManualDraftChange = (
    id: string,
    field: 'term' | 'definition',
    value: string
  ) => {
    setManualDraftRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleApplyManualImport = () => {
    const validRows = manualDraftRows
      .filter((r) => r.term.trim() && r.definition.trim())
      .map((r) => ({
        id: `manual-${Date.now()}-${Math.random()}`,
        term: r.term.trim(),
        definition: r.definition.trim(),
        source: 'manual' as const,
      }));

    if (validRows.length === 0) return;

    setStagedCards((prev) => [...prev, ...validRows]);
    setManualDraftRows([createEmptyManualRow()]);
    setActiveSheet(null);
  };

  // --- 合算リスト操作 ---
  const handleStagedCardChange = (
    id: string,
    field: 'term' | 'definition',
    value: string
  ) => {
    setStagedCards((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleDeleteStagedCard = (id: string) => {
    setStagedCards((prev) => prev.filter((row) => row.id !== id));
  };

  const currentMode: TTSMode =
    settings.enableFrontTTS && settings.enableBackTTS
      ? 'both'
      : settings.enableFrontTTS
      ? 'front'
      : settings.enableBackTTS
      ? 'back'
      : 'none';

  const handleSelectMode = (mode: TTSMode) => {
    if (!onUpdateSettings) return;
    onUpdateSettings({
      ...settings,
      enableFrontTTS: mode === 'front' || mode === 'both',
      enableBackTTS: mode === 'back' || mode === 'both',
    });
    setActiveSheet(null);
  };

  const getModeLabel = (mode: TTSMode) => {
    switch (mode) {
      case 'front':
        return '表のみ';
      case 'back':
        return '裏のみ';
      case 'both':
        return '両方';
      case 'none':
        return 'オフ';
    }
  };

  // --- 自動インポート操作 ---
  const handleApplyAutoImport = () => {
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
          id: `auto-${Date.now()}-${Math.random()}`,
          term: parts[0].trim(),
          definition: parts.slice(1).join(' ').trim(),
          source: 'auto',
        });
      }
    }

    if (newRows.length === 0) {
      alert(
        '有効なデータが見つかりませんでした。「表 [タブまたはカンマ] 裏」の形式で入力してください。'
      );
      return;
    }

    setStagedCards((prev) => [...prev, ...newRows]);
    setImportText('');
    setActiveSheet(null);
  };

  const handleSaveCards = (autoStudy = false) => {
    const validCards = stagedCards
      .filter((r) => r.term.trim() && r.definition.trim())
      .map((r) => ({ term: r.term.trim(), definition: r.definition.trim() }));

    if (validCards.length === 0) {
      alert('少なくとも1枚、表と裏の両方を入力してください。');
      return;
    }

    if (isNewDeck && !title.trim()) {
      alert('学習セットのタイトルを入力してください。');
      return;
    }

    onCreateSet(
      {
        name: title.trim(),
        description: description.trim(),
        existingDeckId: isNewDeck ? undefined : selectedDeckId,
      },
      validCards,
      'web-speech',
      autoStudy
    );
  };

  // --- ストーリー生成用の単語フィルタリング ---
  const toggleTargetCefrFilter = (value: TargetCefrFilterValue) => {
    setStoryErrorMsg(null);
    setTargetCefrFilters((prev) =>
      prev.includes(value)
        ? prev.filter((item) => item !== value)
        : [...prev, value]
    );
  };

  const deckFilteredCards = useMemo(() => {
    if (storyDeckId === 'all') return cards;
    return cards.filter((c) => c.deckId === storyDeckId);
  }, [cards, storyDeckId]);

  const cefrCountsInDeck = useMemo(() => {
    const counts: Record<TargetCefrFilterValue, number> = {
      A1: 0,
      A2: 0,
      B1: 0,
      B2: 0,
      C1: 0,
      C2: 0,
      UNSET: 0,
    };
    deckFilteredCards.forEach((c) => {
      const level = getCardCefr(c.term, cefrMap) ?? 'UNSET';
      counts[level]++;
    });
    return counts;
  }, [deckFilteredCards, cefrMap]);

  const visibleTargetCefrLevels = useMemo(
    () =>
      CEFR_LEVEL_ORDER.filter(
        (level) =>
          cefrCountsInDeck[level] > 0 || targetCefrFilters.includes(level)
      ),
    [cefrCountsInDeck, targetCefrFilters]
  );

  const cefrFilteredCards = useMemo(() => {
    if (targetCefrFilters.length === 0) return deckFilteredCards;
    return deckFilteredCards.filter((c) => {
      const level = getCardCefr(c.term, cefrMap) ?? 'UNSET';
      return targetCefrFilters.includes(level);
    });
  }, [deckFilteredCards, targetCefrFilters, cefrMap]);

  const statusCountsInDeck = useMemo(() => {
    let newCnt = 0;
    let learningCnt = 0;
    let reviewCnt = 0;
    cefrFilteredCards.forEach((c) => {
      const state = c.fsrs?.state ?? State.New;
      if (state === State.New) newCnt++;
      else if (state === State.Learning || state === State.Relearning)
        learningCnt++;
      else if (state === State.Review) reviewCnt++;
    });
    return {
      all: cefrFilteredCards.length,
      new: newCnt,
      learning: learningCnt,
      review: reviewCnt,
    };
  }, [cefrFilteredCards]);

  const targetStoryCards = useMemo(() => {
    return cefrFilteredCards.filter((c) =>
      matchesStatusFilter(c, storyStatusFilter)
    );
  }, [cefrFilteredCards, storyStatusFilter]);

  const filteredDecksForSheet = useMemo(() => {
    const q = deckSearchQuery.trim().toLowerCase();
    if (!q) return decks;
    return decks.filter((d) => d.name.toLowerCase().includes(q));
  }, [decks, deckSearchQuery]);

  const selectedDeckName = useMemo(() => {
    if (storyDeckId === 'all') return 'すべての単語帳';
    return decks.find((d) => d.id === storyDeckId)?.name || 'すべての単語帳';
  }, [decks, storyDeckId]);

  const selectedStatusLabel = useMemo(() => {
    switch (storyStatusFilter) {
      case 'new':
        return '新規';
      case 'learning':
        return '学習中';
      case 'review':
        return '復習';
      default:
        return 'すべて';
    }
  }, [storyStatusFilter]);

  const selectedModelLabel = useMemo(() => {
    return (
      STORY_MODEL_OPTIONS.find((m) => m.value === storyModel)?.label ||
      storyModel
    );
  }, [storyModel]);

  const selectedTtsLabel = useMemo(() => {
    switch (storyTtsProvider) {
      case 'gemini-tts':
        return 'Gemini TTS';
      case 'elevenlabs':
        return 'ElevenLabs';
      default:
        return '標準モデル';
    }
  }, [storyTtsProvider]);

  const selectedLengthLabel = useMemo(() => {
    return (
      LENGTH_OPTIONS.find((opt) => opt.value === storyLength)?.label || '標準'
    );
  }, [storyLength]);

  // 総語数の2%から自動決定されるターゲット単語数（対象単語の登録数が上限）
  const idealAutoWordCount = calculateAutoTargetWordCount(storyLength);
  const resolvedWordCount =
    targetStoryCards.length === 0
      ? 0
      : Math.min(targetStoryCards.length, idealAutoWordCount);

  const existingTitles = useMemo(
    () => stories.map((s) => s.titleEn),
    [stories]
  );

  // 初回は本文のみ生成（翻訳・SVOC・音声はストーリー画面で都度生成）
  const handleGenerateStory = async (autoOpen: boolean) => {
    setStoryErrorMsg(null);
    setStorySuccessMsg(null);

    if (!settings.geminiApiKey?.trim()) {
      setStoryErrorMsg('設定画面で Gemini APIキーを登録してください。');
      return;
    }

    if (targetStoryCards.length === 0) {
      setStoryErrorMsg('選択した条件に一致する単語がありません。');
      return;
    }

    setIsGeneratingStory(true);
    setGeneratingAction(autoOpen ? 'open' : 'save');
    try {
      const generated = await generateStoryFromCards(
        targetStoryCards,
        storyModel,
        storyLength,
        resolvedWordCount,
        INTERNAL_TOEFL_AUTO_THEME,
        storyCefrLevel,
        INTERNAL_DEFAULT_SYNTAX,
        storyTtsProvider,
        settings,
        storyWpmMode,
        existingTitles,
        stories
      );

      onStoryCreated(generated, autoOpen);
      if (!autoOpen) {
        setStorySuccessMsg('ストーリーを生成しました。');
      }
    } catch (err: any) {
      setStoryErrorMsg(err?.message || 'ストーリーの生成に失敗しました。');
    } finally {
      setIsGeneratingStory(false);
      setGeneratingAction(null);
    }
  };

  return (
    <div className="min-h-full bg-[#F7F8FA] text-gray-900">
      {/* ==========================================
          1. 最上部ヘッダー（スクロールで上に押し出される）
         ========================================== */}
      <div className="px-4 sm:px-6 pt-3 pb-1 max-w-2xl mx-auto flex items-center space-x-2">
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="戻る"
            className="p-2 -ml-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95 flex-shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
        ) : onOpenSidebar ? (
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="サイドバーを開く"
            className="md:hidden p-2 -ml-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95 flex-shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>
        ) : null}

        <h1 className="text-lg sm:text-xl font-bold text-gray-900 tracking-tight truncate">
          新規作成
        </h1>
      </div>

      {/* ==========================================
          2. ピル型セグメントボタン（スクロール時に最上部に固定）
         ========================================== */}
      <div className="sticky top-0 z-30 pointer-events-none bg-gradient-to-b from-[#F7F8FA] via-[#F7F8FA]/95 to-transparent pt-2 pb-3 px-4 sm:px-6">
        <div className="max-w-2xl mx-auto pointer-events-auto">
          <div className="grid grid-cols-2 bg-[#E9ECEF]/95 backdrop-blur-sm p-1 rounded-full">
            <button
              type="button"
              onClick={() => setActiveSubTab('flashcard')}
              className={`py-2.5 rounded-full text-sm font-semibold transition-all ${
                activeSubTab === 'flashcard'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              フラッシュカード
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('story')}
              className={`py-2.5 rounded-full text-sm font-semibold transition-all ${
                activeSubTab === 'story'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              ストーリー
            </button>
          </div>
        </div>
      </div>

      {/* ==========================================
          3. メインコンテンツ（フラット画面）
         ========================================== */}
      <div className="space-y-4 pb-32 pt-1 px-4 sm:px-6 max-w-2xl mx-auto">
        {activeSubTab === 'flashcard' ? (
          /* ==========================================
             フラッシュカード作成
             ========================================== */
          <div className="space-y-5">
            {/* フォルダ選択ドロップダウンのみ */}
            <div className="space-y-2.5">
              <div className="relative">
                <Folder className="w-4 h-4 text-gray-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  value={selectedDeckId}
                  onChange={(e) => setSelectedDeckId(e.target.value)}
                  aria-label="保存先フォルダを選択"
                  className="w-full appearance-none bg-white border border-gray-200/70 rounded-2xl pl-11 pr-10 py-3.5 text-sm text-gray-900 font-semibold focus:outline-none focus:border-[#7BBFFF] transition"
                >
                  <option value={NEW_DECK_VALUE}>新規セットを作成</option>
                  {decks.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="w-4 h-4 text-gray-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>

              {isNewDeck && (
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="タイトル"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-white border border-gray-200/70 focus:border-[#7BBFFF] rounded-2xl px-4 py-3 text-sm text-gray-900 placeholder-gray-400 font-semibold outline-none transition"
                  />
                  <input
                    type="text"
                    placeholder="説明を追加（任意）"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full bg-white border border-gray-200/70 focus:border-[#7BBFFF] rounded-2xl px-4 py-2.5 text-xs text-gray-900 placeholder-gray-400 outline-none transition"
                  />
                </div>
              )}
            </div>

            {/* 設定リスト（ストーリー作成と同じUI） */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-gray-500 px-1">設定</p>

              <div className="bg-white rounded-[24px] border border-gray-200/60 overflow-hidden py-1">
                {/* 1. 発音 */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('flashcard-tts')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    {currentMode !== 'none' ? (
                      <Volume2 className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    ) : (
                      <VolumeX className="w-5 h-5 text-gray-400 flex-shrink-0" />
                    )}
                    <span className="text-sm font-medium text-gray-900">
                      発音
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate">
                      {getModeLabel(currentMode)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>

                {/* 2. 自動インポート */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('flashcard-auto-import')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <FileText className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    <span className="text-sm font-medium text-gray-900">
                      自動インポート
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate font-mono">
                      {autoCardCount}枚
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>

                {/* 3. 手動インポート */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('flashcard-manual-import')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <SquarePen className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    <span className="text-sm font-medium text-gray-900">
                      手動インポート
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate font-mono">
                      {manualCardCount}枚
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* ==========================================
             ストーリー生成
             ========================================== */
          <div className="space-y-5">
            {/* 形式（通常リーディング / WPM測定） */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-gray-500 px-1">形式</p>

              {/* 通常リーディング */}
              <button
                type="button"
                onClick={() => setStoryWpmMode(false)}
                className={`w-full text-left rounded-[24px] p-5 transition-all ${
                  !storyWpmMode
                    ? 'bg-[#D8EEFF] text-gray-900'
                    : 'bg-white text-gray-900 border border-gray-200/60 hover:bg-gray-50/80'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center space-x-2.5">
                      <BookOpen className="w-5 h-5 text-gray-800 flex-shrink-0" />
                      <span className="text-base font-bold text-gray-900">
                        通常のストーリー
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-gray-700 leading-relaxed">
                      ソースの単語を自然な文脈で組み込んだ英語ストーリーで、じっくり精読・多読するのに最適です。
                    </p>
                  </div>
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 transition ${
                      !storyWpmMode ? 'bg-white text-gray-900' : 'bg-gray-200/80'
                    }`}
                  >
                    {!storyWpmMode && (
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    )}
                  </div>
                </div>
              </button>

              {/* WPM測定モード */}
              <button
                type="button"
                onClick={() => setStoryWpmMode(true)}
                className={`w-full text-left rounded-[24px] p-5 transition-all ${
                  storyWpmMode
                    ? 'bg-[#D8EEFF] text-gray-900'
                    : 'bg-white text-gray-900 border border-gray-200/60 hover:bg-gray-50/80'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center space-x-2.5">
                      <Timer className="w-5 h-5 text-gray-800 flex-shrink-0" />
                      <span className="text-base font-bold text-gray-900">
                        WPM測定ストーリー
                      </span>
                    </div>
                    <p className="text-xs sm:text-sm text-gray-700 leading-relaxed">
                      ストップウォッチで読解速度（WPM）と理解度テストを計測し、速読力を鍛えます。
                    </p>
                  </div>
                  <div
                    className={`w-6 h-6 rounded-full flex items-center justify-center flex-shrink-0 mt-0.5 transition ${
                      storyWpmMode ? 'bg-white text-gray-900' : 'bg-gray-200/80'
                    }`}
                  >
                    {storyWpmMode && (
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                    )}
                  </div>
                </div>
              </button>
            </div>

            {/* 設定リスト（区切り線なし・順番: 生成モデル → 発音モデル → CEFR → 長さ → ソース） */}
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-gray-500 px-1">設定</p>

              <div className="bg-white rounded-[24px] border border-gray-200/60 overflow-hidden py-1">
                {/* 1. 生成モデル */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('model')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <Cpu className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    <span className="text-sm font-medium text-gray-900">
                      生成モデル
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate">{selectedModelLabel}</span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>

                {/* 2. 発音モデル */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('tts')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <SlidersHorizontal className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    <span className="text-sm font-medium text-gray-900">
                      発音モデル
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate">{selectedTtsLabel}</span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>

                {/* 3. CEFR */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('cefr')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <Languages className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    <span className="text-sm font-medium text-gray-900">
                      CEFR
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate">{storyCefrLevel}</span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>

                {/* 4. 長さ */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('length')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <Clock className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    <span className="text-sm font-medium text-gray-900">
                      長さ
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate">
                      {selectedLengthLabel}
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>

                {/* 5. ソース */}
                <button
                  type="button"
                  onClick={() => setActiveSheet('source')}
                  className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition text-left"
                >
                  <div className="flex items-center space-x-3.5 min-w-0">
                    <Layers className="w-5 h-5 text-gray-700 flex-shrink-0" />
                    <span className="text-sm font-medium text-gray-900">
                      ソース
                    </span>
                  </div>
                  <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                    <span className="text-sm truncate max-w-[180px] sm:max-w-[260px]">
                      {selectedDeckName}・{selectedStatusLabel}（
                      {targetStoryCards.length}語）
                    </span>
                    <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                  </div>
                </button>
              </div>
            </div>

            {/* 選択中のCEFR絞り込みバッジ表示（設定時のみ） */}
            {targetCefrFilters.length > 0 && (
              <div className="flex items-center flex-wrap gap-1.5 px-1">
                <span className="text-[11px] text-gray-500 mr-1">
                  単語CEFR絞り込み:
                </span>
                {targetCefrFilters.map((v) => (
                  <span
                    key={v}
                    className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#D8EEFF] text-gray-800"
                  >
                    {v === 'UNSET' ? '未設定' : v}
                  </span>
                ))}
              </div>
            )}

            {/* 完了・エラー・警告メッセージ */}
            {storySuccessMsg && (
              <div className="flex items-center space-x-2 bg-[#D8EEFF] text-gray-900 rounded-2xl px-4 py-3 text-xs font-semibold">
                <Check className="w-4 h-4 flex-shrink-0" />
                <span>{storySuccessMsg}</span>
              </div>
            )}

            {storyErrorMsg && (
              <div className="flex items-start justify-between gap-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl px-4 py-3 text-xs">
                <div className="flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{storyErrorMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={onNavigateToSettings}
                  className="flex items-center space-x-1 font-bold text-rose-800 hover:underline flex-shrink-0"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>設定へ</span>
                </button>
              </div>
            )}

            {cards.length === 0 ? (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200/80 rounded-2xl px-4 py-3">
                単語がまだ登録されていません。先に「フラッシュカード」から単語を追加してください。
              </p>
            ) : (
              targetStoryCards.length === 0 && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200/80 rounded-2xl px-4 py-3">
                  選択した単語帳・ステータス・単語CEFRに一致する単語がありません。ソースの条件を変更してください。
                </p>
              )
            )}
          </div>
        )}
      </div>

      {/* ==========================================
          下部オーバーレイ アクションバー
         ========================================== */}
      <div className="fixed bottom-0 left-0 right-0 z-30 pointer-events-none bg-gradient-to-t from-[#F7F8FA] via-[#F7F8FA]/95 to-transparent pt-6 pb-5 px-4">
        <div className="max-w-2xl mx-auto flex items-center gap-3 pointer-events-auto">
          {activeSubTab === 'flashcard' ? (
            <>
              <button
                type="button"
                onClick={() => setActiveSheet('flashcard-list')}
                aria-label="追加済みリストを開く"
                className="py-3.5 px-4 rounded-full bg-white hover:bg-gray-50 border border-gray-200/80 text-gray-800 font-semibold text-sm shadow-sm flex items-center justify-center space-x-1.5 flex-shrink-0 transition active:scale-[0.98]"
              >
                <List className="w-4 h-4 text-gray-700" />
                <span>リスト</span>
              </button>
              <button
                type="button"
                onClick={() => handleSaveCards(false)}
                disabled={totalCardCount === 0}
                className="flex-1 py-3.5 px-5 rounded-full bg-[#B5DCFF] hover:bg-[#9FD0FF] disabled:bg-gray-200 disabled:text-gray-400 text-gray-900 font-semibold text-sm shadow-sm transition active:scale-[0.98]"
              >
                {totalCardCount}枚のカードを生成する
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleGenerateStory(false)}
                disabled={isGeneratingStory || targetStoryCards.length === 0}
                className="flex-1 py-3.5 px-5 rounded-full bg-white hover:bg-gray-50 disabled:bg-gray-100 disabled:text-gray-400 border border-gray-200/80 text-gray-800 font-semibold text-sm shadow-sm flex items-center justify-center space-x-2 transition active:scale-[0.98]"
              >
                {isGeneratingStory && generatingAction === 'save' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>生成中...</span>
                  </>
                ) : (
                  <span>生成する</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleGenerateStory(true)}
                disabled={isGeneratingStory || targetStoryCards.length === 0}
                className="flex-1 py-3.5 px-5 rounded-full bg-[#B5DCFF] hover:bg-[#9FD0FF] disabled:bg-gray-200 disabled:text-gray-400 text-gray-900 font-semibold text-sm shadow-sm flex items-center justify-center space-x-2 transition active:scale-[0.98]"
              >
                {isGeneratingStory && generatingAction === 'open' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>生成中...</span>
                  </>
                ) : (
                  <span>生成して開く</span>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* ==========================================
          各設定用ボトムアップシート（区切り線なし）
         ========================================== */}

      {/* フラッシュカード: 発音設定シート */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-tts'}
        title="発音を選択"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-1">
          {TTS_MODE_OPTIONS.map((opt) => {
            const active = currentMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                onClick={() => handleSelectMode(opt.mode)}
                className="w-full flex items-center justify-between px-3 py-3 hover:bg-gray-50 rounded-xl text-left transition"
              >
                <div className="pr-3">
                  <div className="text-sm font-semibold text-gray-900">
                    {opt.label}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {opt.description}
                  </div>
                </div>
                {active && (
                  <Check className="w-5 h-5 text-black stroke-[2.2] flex-shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* フラッシュカード: 自動インポートシート */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-auto-import'}
        title="自動インポート"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-4">
          <p className="text-xs text-gray-500 leading-relaxed">
            1行に1単語。「表 [タブ・カンマ・コロン・ハイフン] 裏」の形式で貼り付けてください。
          </p>
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            rows={7}
            placeholder={`apple\tりんご\nbanana\tバナナ\norange\tオレンジ`}
            className="w-full font-mono text-xs bg-[#F7F8FA] border border-gray-200 rounded-2xl p-3.5 text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] focus:bg-white transition"
          />
          <button
            type="button"
            onClick={handleApplyAutoImport}
            disabled={!importText.trim()}
            className="w-full py-3.5 bg-[#B5DCFF] hover:bg-[#9FD0FF] disabled:bg-gray-200 disabled:text-gray-400 text-gray-900 text-sm font-semibold rounded-full transition active:scale-[0.98]"
          >
            リストに追加する
          </button>
        </div>
      </BottomSheet>

      {/* フラッシュカード: 手動インポートシート（追加後は空にリセット・画面上部ギリギリまで展開） */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-manual-import'}
        title="手動インポート"
        onClose={() => setActiveSheet(null)}
        fullHeight
      >
        <div className="space-y-3.5 pb-4">
          {manualDraftRows.map((row) => (
            <div
              key={row.id}
              className="bg-[#F7F8FA] border border-gray-200/70 rounded-3xl p-4"
            >
              <div className="flex items-center justify-end mb-1.5">
                <button
                  type="button"
                  onClick={() => handleDeleteManualDraftRow(row.id)}
                  className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-full transition"
                  title="このカードを削除"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="mb-1 pl-1">
                    <span className="text-[11px] font-semibold text-gray-500">
                      表面
                    </span>
                  </div>
                  <input
                    type="text"
                    placeholder="表を入力"
                    value={row.term}
                    onChange={(e) =>
                      handleManualDraftChange(row.id, 'term', e.target.value)
                    }
                    className="w-full bg-white border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] transition"
                  />
                </div>

                <div>
                  <div className="mb-1 pl-1">
                    <span className="text-[11px] font-semibold text-gray-500">
                      裏面
                    </span>
                  </div>
                  <input
                    type="text"
                    placeholder="裏を入力"
                    value={row.definition}
                    onChange={(e) =>
                      handleManualDraftChange(
                        row.id,
                        'definition',
                        e.target.value
                      )
                    }
                    className="w-full bg-white border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] transition"
                  />
                </div>
              </div>
            </div>
          ))}

          <button
            type="button"
            onClick={handleAddManualDraftRow}
            className="w-full py-3.5 rounded-3xl bg-white hover:bg-[#EDF6FF] border border-dashed border-gray-300 hover:border-[#8AC7FF] text-gray-700 font-semibold text-sm flex items-center justify-center space-x-2 transition active:scale-[0.99]"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>カードを追加する</span>
          </button>

          <button
            type="button"
            onClick={handleApplyManualImport}
            disabled={validManualDraftCount === 0}
            className="w-full py-3.5 bg-[#B5DCFF] hover:bg-[#9FD0FF] disabled:bg-gray-200 disabled:text-gray-400 text-gray-900 text-sm font-semibold rounded-full transition active:scale-[0.98]"
          >
            リストに追加する
          </button>
        </div>
      </BottomSheet>

      {/* フラッシュカード: 合算リストシート（最上部まで展開・ここでのみ合算リストを表示） */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-list'}
        title={`単語リスト（${totalCardCount}枚）`}
        onClose={() => setActiveSheet(null)}
        fullHeight
      >
        {stagedCards.length === 0 ? (
          <div className="py-16 text-center text-sm text-gray-400">
            追加された単語はまだありません
          </div>
        ) : (
          <div className="space-y-3.5 pb-4">
            {stagedCards.map((row) => (
              <div
                key={row.id}
                className="bg-[#F7F8FA] border border-gray-200/70 rounded-3xl p-4"
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-semibold text-gray-400 pl-1">
                    {row.source === 'auto' ? '自動' : '手動'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleDeleteStagedCard(row.id)}
                    className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-full transition"
                    title="このカードを削除"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <div className="mb-1 pl-1">
                      <span className="text-[11px] font-semibold text-gray-500">
                        表面
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder="表を入力"
                      value={row.term}
                      onChange={(e) =>
                        handleStagedCardChange(row.id, 'term', e.target.value)
                      }
                      className="w-full bg-white border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm font-semibold text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] transition"
                    />
                  </div>

                  <div>
                    <div className="mb-1 pl-1">
                      <span className="text-[11px] font-semibold text-gray-500">
                        裏面
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder="裏を入力"
                      value={row.definition}
                      onChange={(e) =>
                        handleStagedCardChange(
                          row.id,
                          'definition',
                          e.target.value
                        )
                      }
                      className="w-full bg-white border border-gray-200 rounded-2xl px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] transition"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </BottomSheet>

      {/* 1. 生成モデル選択シート */}
      <BottomSheet
        isOpen={activeSheet === 'model'}
        title="生成モデルを選択"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-1">
          {STORY_MODEL_OPTIONS.map((opt) => {
            const active = storyModel === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setStoryModel(opt.value);
                  setActiveSheet(null);
                }}
                className="w-full flex items-center justify-between px-3 py-3 hover:bg-gray-50 rounded-xl text-left transition"
              >
                <div className="pr-3">
                  <div className="text-sm font-semibold text-gray-900">
                    {opt.label}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">
                    {opt.description}
                  </div>
                </div>
                {active && (
                  <Check className="w-5 h-5 text-black stroke-[2.2] flex-shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* 2. 発音モデル選択シート */}
      <BottomSheet
        isOpen={activeSheet === 'tts'}
        title="発音モデルを選択"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-1">
          {(
            [
              {
                value: 'web-speech',
                label: '標準モデル',
                sub: 'ブラウザ標準の音声合成を使用します',
              },
              {
                value: 'gemini-tts',
                label: 'Gemini TTS',
                sub: settings.geminiApiKey?.trim()
                  ? '自然な抑揚のAI音声を使用します'
                  : 'Gemini APIキーが未設定です',
              },
              {
                value: 'elevenlabs',
                label: 'ElevenLabs',
                sub: settings.elevenlabsApiKey?.trim()
                  ? '高品質なネイティブ音声を使用します'
                  : 'ElevenLabs APIキーが未設定です',
              },
            ] as { value: TTSProvider; label: string; sub: string }[]
          ).map((opt) => {
            const active = storyTtsProvider === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setStoryErrorMsg(null);
                  setStoryTtsProvider(opt.value);
                  setActiveSheet(null);
                }}
                className="w-full flex items-center justify-between px-3 py-3 hover:bg-gray-50 rounded-xl text-left transition"
              >
                <div className="pr-3">
                  <div className="text-sm font-semibold text-gray-900">
                    {opt.label}
                  </div>
                  <div className="text-xs text-gray-500 mt-0.5">{opt.sub}</div>
                </div>
                {active && (
                  <Check className="w-5 h-5 text-black stroke-[2.2] flex-shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* 3. CEFR選択シート（サブタイトルなし・詰めたレイアウト） */}
      <BottomSheet
        isOpen={activeSheet === 'cefr'}
        title="CEFRを選択"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-0.5">
          {CEFR_LEVEL_ORDER.map((level) => {
            const active = storyCefrLevel === level;
            return (
              <button
                key={level}
                type="button"
                onClick={() => {
                  setStoryErrorMsg(null);
                  setStoryCefrLevel(level);
                  setActiveSheet(null);
                }}
                className="w-full flex items-center justify-between px-3 py-3 hover:bg-gray-50 rounded-xl text-left transition"
              >
                <span className="text-sm font-semibold text-gray-900">
                  {level}
                </span>
                {active && (
                  <Check className="w-5 h-5 text-black stroke-[2.2] flex-shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* 4. 長さ選択シート（短め / 標準 / 長め・語数非表示） */}
      <BottomSheet
        isOpen={activeSheet === 'length'}
        title="長さを選択"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-0.5">
          {LENGTH_OPTIONS.map((opt) => {
            const active = storyLength === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setStoryErrorMsg(null);
                  setStoryLength(opt.value);
                  setActiveSheet(null);
                }}
                className="w-full flex items-center justify-between px-3 py-3.5 hover:bg-gray-50 rounded-xl text-left transition"
              >
                <span className="text-sm font-semibold text-gray-900">
                  {opt.label}
                </span>
                {active && (
                  <Check className="w-5 h-5 text-black stroke-[2.2] flex-shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* 5. ソース選択シート（デッキ・ステータス・単語CEFR） */}
      <BottomSheet
        isOpen={activeSheet === 'source'}
        title="ソースを選択"
        onClose={() => setActiveSheet(null)}
      >
        <div className="space-y-5">
          {/* 学習ステータス */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-gray-500">学習ステータス</p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  { value: 'all', label: 'すべて', count: statusCountsInDeck.all },
                  { value: 'new', label: '新規', count: statusCountsInDeck.new },
                  {
                    value: 'learning',
                    label: '学習中',
                    count: statusCountsInDeck.learning,
                  },
                  {
                    value: 'review',
                    label: '復習',
                    count: statusCountsInDeck.review,
                  },
                ] as {
                  value: StoryCardStatusFilter;
                  label: string;
                  count: number;
                }[]
              ).map((item) => {
                const active = storyStatusFilter === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => {
                      setStoryErrorMsg(null);
                      setStoryStatusFilter(item.value);
                    }}
                    className={`px-3 py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-between transition ${
                      active
                        ? 'bg-[#D8EEFF] text-gray-900'
                        : 'bg-[#F7F8FA] text-gray-700 hover:bg-gray-200/70'
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="font-mono text-[11px] opacity-75">
                      {item.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 単語CEFR絞り込み */}
          {deckFilteredCards.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-gray-500">
                  単語CEFRで絞り込み
                </p>
                <span className="text-[11px] text-gray-400">複数選択可</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setStoryErrorMsg(null);
                    setTargetCefrFilters([]);
                  }}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                    targetCefrFilters.length === 0
                      ? 'bg-[#B5DCFF] text-gray-900'
                      : 'bg-[#F7F8FA] text-gray-600 hover:bg-gray-200/70'
                  }`}
                >
                  すべて{' '}
                  <span className="font-mono opacity-75">
                    {deckFilteredCards.length}
                  </span>
                </button>

                {visibleTargetCefrLevels.map((level) => {
                  const active = targetCefrFilters.includes(level);
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() => toggleTargetCefrFilter(level)}
                      className={`px-3 py-1.5 rounded-full text-xs font-mono font-semibold transition ${
                        active
                          ? 'bg-[#B5DCFF] text-gray-900'
                          : 'bg-[#F7F8FA] text-gray-700 hover:bg-gray-200/70'
                      }`}
                    >
                      {level}{' '}
                      <span className="opacity-75">
                        {cefrCountsInDeck[level]}
                      </span>
                    </button>
                  );
                })}

                {(cefrCountsInDeck.UNSET > 0 ||
                  targetCefrFilters.includes('UNSET')) && (
                  <button
                    type="button"
                    onClick={() => toggleTargetCefrFilter('UNSET')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition ${
                      targetCefrFilters.includes('UNSET')
                        ? 'bg-[#B5DCFF] text-gray-900'
                        : 'bg-[#F7F8FA] text-gray-600 hover:bg-gray-200/70'
                    }`}
                  >
                    未設定{' '}
                    <span className="font-mono opacity-75">
                      {cefrCountsInDeck.UNSET}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 単語帳検索＆選択リスト（区切り線なし） */}
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-gray-500">対象の単語帳</p>

            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={deckSearchQuery}
                onChange={(e) => setDeckSearchQuery(e.target.value)}
                placeholder="単語帳を検索"
                className="w-full bg-white border border-gray-200 rounded-full pl-11 pr-4 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF]"
              />
            </div>

            <div className="space-y-0.5 max-h-56 overflow-y-auto">
              {!deckSearchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setStoryErrorMsg(null);
                    setStoryDeckId('all');
                  }}
                  className="w-full flex items-center justify-between px-3 py-3 hover:bg-gray-50 rounded-xl text-sm transition"
                >
                  <div className="flex items-center space-x-2 min-w-0 pr-3">
                    <span className="font-medium text-gray-900 truncate">
                      すべての単語帳
                    </span>
                    <span className="text-xs font-mono text-gray-400 flex-shrink-0">
                      {cards.length}語
                    </span>
                  </div>
                  {storyDeckId === 'all' && (
                    <Check className="w-5 h-5 text-black stroke-[2.2] flex-shrink-0" />
                  )}
                </button>
              )}

              {filteredDecksForSheet.map((d) => {
                const count = cards.filter((c) => c.deckId === d.id).length;
                const active = storyDeckId === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      setStoryErrorMsg(null);
                      setStoryDeckId(d.id);
                    }}
                    className="w-full flex items-center justify-between px-3 py-3 hover:bg-gray-50 rounded-xl text-sm transition"
                  >
                    <div className="flex items-center space-x-2 min-w-0 pr-3">
                      <span className="font-medium text-gray-900 truncate">
                        {d.name}
                      </span>
                      <span className="text-xs font-mono text-gray-400 flex-shrink-0">
                        {count}語
                      </span>
                    </div>
                    {active && (
                      <Check className="w-5 h-5 text-black stroke-[2.2] flex-shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
