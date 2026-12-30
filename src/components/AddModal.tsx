import React, {
  useState,
  useMemo,
  useEffect,
  useRef,
  startTransition,
} from 'react';
import { State } from 'ts-fsrs';
import {
  Volume2,
  VolumeX,
  Trash2,
  X,
  Folder,
  ChevronDown,
  ChevronRight,
  Check,
  Loader2,
  AlertCircle,
  Settings,
  Timer,
  Cpu,
  Languages,
  Clock,
  Search,
  Menu,
  ArrowLeft,
  List,
  ListFilter,
  Camera,
  ImagePlus,
  Plus,
  PenLine,
  FileText,
  Bookmark,
  Share,
  MoreVertical,
  Pencil,
  MessageSquareWarning,
  Mic,
  Headphones,
  HelpCircle,
  TextCursorInput,
  MessageSquare,
} from 'lucide-react';
import {
  NotebookIcon,
  PronunciationModelIcon,
  SourceIcon,
  NotebookFlashcardIcon,
  ComicStoryIcon,
} from './Icons';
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
  selected?: boolean;
  isExisting?: boolean;
}

type TTSMode = 'front' | 'back' | 'both' | 'none';
type CreateSubTab = 'source' | 'lab';
type NotebookListTab = 'my-notebooks' | 'search' | 'collection';
type ViewMode = 'list' | 'editor';
type InitialSubTabProp = 'source' | 'lab' | 'flashcard' | 'story';
type TargetCefrFilterValue = StoryCefrLevelType | 'UNSET';
type BottomSheetType =
  | null
  | 'add-source'
  | 'flashcard-creator'
  | 'story-creator'
  | 'model'
  | 'tts'
  | 'cefr'
  | 'source'
  | 'length'
  | 'flashcard-tts'
  | 'flashcard-tts-model'
  | 'flashcard-source'
  | 'flashcard-list'
  | 'podcast-creator'
  | 'quiz-creator'
  | 'fill-blank-creator'
  | 'speaking-creator';

const NEW_DECK_VALUE = '__new__';
const SOURCE_PAGE_SIZE = 40;
const SOURCE_LOAD_MORE_DELAY_MS = 120;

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

// 画像OCR用に使用するGemini APIモデルID
const IMAGE_OCR_GEMINI_MODEL = 'gemini-3.5-flash-lite';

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

function getTtsProviderLabel(provider: TTSProvider): string {
  switch (provider) {
    case 'gemini-tts':
      return 'Gemini TTS';
    case 'elevenlabs':
      return 'ElevenLabs';
    default:
      return '標準モデル';
  }
}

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

function calculateAutoTargetWordCount(totalLength: number): number {
  return Math.max(1, Math.round(totalLength * 0.02));
}

function parseCardsFromTextFile(
  content: string
): { term: string; definition: string }[] {
  const lines = content
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const results: { term: string; definition: string }[] = [];

  lines.forEach((line, index) => {
    let term = '';
    let definition = '';

    if (line.includes('\t')) {
      const parts = line.split('\t');
      term = (parts[0] || '').trim();
      definition = parts.slice(1).join('\t').trim();
    } else if (line.includes(',')) {
      const commaIdx = line.indexOf(',');
      term = line.slice(0, commaIdx).trim();
      definition = line.slice(commaIdx + 1).trim();
    } else if (line.includes(':')) {
      const colonIdx = line.indexOf(':');
      term = line.slice(0, colonIdx).trim();
      definition = line.slice(colonIdx + 1).trim();
    } else if (line.includes('：')) {
      const colonIdx = line.indexOf('：');
      term = line.slice(0, colonIdx).trim();
      definition = line.slice(colonIdx + 1).trim();
    }

    term = term.replace(/^"(.*)"$/, '$1').trim();
    definition = definition.replace(/^"(.*)"$/, '$1').trim();

    if (!term || !definition) return;

    if (
      index === 0 &&
      /^(term|word|front|表|表面|単語)$/i.test(term) &&
      /^(definition|meaning|back|裏|裏面|意味|訳)$/i.test(definition)
    ) {
      return;
    }

    results.push({ term, definition });
  });

  return results;
}

async function resizeImageToBase64(
  file: File,
  maxDimension = 1600,
  quality = 0.8
): Promise<{ mimeType: string; data: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      try {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('画像の変換に失敗しました。');
        }
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const base64Data = dataUrl.split(',')[1];
        if (!base64Data) {
          throw new Error('画像データの生成に失敗しました。');
        }
        resolve({ mimeType: 'image/jpeg', data: base64Data });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`画像の読み込みに失敗しました: ${file.name}`));
    };

    img.src = objectUrl;
  });
}

async function extractCardsFromImages(
  files: File[],
  apiKey: string
): Promise<{ term: string; definition: string }[]> {
  const imageParts = await Promise.all(
    files.map(async (file) => {
      const { mimeType, data } = await resizeImageToBase64(file);
      return {
        inline_data: {
          mime_type: mimeType,
          data,
        },
      };
    })
  );

  const prompt = [
    '添付された画像（単語帳、ノート、プリント、スクリーンショット等）から、学習用の単語・表現とその意味（訳・解説）のペアをすべて抽出してください。',
    'ルール:',
    '- term に表面（英単語・熟語・用語など）、definition に裏面（日本語訳・意味など）を入れてください。',
    '- 単語番号やページ番号、見出しなどの不要な文字は除外してください。',
    '- 読み取れないノイズや意味のない文字列は含めないでください。',
    '- 必ず指定のJSON配列形式で返してください。',
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_OCR_GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
    apiKey.trim()
  )}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: prompt }, ...imageParts],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              term: { type: 'STRING' },
              definition: { type: 'STRING' },
            },
            required: ['term', 'definition'],
          },
        },
      },
    }),
  });

  if (!response.ok) {
    let detail = '';
    try {
      const errJson = await response.json();
      detail = errJson?.error?.message || '';
    } catch {
      // ignore
    }
    throw new Error(
      detail
        ? `画像からの読み取りに失敗しました: ${detail}`
        : `画像からの読み取りに失敗しました (HTTP ${response.status})`
    );
  }

  const json = await response.json();
  const rawText: string | undefined =
    json?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!rawText) {
    throw new Error('画像から単語を抽出できませんでした。');
  }

  const cleaned = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const parsed = JSON.parse(cleaned);
  if (!Array.isArray(parsed)) {
    throw new Error('抽出結果の形式が不正でした。');
  }

  return parsed
    .filter(
      (item): item is { term: string; definition: string } =>
        item &&
        typeof item.term === 'string' &&
        typeof item.definition === 'string' &&
        item.term.trim().length > 0 &&
        item.definition.trim().length > 0
    )
    .map((item) => ({
      term: item.term.trim(),
      definition: item.definition.trim(),
    }));
}

interface BottomSheetProps {
  isOpen: boolean;
  title?: string;
  onClose: () => void;
  fullHeight?: boolean;
  rightAction?: React.ReactNode;
  fixedHeader?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  title,
  onClose,
  fullHeight = false,
  rightAction,
  fixedHeader,
  footer,
  children,
}) => {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setDragY(0);
      setIsDragging(false);
      startYRef.current = null;
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    startYRef.current = e.clientY;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || startYRef.current === null) return;
    const delta = e.clientY - startYRef.current;
    setDragY(Math.max(0, delta));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setIsDragging(false);
    startYRef.current = null;

    if (dragY > 80) {
      setDragY(0);
      onClose();
    } else {
      setDragY(0);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px] transition-opacity"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-2xl bg-white rounded-t-[24px] shadow-2xl flex flex-col overflow-hidden ${
          fullHeight ? 'h-[96vh] max-h-[96vh]' : 'max-h-[92vh]'
        } ${isDragging ? '' : 'transition-transform duration-200 ease-out'}`}
        style={{ transform: `translateY(${dragY}px)` }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex-shrink-0 touch-none select-none cursor-grab active:cursor-grabbing"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerEnd}
          onPointerCancel={handlePointerEnd}
        >
          <div className="flex justify-center pt-3 pb-1">
            <div className="w-10 h-1 rounded-full bg-gray-300" />
          </div>

          <div className="relative flex items-center justify-center px-5 pt-2 pb-3 min-h-[48px]">
            <button
              type="button"
              onClick={onClose}
              aria-label="閉じる"
              className="absolute left-5 w-9 h-9 rounded-full bg-gray-100 hover:bg-gray-200 flex items-center justify-center text-gray-700 transition"
            >
              <X className="w-4 h-4" />
            </button>
            {title && (
              <h3 className="text-base font-bold text-gray-900">{title}</h3>
            )}
            {rightAction && (
              <div className="absolute right-5">{rightAction}</div>
            )}
          </div>
        </div>

        {fixedHeader && (
          <div className="flex-shrink-0 px-5 pb-3">{fixedHeader}</div>
        )}

        <div
          className={`flex-1 min-h-0 overflow-y-auto px-5 py-2 ${
            footer ? 'pb-4' : 'pb-8'
          }`}
        >
          {children}
        </div>

        {footer && (
          <div className="flex-shrink-0 px-5 pt-2 pb-6 bg-white border-t border-gray-100">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

interface AddModalProps {
  notebooks?: { id: string; name: string; description: string; createdAt: string; updatedAt?: string }[];
  onSaveSources?: (
    notebookInfo: { id?: string; name: string },
    newCardItems: { id: string; term: string; definition: string }[],
    ttsProvider?: TTSProvider
  ) => Promise<string>;
  onCreateDeckFromNotebook?: (
    deckInfo: {
      name: string;
      description: string;
      existingDeckId?: string;
      notebookId: string;
    },
    cardIds: string[],
    ttsProvider?: TTSProvider,
    autoStudy?: boolean
  ) => void;
  decks: Deck[];
  cards: Flashcard[];
  stories?: GeneratedStory[];
  settings: AppSettings;
  defaultDeckId?: string;
  initialSubTab?: InitialSubTabProp;
  onCreateSet: (
    deckInfo: {
      name: string;
      description: string;
      existingDeckId?: string;
      notebookName?: string;
    },
    cards: { term: string; definition: string }[],
    ttsProvider: TTSProvider,
    autoStudy?: boolean
  ) => void;
  onStoryCreated: (story: GeneratedStory, autoOpen?: boolean) => void;
  onUpdateSettings?: (settings: AppSettings) => void;
  onNavigateToSettings: () => void;
  onOpenSidebar?: () => void;
  onClose?: () => void;
  onRenameDeck?: (deckId: string, newName: string) => void;
  onDeleteDeck?: (deckId: string) => void;
  onDeleteNotebook?: (notebookId: string) => void;
  onEditCard?: (
    cardId: string,
    updates: { term: string; definition: string; ttsProvider: TTSProvider }
  ) => Promise<void> | void;
  onDeleteCard?: (cardId: string) => void;
  onSendFeedback?: () => void;
}

export const AddModal: React.FC<AddModalProps> = ({
  notebooks: notebooksProp = [],
  onSaveSources,
  onCreateDeckFromNotebook, 
  decks,
  cards,
  stories = [],
  settings,
  defaultDeckId,
  initialSubTab = 'source',
  onCreateSet,
  onStoryCreated,
  onUpdateSettings,
  onNavigateToSettings,
  onOpenSidebar,
  onClose,
  onRenameDeck,
  onDeleteDeck,
  onEditCard,
  onDeleteCard,
  onDeleteNotebook,
  onSendFeedback,
}) => {
  // 画面モード: 初期表示はマイノートブック一覧（defaultDeckId指定時は直接エディタへ）
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    defaultDeckId ? 'editor' : 'list'
  );
  const [notebookTab, setNotebookTab] =
    useState<NotebookListTab>('my-notebooks');
  const [notebookSearchQuery, setNotebookSearchQuery] = useState('');
  const [isSearchBarOpen, setIsSearchBarOpen] = useState(false);

  const [activeSubTab, setActiveSubTab] = useState<CreateSubTab>(() =>
    initialSubTab === 'source' ? 'source' : 'lab'
  );

  // ボトムシート管理（共通）
  const [activeSheet, setActiveSheet] = useState<BottomSheetType>(null);
  const [returnSheet, setReturnSheet] = useState<BottomSheetType>(null);
  const [deckSearchQuery, setDeckSearchQuery] = useState('');

  // ヘッダー3点メニュー＆名前変更モーダル用
  const [isNotebookMenuOpen, setIsNotebookMenuOpen] = useState(false);
  const [isRenameModalOpen, setIsRenameModalOpen] = useState(false);
  const [renameInput, setRenameInput] = useState('');

  // ソース長押しアクションシート＆編集シート用
  const [longPressedCard, setLongPressedCard] = useState<CardRow | null>(null);
  const [editingCard, setEditingCard] = useState<CardRow | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openSubSheet = (sheet: BottomSheetType, parent: BottomSheetType) => {
    setReturnSheet(parent);
    setActiveSheet(sheet);
  };

  const closeSubSheet = () => {
    if (returnSheet) {
      setActiveSheet(returnSheet);
      setReturnSheet(null);
    } else {
      setActiveSheet(null);
    }
  };

  // ==========================================
  // ノートブック用ステート
  // ==========================================
  const [selectedDeckId, setSelectedDeckId] = useState<string>(
    defaultDeckId || NEW_DECK_VALUE
  );
  const [title, setTitle] = useState(() => {
    if (!defaultDeckId) return '';
    return decks.find((d) => d.id === defaultDeckId)?.name || '';
  });
  const [description, setDescription] = useState(() => {
    if (!defaultDeckId) return '';
    return decks.find((d) => d.id === defaultDeckId)?.description || '';
  });

  const [currentNotebookId, setCurrentNotebookId] = useState<string | null>(null);

  // ==========================================
  // フラッシュカード作成シート専用ステート（ノートブック名と分離）
  // ==========================================
  const [flashcardTitle, setFlashcardTitle] = useState('');
  const [flashcardDescription, setFlashcardDescription] = useState('');
  const [flashcardTtsProvider, setFlashcardTtsProvider] =
    useState<TTSProvider>('web-speech');

  // 追加済みカード（ソース）リスト
  const [stagedCards, setStagedCards] = useState<CardRow[]>(() => {
    if (!defaultDeckId) return [];
    return cards
      .filter((c) => c.deckId === defaultDeckId)
      .map((c) => ({
        id: c.id,
        term: c.term,
        definition: c.definition,
        selected: true,
        isExisting: true,
      }));
  });
  const [sourceSortOrder, setSourceSortOrder] = useState<'newest' | 'oldest'>(
    'newest'
  );
  const [isSourceSortMenuOpen, setIsSourceSortMenuOpen] = useState(false);
  const [sourceVisibleCount, setSourceVisibleCount] =
    useState<number>(SOURCE_PAGE_SIZE);
  const sourceLoadMoreRef = useRef<HTMLDivElement | null>(null);

  // 外部から defaultDeckId が変わったときに該当ノートブックを開く
  useEffect(() => {
    if (defaultDeckId) {
      const targetDeck = decks.find((d) => d.id === defaultDeckId);
      setSelectedDeckId(defaultDeckId);
      setTitle(targetDeck?.name || '');
      setDescription(targetDeck?.description || '');
      setStagedCards(
        cards
          .filter((c) => c.deckId === defaultDeckId)
          .map((c) => ({
            id: c.id,
            term: c.term,
            definition: c.definition,
            selected: true,
            isExisting: true,
          }))
      );
      setActiveSubTab('source');
      setViewMode('editor');
    }
  }, [defaultDeckId]);

  const sortedStagedCards = useMemo(() => {
    const list = [...stagedCards];
    return sourceSortOrder === 'newest' ? list.reverse() : list;
  }, [stagedCards, sourceSortOrder]);

  useEffect(() => {
    setSourceVisibleCount(SOURCE_PAGE_SIZE);
  }, [sourceSortOrder, selectedDeckId, viewMode]);

  const visibleSortedStagedCards = useMemo(
    () => sortedStagedCards.slice(0, sourceVisibleCount),
    [sortedStagedCards, sourceVisibleCount]
  );
  const hasMoreSourceCards = sourceVisibleCount < sortedStagedCards.length;

  useEffect(() => {
    if (
      viewMode !== 'editor' ||
      activeSubTab !== 'source' ||
      !hasMoreSourceCards
    ) {
      return;
    }
    const target = sourceLoadMoreRef.current;
    if (!target) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let triggered = false;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !triggered) {
          triggered = true;
          timer = setTimeout(() => {
            startTransition(() => {
              setSourceVisibleCount((prev) =>
                Math.min(prev + SOURCE_PAGE_SIZE, sortedStagedCards.length)
              );
            });
          }, SOURCE_LOAD_MORE_DELAY_MS);
        }
      },
      { rootMargin: '80px' }
    );

    observer.observe(target);
    return () => {
      observer.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [
    viewMode,
    activeSubTab,
    hasMoreSourceCards,
    sortedStagedCards.length,
    sourceVisibleCount,
  ]);

  const notebooks = useMemo(() => {
    return notebooksProp.map((nb) => {
      const nbCards = cards.filter((c) => c.notebookId === nb.id);
      const rawDate = nb.updatedAt || nb.createdAt;
      const dateLabel = rawDate
        ? new Date(rawDate).toLocaleDateString('ja-JP')
        : '—';

      return {
        id: nb.id,
        name: nb.name,
        description: nb.description,
        sourceCount: nbCards.length,
        dateLabel,
      };
    });
  }, [notebooksProp, cards]);

  const filteredNotebooks = useMemo(() => {
    const q = notebookSearchQuery.trim().toLowerCase();
    if (!q) return notebooks;
    return notebooks.filter(
      (nb) =>
        nb.name.toLowerCase().includes(q) ||
        nb.description?.toLowerCase().includes(q)
    );
  }, [notebooks, notebookSearchQuery]);

  const currentNotebookStories = useMemo(() => {
    if (selectedDeckId === NEW_DECK_VALUE) return [];
    const deckCards = cards.filter((c) => c.deckId === selectedDeckId);
    const cardTerms = new Set(
      deckCards.map((c) => c.term.toLowerCase().trim()).filter(Boolean)
    );
    if (cardTerms.size === 0) return [];

    return stories.filter((story) => {
      const text = (story.titleEn || '').toLowerCase();
      return Array.from(cardTerms).some((term) => text.includes(term));
    });
  }, [selectedDeckId, cards, stories]);

  const currentNotebookFlashcards = useMemo(() => {
    if (selectedDeckId === NEW_DECK_VALUE) return [];
    const targetDeck = decks.find((d) => d.id === selectedDeckId);
    if (!targetDeck) return [];
    const count = cards.filter((c) => c.deckId === selectedDeckId).length;
    if (count === 0) return [];
    const rawDate =
      (targetDeck as { updatedAt?: string; createdAt?: string }).updatedAt ||
      (targetDeck as { createdAt?: string }).createdAt;
    const dateLabel = rawDate
      ? new Date(rawDate).toLocaleDateString('ja-JP')
      : '';
    return [{ id: targetDeck.id, name: targetDeck.name, count, dateLabel }];
  }, [selectedDeckId, decks, cards]);

  type LabMaterialType = 'podcast' | 'quiz' | 'fill-blank' | 'speaking';
  interface GeneratedLabMaterial {
    id: string;
    type: LabMaterialType;
    title: string;
    deckId: string;
    createdAt: string;
  }

  const [labMaterials, setLabMaterials] = useState<GeneratedLabMaterial[]>([]);
  const currentNotebookLabMaterials = useMemo(
    () => labMaterials.filter((m) => m.deckId === selectedDeckId),
    [labMaterials, selectedDeckId]
  );

  const handleCreateLabMaterial = (type: LabMaterialType, label: string) => {
    const newItem: GeneratedLabMaterial = {
      id: `${type}-${Date.now()}`,
      type,
      title: `${title || 'ノートブック'} - ${label}`,
      deckId: selectedDeckId,
      createdAt: new Date().toLocaleDateString('ja-JP'),
    };
    setLabMaterials((prev) => [newItem, ...prev]);
    setReturnSheet(null);
    setActiveSheet(null);
  };

    const handleOpenNewNotebook = () => {
    setCurrentNotebookId(null);
    setSelectedDeckId(NEW_DECK_VALUE);
    setTitle('無題');
    setDescription('');
    setStagedCards([]);
    setSourceImportError(null);
    setReturnSheet(null);
    setActiveSubTab('source');
    setViewMode('editor');
    setActiveSheet('add-source');
  };

  const handleOpenExistingNotebook = (notebookId: string) => {
    setCurrentNotebookId(notebookId);
    const targetNb = notebooksProp.find((nb) => nb.id === notebookId);
    setTitle(targetNb?.name || '');
    setDescription(targetNb?.description || '');

    const existingRows: CardRow[] = cards
      .filter((c) => c.notebookId === notebookId)
      .map((c) => ({
        id: c.id,
        term: c.term,
        definition: c.definition,
        selected: true,
        isExisting: true,
      }));
    setStagedCards(existingRows);

    // このノートブックに紐付くデッキがあれば初期選択、なければ新規作成
    const linkedDeck = decks.find((d) => d.notebookId === notebookId);
    setSelectedDeckId(linkedDeck?.id || NEW_DECK_VALUE);

    setActiveSubTab('source');
    setViewMode('editor');
  };

  const startCardLongPress = (row: CardRow) => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setLongPressedCard(row);
    }, 450);
  };

  const cancelCardLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleShareNotebook = async () => {
    const shareTitle = title || 'マイノートブック';
    const shareText = stagedCards
      .map((c) => `${c.term}: ${c.definition}`)
      .join('\n');

    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, text: shareText });
      } catch {
        // キャンセル時は何もしない
      }
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(`${shareTitle}\n\n${shareText}`);
      alert('ノートブックの内容をクリップボードにコピーしました。');
    }
  };

  const handleConfirmRename = () => {
    const trimmed = renameInput.trim();
    if (!trimmed) return;
    setTitle(trimmed);
    if (!isNewDeck && onRenameDeck) {
      onRenameDeck(selectedDeckId, trimmed);
    }
    setIsRenameModalOpen(false);
  };

  const handleConfirmDeleteDeck = () => {
  if (
    !confirm(
      `「${title || 'このノートブック'}」を削除しますか？\nこのノートブックで作成されたソースやフラッシュカードもすべて削除されます。`
    )
  ) {
    return;
  }

  if (currentNotebookId && onDeleteNotebook) {
    onDeleteNotebook(currentNotebookId);
  } else if (!isNewDeck && onDeleteDeck) {
    onDeleteDeck(selectedDeckId);
  }

  setIsNotebookMenuOpen(false);
  setViewMode('list');
};

  const [isExtractingImages, setIsExtractingImages] = useState(false);
  const [sourceImportError, setSourceImportError] = useState<string | null>(
    null
  );
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  const isNewDeck = selectedDeckId === NEW_DECK_VALUE;

    // 自動保存済みのカードIDを記録するRef（二重保存を防ぐ）
  const autoSavedCardIdsRef = useRef<Set<string>>(new Set());

  // ノートブックを開き直したときに既存のカードIDを登録
  useEffect(() => {
    autoSavedCardIdsRef.current = new Set(
      stagedCards.filter((r) => r.isExisting).map((r) => r.id)
    );
  }, [selectedDeckId, viewMode]);

  // ソースが1つでも有効な状態（表と裏が入力済み）で追加されたら自動で保存
    useEffect(() => {
    if (viewMode !== 'editor') return;

    const unsavedValidCards = stagedCards.filter(
      (r) =>
        !r.isExisting &&
        !autoSavedCardIdsRef.current.has(r.id) &&
        r.term.trim().length > 0 &&
        r.definition.trim().length > 0
    );

    if (unsavedValidCards.length === 0) return;

    unsavedValidCards.forEach((c) => autoSavedCardIdsRef.current.add(c.id));

    const save = async () => {
      const nbName = title.trim() || '無題';
      if (onSaveSources) {
        const savedNotebookId = await onSaveSources(
          { id: currentNotebookId ?? undefined, name: nbName },
          unsavedValidCards.map((c) => ({
            id: c.id,
            term: c.term.trim(),
            definition: c.definition.trim(),
          })),
          flashcardTtsProvider
        );
        if (!currentNotebookId && savedNotebookId) {
          setCurrentNotebookId(savedNotebookId);
        }
      } else {
        onCreateSet(
          {
            notebookName: nbName,
            name: nbName,
            description: description.trim(),
            existingDeckId: isNewDeck ? undefined : selectedDeckId,
          },
          unsavedValidCards.map((c) => ({
            term: c.term.trim(),
            definition: c.definition.trim(),
          })),
          flashcardTtsProvider,
          false
        );
      }

      setStagedCards((prev) =>
        prev.map((row) =>
          autoSavedCardIdsRef.current.has(row.id)
            ? { ...row, isExisting: true }
            : row
        )
      );
    };

    save();
  }, [
    stagedCards,
    viewMode,
    currentNotebookId,
    isNewDeck,
    selectedDeckId,
    title,
    description,
    flashcardTtsProvider,
    onSaveSources,
    onCreateSet,
  ]);

  const selectedValidCards = useMemo(
    () =>
      stagedCards.filter(
        (r) => r.selected !== false && r.term.trim() && r.definition.trim()
      ),
    [stagedCards]
  );

  const totalCardCount = selectedValidCards.length;

  const isAllStagedSelected = useMemo(
    () =>
      stagedCards.length > 0 && stagedCards.every((r) => r.selected !== false),
    [stagedCards]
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
      // ignore
    }
  }, [targetCefrFilters]);

  useEffect(() => {
    if (
      storyDeckId !== 'all' &&
      decks.length > 0 &&
      !decks.some((d) => d.id === storyDeckId)
    ) {
      setStoryDeckId('all');
    }
  }, [decks, storyDeckId]);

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
      // ignore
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

  const handleAddEmptyCard = () => {
    setSourceImportError(null);
    setStagedCards((prev) => [
      ...prev,
      {
        id: `card-${Date.now()}-${Math.random()}`,
        term: '',
        definition: '',
        selected: true,
        isExisting: false,
      },
    ]);
    setTimeout(() => {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 50);
  };

  const handleStagedCardChange = (
    id: string,
    field: 'term' | 'definition',
    value: string
  ) => {
    setStagedCards((prev) =>
      prev.map((row) => (row.id === id ? { ...row, [field]: value } : row))
    );
  };

  const handleToggleStagedCardSelected = (id: string) => {
    setStagedCards((prev) =>
      prev.map((row) =>
        row.id === id ? { ...row, selected: row.selected === false } : row
      )
    );
  };

  const handleToggleAllStagedSelected = () => {
    const nextValue = !isAllStagedSelected;
    setStagedCards((prev) =>
      prev.map((row) => ({ ...row, selected: nextValue }))
    );
  };

  const handleDeleteStagedCard = (id: string) => {
    const target = stagedCards.find((row) => row.id === id);
    if (target?.isExisting && onDeleteCard) {
      onDeleteCard(id);
    }
    setStagedCards((prev) => prev.filter((row) => row.id !== id));
  };

  const handleSaveEditedCard = async () => {
    if (!editingCard) return;
    const trimmedTerm = editingCard.term.trim();
    const trimmedDef = editingCard.definition.trim();

    if (!trimmedTerm || !trimmedDef) {
      alert('表面と裏面の両方を入力してください。');
      return;
    }

    handleStagedCardChange(editingCard.id, 'term', trimmedTerm);
    handleStagedCardChange(editingCard.id, 'definition', trimmedDef);

    if (editingCard.isExisting && onEditCard) {
      await onEditCard(editingCard.id, {
        term: trimmedTerm,
        definition: trimmedDef,
        ttsProvider: 'web-speech',
      });
    }

    setEditingCard(null);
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
    closeSubSheet();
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

  const extractCardsAndAppend = async (files: File[]) => {
    if (files.length === 0) return;

    if (!settings.geminiApiKey?.trim()) {
      setSourceImportError('設定画面で Gemini APIキーを登録してください。');
      return;
    }

    setIsExtractingImages(true);
    try {
      const extracted = await extractCardsFromImages(
        files,
        settings.geminiApiKey
      );

      if (extracted.length === 0) {
        setSourceImportError(
          '画像から単語と意味のペアを見つけられませんでした。文字がはっきり写った画像でお試しください。'
        );
        return;
      }

      const newRows: CardRow[] = extracted.map((item) => ({
        id: `card-${Date.now()}-${Math.random()}`,
        term: item.term,
        definition: item.definition,
        selected: true,
        isExisting: false,
      }));

      setStagedCards((prev) => [...prev, ...newRows]);
    } catch (err: any) {
      setSourceImportError(
        err?.message || '画像からの単語抽出に失敗しました。'
      );
    } finally {
      setIsExtractingImages(false);
    }
  };

  const handleImageFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setSourceImportError(null);
    const imageFiles = Array.from(fileList).filter((file) =>
      file.type.startsWith('image/')
    );
    e.target.value = '';

    if (imageFiles.length > 0) {
      if (activeSheet === 'add-source') {
        setActiveSheet(null);
      }
      setActiveSubTab('source');
      await extractCardsAndAppend(imageFiles);
    }
  };

  const handleDocumentFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setSourceImportError(null);
    const files = Array.from(fileList);
    e.target.value = '';

    const imageFiles = files.filter((f) => f.type.startsWith('image/'));
    const textFiles = files.filter((f) => !f.type.startsWith('image/'));

    if (activeSheet === 'add-source') {
      setActiveSheet(null);
    }
    setActiveSubTab('source');

    if (textFiles.length > 0) {
      try {
        const extractedAll: { term: string; definition: string }[] = [];
        for (const file of textFiles) {
          const text = await file.text();
          const parsed = parseCardsFromTextFile(text);
          extractedAll.push(...parsed);
        }

        if (extractedAll.length === 0 && imageFiles.length === 0) {
          setSourceImportError(
            'ファイルから単語と意味のペアを読み取れませんでした。カンマ（CSV）またはタブ（TSV）区切りのファイルをお試しください。'
          );
        } else if (extractedAll.length > 0) {
          const newRows: CardRow[] = extractedAll.map((item) => ({
            id: `card-${Date.now()}-${Math.random()}`,
            term: item.term,
            definition: item.definition,
            selected: true,
            isExisting: false,
          }));
          setStagedCards((prev) => [...prev, ...newRows]);
        }
      } catch {
        setSourceImportError('ファイルの読み込みに失敗しました。');
      }
    }

    if (imageFiles.length > 0) {
      await extractCardsAndAppend(imageFiles);
    }
  };

  const handleAudioFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    e.target.value = '';
    setActiveSheet(null);
    setActiveSubTab('source');
    setSourceImportError('録音からの単語抽出機能は準備中です。');
  };

    const handleSaveCards = (autoStudy = false) => {
    const targetCardIds = selectedValidCards.map((r) => r.id);

    if (targetCardIds.length === 0) {
      alert('少なくとも1枚、表と裏の両方を入力して選択してください。');
      return;
    }

    if (isNewDeck && !flashcardTitle.trim()) {
      alert('フラッシュカードセットのタイトルを入力してください。');
      return;
    }

    if (onCreateDeckFromNotebook && currentNotebookId) {
      onCreateDeckFromNotebook(
        {
          name: flashcardTitle.trim(),
          description: flashcardDescription.trim(),
          existingDeckId: isNewDeck ? undefined : selectedDeckId,
          notebookId: currentNotebookId,
        },
        targetCardIds,
        flashcardTtsProvider,
        autoStudy
      );
    } else {
      const validCards = selectedValidCards
        .filter((r) => !r.isExisting)
        .map((r) => ({
          term: r.term.trim(),
          definition: r.definition.trim(),
        }));
      onCreateSet(
        {
          notebookName: title.trim() || '無題',
          name: flashcardTitle.trim(),
          description: flashcardDescription.trim(),
          existingDeckId: isNewDeck ? undefined : selectedDeckId,
        },
        validCards,
        flashcardTtsProvider,
        autoStudy
      );
    }

    setReturnSheet(null);
    setActiveSheet(null);
  };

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

  const selectedFlashcardTtsLabel = useMemo(
    () => getTtsProviderLabel(flashcardTtsProvider),
    [flashcardTtsProvider]
  );

  const selectedTtsLabel = useMemo(
    () => getTtsProviderLabel(storyTtsProvider),
    [storyTtsProvider]
  );

  const selectedLengthLabel = useMemo(() => {
    return (
      LENGTH_OPTIONS.find((opt) => opt.value === storyLength)?.label || '標準'
    );
  }, [storyLength]);

  const ttsProviderOptions: { value: TTSProvider; label: string; sub: string }[] =
    useMemo(
      () => [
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
      ],
      [settings.geminiApiKey, settings.elevenlabsApiKey]
    );

  const idealAutoWordCount = calculateAutoTargetWordCount(storyLength);
  const resolvedWordCount =
    targetStoryCards.length === 0
      ? 0
      : Math.min(targetStoryCards.length, idealAutoWordCount);

  const existingTitles = useMemo(
    () => stories.map((s) => s.titleEn),
    [stories]
  );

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
      } else {
        setReturnSheet(null);
        setActiveSheet(null);
      }
    } catch (err: any) {
      setStoryErrorMsg(err?.message || 'ストーリーの生成に失敗しました。');
    } finally {
      setIsGeneratingStory(false);
      setGeneratingAction(null);
    }
  };

  // ==========================================
  // 新規追加を押した直後の画面：マイノートブック一覧
  // ==========================================
  if (viewMode === 'list') {
   return (
    <div className="min-h-screen bg-white text-gray-900 pb-28">
        <div className="px-4 sm:px-6 pt-3 pb-2 max-w-2xl mx-auto flex items-center justify-between">
          <div>
            {onOpenSidebar ? (
              <button
                type="button"
                onClick={onOpenSidebar}
                aria-label="サイドバーを開く"
                className="p-2 -ml-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95"
              >
                <Menu className="w-6 h-6" />
              </button>
            ) : onClose ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="p-2 -ml-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95"
              >
                <ArrowLeft className="w-6 h-6" />
              </button>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsSearchBarOpen((prev) => {
                if (prev) setNotebookSearchQuery('');
                return !prev;
              });
            }}
            aria-label="マイノートブックとコレクションを検索"
            className="p-2 -mr-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95"
          >
            {isSearchBarOpen ? (
              <X className="w-5 h-5" />
            ) : (
              <Search className="w-5 h-5" />
            )}
          </button>
        </div>

        {isSearchBarOpen && (
          <div className="px-4 sm:px-6 pb-3 max-w-2xl mx-auto">
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                value={notebookSearchQuery}
                onChange={(e) => setNotebookSearchQuery(e.target.value)}
                placeholder="マイノートブック・コレクションを検索"
                className="w-full bg-white border border-gray-200 rounded-full pl-11 pr-10 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] shadow-xs"
              />
              {notebookSearchQuery && (
                <button
                  type="button"
                  onClick={() => setNotebookSearchQuery('')}
                  aria-label="検索をクリア"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="sticky top-0 z-20 bg-white/95 backdrop-blur-sm pt-1 pb-3 px-4 sm:px-6">
          <div className="max-w-2xl mx-auto flex items-center gap-2 overflow-x-auto">
            {(
              [
                { id: 'my-notebooks', label: 'マイノートブック' },
                { id: 'search', label: '検索' },
                { id: 'collection', label: 'コレクション' },
              ] as { id: NotebookListTab; label: string }[]
            ).map((tab) => {
              const active = notebookTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setNotebookTab(tab.id)}
                  className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all ${
                    active
                      ? 'bg-[#E6E8EC] text-gray-900'
                      : 'text-gray-500 hover:bg-gray-200/50 hover:text-gray-800'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-4 sm:px-6 max-w-2xl mx-auto space-y-3 pt-1">
          {notebookTab === 'search' ? (
            <div className="py-16 text-center text-sm text-gray-400">
              共有コンテンツはまだありません
            </div>
          ) : notebookTab === 'collection' ? (
            <div className="py-16 text-center space-y-3 bg-white rounded-2xl border border-gray-200/60">
              <div className="w-12 h-12 rounded-xl bg-[#F2F4F7] mx-auto flex items-center justify-center text-gray-400">
                <Bookmark className="w-6 h-6" />
              </div>
              <div className="space-y-1 px-4">
                <p className="text-sm font-semibold text-gray-700">
                  コレクションはまだありません
                </p>
                <p className="text-xs text-gray-400">
                  お気に入りのノートブックをここにまとめることができます
                </p>
              </div>
            </div>
          ) : filteredNotebooks.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-400">
              {notebookSearchQuery
                ? '一致するノートブックが見つかりません'
                : 'まだマイノートブックがありません'}
            </div>
          ) : (
            filteredNotebooks.map((nb) => (
              <div
                key={nb.id}
                onClick={() => handleOpenExistingNotebook(nb.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    handleOpenExistingNotebook(nb.id);
                  }
                }}
                className="w-full p-4 rounded-2xl bg-[#F0F1F4] hover:bg-[#E6E8EC] transition cursor-pointer flex items-center gap-3.5"
              >
                <NotebookIcon className="w-5 h-5 text-gray-700 flex-shrink-0" />

                <div className="flex-1 min-w-0 space-y-0.5">
                  <div className="text-sm sm:text-base font-normal text-gray-900 truncate">
                    {nb.name}
                  </div>
                  <div className="text-xs text-gray-500">
                    {nb.sourceCount}件のソース・{nb.dateLabel}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="fixed bottom-0 left-0 right-0 z-30 pointer-events-none pt-6 pb-5 px-4 sm:px-6">
          <div className="max-w-2xl mx-auto flex items-center justify-end pointer-events-auto">
            <button
              type="button"
              aria-label="新しいノートブックを作成"
              onClick={handleOpenNewNotebook}
              className="w-20 h-20 rounded-2xl bg-[#B5DCFF] hover:bg-[#9FD0FF] text-gray-900 shadow-md flex items-center justify-center transition active:scale-95"
            >
              <Plus className="w-8 h-8 stroke-[2.4]" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-white text-gray-900">
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleImageFilesSelected}
        className="hidden"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleImageFilesSelected}
        className="hidden"
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain,image/*"
        multiple
        onChange={handleDocumentFilesSelected}
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        capture="user"
        onChange={handleAudioFileSelected}
        className="hidden"
      />

      {/* 1. 最上部ヘッダー */}
      <div className="px-4 sm:px-6 pt-3 pb-1 max-w-2xl mx-auto flex items-center justify-between gap-2 relative">
        <div className="flex items-center space-x-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            aria-label="マイノートブック一覧へ戻る"
            className="p-2 -ml-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95 flex-shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <h1 className="text-lg sm:text-xl font-normal text-gray-900 tracking-tight truncate">
            {title || '無題'}
          </h1>
        </div>

        <div className="flex items-center space-x-1 flex-shrink-0 relative">
          <button
            type="button"
            onClick={handleShareNotebook}
            aria-label="共有"
            className="p-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95"
          >
            <Share className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => setIsNotebookMenuOpen((prev) => !prev)}
            aria-label="メニュー"
            className="p-2 -mr-2 rounded-full text-gray-700 hover:text-gray-900 hover:bg-gray-200/70 transition active:scale-95"
          >
            <MoreVertical className="w-5 h-5" />
          </button>

          {isNotebookMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40"
                onClick={() => setIsNotebookMenuOpen(false)}
              />
              <div className="absolute right-0 top-11 z-50 w-60 bg-white rounded-2xl shadow-xl border border-gray-100 py-2 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setIsNotebookMenuOpen(false);
                    setRenameInput(title);
                    setIsRenameModalOpen(true);
                  }}
                  className="w-full px-4 py-3 text-left text-sm font-medium text-gray-900 hover:bg-gray-50 flex items-center space-x-3 transition"
                >
                  <Pencil className="w-4 h-4 text-gray-700 flex-shrink-0" />
                  <span>ノートブック名を変更</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsNotebookMenuOpen(false);
                    if (onSendFeedback) {
                      onSendFeedback();
                    } else {
                      alert('フィードバック機能は準備中です。');
                    }
                  }}
                  className="w-full px-4 py-3 text-left text-sm font-medium text-gray-900 hover:bg-gray-50 flex items-center space-x-3 transition"
                >
                  <MessageSquareWarning className="w-4 h-4 text-gray-700 flex-shrink-0" />
                  <span>フィードバックを送信</span>
                </button>

                <div className="my-1 border-t border-gray-100" />

                <button
                  type="button"
                  onClick={handleConfirmDeleteDeck}
                  className="w-full px-4 py-3 text-left text-sm font-medium text-rose-600 hover:bg-rose-50 flex items-center space-x-3 transition"
                >
                  <Trash2 className="w-4 h-4 text-rose-600 flex-shrink-0" />
                  <span>ノートブックを削除</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* 2. ピル型セグメントボタン（ソース / ラボ） */}
      <div className="sticky top-0 z-30 pointer-events-none bg-white pt-2 pb-3 px-4 sm:px-6">
        <div className="max-w-2xl mx-auto pointer-events-auto">
          <div className="grid grid-cols-2 bg-[#F0F1F4] backdrop-blur-sm p-1 rounded-full">
            <button
              type="button"
              onClick={() => setActiveSubTab('source')}
              className={`py-2.5 rounded-full text-sm font-semibold transition-all ${
                activeSubTab === 'source'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              ソース
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('lab')}
              className={`py-2.5 rounded-full text-sm font-semibold transition-all ${
                activeSubTab === 'lab'
                  ? 'bg-white text-gray-900 shadow-xs'
                  : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              ラボ
            </button>
          </div>
        </div>
      </div>

      {/* 3. メインコンテンツ */}
      <div className="space-y-4 pb-32 pt-1 px-4 sm:px-6 max-w-2xl mx-auto">
        {activeSubTab === 'source' ? (
          <div className="space-y-4">
            {sourceImportError && (
              <div className="flex items-start justify-between gap-2 bg-rose-50 border border-rose-200 text-rose-700 rounded-2xl px-4 py-3 text-xs">
                <div className="flex items-start space-x-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{sourceImportError}</span>
                </div>
                {!settings.geminiApiKey?.trim() && (
                  <button
                    type="button"
                    onClick={onNavigateToSettings}
                    className="flex items-center space-x-1 font-bold text-rose-800 hover:underline flex-shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>設定へ</span>
                  </button>
                )}
              </div>
            )}

            {stagedCards.length === 0 && !isExtractingImages ? (
              <div className="py-20 text-center space-y-3">
                <div className="flex justify-center text-gray-400">
                  <SourceIcon className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-gray-700">
                    ソースがまだありません
                  </p>
                  <p className="text-xs text-gray-400 leading-relaxed">
                    右下のボタンからカメラ・写真・録音・テキストで
                    <br />
                    単語を追加してください
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <div className="relative flex items-center justify-between px-1 pb-2">
                  <span className="text-sm font-semibold text-gray-700">
                    ソース（{stagedCards.length}）
                  </span>

                  <button
                    type="button"
                    onClick={() => setIsSourceSortMenuOpen((prev) => !prev)}
                    aria-label="並び替え"
                    className="p-2 -mr-2 rounded-full text-gray-700 hover:bg-gray-200/70 transition active:scale-95"
                  >
                    <ListFilter className="w-5 h-5" />
                  </button>

                  {isSourceSortMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setIsSourceSortMenuOpen(false)}
                      />
                      <div className="absolute right-0 top-10 z-50 w-52 bg-white rounded-2xl shadow-xl border border-gray-100 py-2 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            setSourceSortOrder('newest');
                            setIsSourceSortMenuOpen(false);
                          }}
                          className="w-full px-5 py-3 text-left text-sm font-medium text-gray-900 hover:bg-gray-50 flex items-center justify-between transition"
                        >
                          <span>新しい順</span>
                          {sourceSortOrder === 'newest' && (
                            <Check className="w-4 h-4 text-gray-900 stroke-[2.2]" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSourceSortOrder('oldest');
                            setIsSourceSortMenuOpen(false);
                          }}
                          className="w-full px-5 py-3 text-left text-sm font-medium text-gray-900 hover:bg-gray-50 flex items-center justify-between transition"
                        >
                          <span>古い順</span>
                          {sourceSortOrder === 'oldest' && (
                            <Check className="w-4 h-4 text-gray-900 stroke-[2.2]" />
                          )}
                        </button>
                      </div>
                    </>
                  )}
                </div>

                <div className="space-y-0.5">
                  {isExtractingImages && sourceSortOrder === 'newest' && (
                    <div className="flex items-center gap-3.5 px-1 py-2.5 rounded-xl select-none">
                      <Loader2 className="w-[22px] h-[22px] text-gray-500 animate-spin flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-gray-500 truncate">
                          画像を読み取り中...
                        </span>
                      </div>
                    </div>
                  )}

                  {visibleSortedStagedCards.map((row) => (
                    <div
                      key={row.id}
                      onPointerDown={() => startCardLongPress(row)}
                      onPointerUp={cancelCardLongPress}
                      onPointerLeave={cancelCardLongPress}
                      onPointerCancel={cancelCardLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setLongPressedCard(row);
                      }}
                      className="group flex items-center gap-3.5 px-1 py-2.5 rounded-xl hover:bg-gray-200/40 transition select-none"
                    >
                      <NotebookFlashcardIcon className="w-[22px] h-[22px] text-gray-700 flex-shrink-0" />

                      <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-2 gap-0.5 sm:gap-3">
                        <span className="text-sm font-semibold text-gray-900 truncate">
                          {row.term.trim() || '（未入力の単語）'}
                        </span>
                        <span className="text-xs sm:text-sm text-gray-500 truncate">
                          {row.definition.trim() || '（意味未入力）'}
                        </span>
                      </div>
                    </div>
                  ))}

                  {isExtractingImages && sourceSortOrder === 'oldest' && (
                    <div className="flex items-center gap-3.5 px-1 py-2.5 rounded-xl select-none">
                      <Loader2 className="w-[22px] h-[22px] text-gray-500 animate-spin flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <span className="text-sm font-medium text-gray-500 truncate">
                          画像を読み取り中...
                        </span>
                      </div>
                    </div>
                  )}

                  {hasMoreSourceCards && (
                    <div
                      ref={sourceLoadMoreRef}
                      className="flex items-center justify-center py-4 text-gray-400"
                      aria-label="読み込み中"
                    >
                      <Loader2 className="w-5 h-5 animate-spin" />
                    </div>
                  )}
                  <div ref={listEndRef} />
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="pt-2 space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setFlashcardTitle('');
                  setFlashcardDescription('');
                  setReturnSheet(null);
                  setActiveSheet('flashcard-creator');
                }}
                className="flex items-center gap-3 px-5 py-4 min-h-[60px] rounded-full bg-white hover:bg-gray-50 border border-gray-200/90 text-left transition active:scale-[0.98]"
              >
                <NotebookFlashcardIcon className="w-5 h-5 text-amber-500 flex-shrink-0" />
                <span className="text-[14px] font-normal text-gray-900 truncate">
                  フラッシュカード
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setStoryErrorMsg(null);
                  setStorySuccessMsg(null);
                  setReturnSheet(null);
                  setActiveSheet('story-creator');
                }}
                className="flex items-center gap-3 px-5 py-4 min-h-[60px] rounded-full bg-white hover:bg-gray-50 border border-gray-200/90 text-left transition active:scale-[0.98]"
              >
                <ComicStoryIcon className="w-5 h-5 text-fuchsia-600 flex-shrink-0" />
                <span className="text-[14px] font-normal text-gray-900 truncate">
                  ストーリー
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setReturnSheet(null);
                  setActiveSheet('podcast-creator');
                }}
                className="flex items-center gap-3 px-5 py-4 min-h-[60px] rounded-full bg-white hover:bg-gray-50 border border-gray-200/90 text-left transition active:scale-[0.98]"
              >
                <Headphones className="w-5 h-5 text-blue-600 flex-shrink-0" />
                <span className="text-[14px] font-normal text-gray-900 truncate">
                  ポッドキャスト
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setReturnSheet(null);
                  setActiveSheet('quiz-creator');
                }}
                className="flex items-center gap-3 px-5 py-4 min-h-[60px] rounded-full bg-white hover:bg-gray-50 border border-gray-200/90 text-left transition active:scale-[0.98]"
              >
                <HelpCircle className="w-5 h-5 text-teal-600 flex-shrink-0" />
                <span className="text-[14px] font-normal text-gray-900 truncate">
                  クイズ
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setReturnSheet(null);
                  setActiveSheet('fill-blank-creator');
                }}
                className="flex items-center gap-3 px-5 py-4 min-h-[60px] rounded-full bg-white hover:bg-gray-50 border border-gray-200/90 text-left transition active:scale-[0.98]"
              >
                <TextCursorInput className="w-5 h-5 text-violet-600 flex-shrink-0" />
                <span className="text-[14px] font-normal text-gray-900 truncate">
                  穴埋め
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setReturnSheet(null);
                  setActiveSheet('speaking-creator');
                }}
                className="flex items-center gap-3 px-5 py-4 min-h-[60px] rounded-full bg-white hover:bg-gray-50 border border-gray-200/90 text-left transition active:scale-[0.98]"
              >
                <MessageSquare className="w-5 h-5 text-rose-500 flex-shrink-0" />
                <span className="text-[14px] font-normal text-gray-900 truncate">
                  スピーキング
                </span>
              </button>
            </div>

            {currentNotebookFlashcards.length === 0 &&
            currentNotebookStories.length === 0 &&
            currentNotebookLabMaterials.length === 0 ? (
              <div className="py-12 text-center bg-white rounded-2xl space-y-1.5">
                <p className="text-sm font-semibold text-gray-600">
                  生成された教材がまだありません
                </p>
                <p className="text-xs text-gray-400">
                  上のボタンからフラッシュカードやストーリーなどの教材を作成できます
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {currentNotebookFlashcards.map((fc) => (
                  <div
                    key={`fc-${fc.id}`}
                    onClick={() => {
                      setFlashcardTitle(fc.name);
                      setReturnSheet(null);
                      setActiveSheet('flashcard-creator');
                    }}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setFlashcardTitle(fc.name);
                        setReturnSheet(null);
                        setActiveSheet('flashcard-creator');
                      }
                    }}
                    className="w-full px-3 py-3.5 rounded-xl hover:bg-gray-100/80 transition cursor-pointer flex items-center gap-4"
                  >
                    <NotebookFlashcardIcon className="w-5 h-5 text-amber-500 flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-medium text-gray-900 truncate">
                        {fc.name}
                      </div>
                      {fc.dateLabel && (
                        <div className="text-xs text-gray-500 mt-0.5">
                          {fc.dateLabel}
                        </div>
                      )}
                    </div>
                  </div>
                ))}

                {currentNotebookStories.map((story) => {
                  const rawStoryDate =
                    (story as { updatedAt?: string; createdAt?: string }).updatedAt ||
                    (story as { createdAt?: string }).createdAt;
                  const storyDateLabel = rawStoryDate
                    ? new Date(rawStoryDate).toLocaleDateString('ja-JP')
                    : '';
                  return (
                    <div
                      key={story.id}
                      onClick={() => onStoryCreated(story, true)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          onStoryCreated(story, true);
                        }
                      }}
                      className="w-full px-3 py-3.5 rounded-xl hover:bg-gray-100/80 transition cursor-pointer flex items-center gap-4"
                    >
                      <ComicStoryIcon className="w-5 h-5 text-fuchsia-600 flex-shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[15px] font-medium text-gray-900 truncate">
                          {story.titleEn}
                        </div>
                        {storyDateLabel && (
                          <div className="text-xs text-gray-500 mt-0.5">
                            {storyDateLabel}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}

                {currentNotebookLabMaterials.map((item) => (
                  <div
                    key={item.id}
                    className="w-full px-3 py-3.5 rounded-xl hover:bg-gray-100/80 transition flex items-center gap-4"
                  >
                    {item.type === 'podcast' && (
                      <Headphones className="w-5 h-5 text-blue-600 flex-shrink-0" />
                    )}
                    {item.type === 'quiz' && (
                      <HelpCircle className="w-5 h-5 text-teal-600 flex-shrink-0" />
                    )}
                    {item.type === 'fill-blank' && (
                      <TextCursorInput className="w-5 h-5 text-violet-600 flex-shrink-0" />
                    )}
                    {item.type === 'speaking' && (
                      <MessageSquare className="w-5 h-5 text-rose-500 flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-[15px] font-medium text-gray-900 truncate">
                        {item.title}
                      </div>
                      <div className="text-xs text-gray-500 mt-0.5">
                        {item.createdAt}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {activeSubTab === 'source' && (
        <div className="fixed bottom-0 left-0 right-0 z-30 pointer-events-none pt-6 pb-5 px-4 sm:px-6">
          <div className="max-w-2xl mx-auto flex items-center justify-end pointer-events-auto">
            <button
              type="button"
              aria-label="ソースを追加"
              onClick={() => {
                setSourceImportError(null);
                setReturnSheet(null);
                setActiveSheet('add-source');
              }}
              className="w-20 h-20 rounded-2xl bg-[#B5DCFF] hover:bg-[#9FD0FF] text-gray-900 shadow-md flex items-center justify-center transition active:scale-95"
            >
              <Plus className="w-8 h-8 stroke-[2.4]" />
            </button>
          </div>
        </div>
      )}

      {/* ソース長押しボトムシート */}
      <BottomSheet
        isOpen={Boolean(longPressedCard)}
        onClose={() => setLongPressedCard(null)}
      >
        {longPressedCard && (
          <div className="space-y-1 pb-2">
            <div className="flex items-center space-x-3.5 px-2 py-3 border-b border-gray-100 mb-1">
              <div className="w-8 h-8 flex items-center justify-center text-gray-700 flex-shrink-0">
                <NotebookFlashcardIcon className="w-[22px] h-[22px]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-gray-900 truncate">
                  {longPressedCard.term.trim() || '（未入力の単語）'}
                </div>
                {longPressedCard.definition.trim() && (
                  <div className="text-xs text-gray-500 truncate mt-0.5">
                    {longPressedCard.definition}
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setEditingCard(longPressedCard);
                setLongPressedCard(null);
              }}
              className="w-full flex items-center space-x-3.5 px-3 py-3.5 rounded-xl text-left text-sm font-medium text-gray-900 hover:bg-gray-100 transition"
            >
              <Pencil className="w-5 h-5 text-gray-700 flex-shrink-0" />
              <span>編集</span>
            </button>

            <button
              type="button"
              onClick={() => {
                handleDeleteStagedCard(longPressedCard.id);
                setLongPressedCard(null);
              }}
              className="w-full flex items-center space-x-3.5 px-3 py-3.5 rounded-xl text-left text-sm font-medium text-rose-600 hover:bg-rose-50 transition"
            >
              <Trash2 className="w-5 h-5 text-rose-600 flex-shrink-0" />
              <span>削除</span>
            </button>
          </div>
        )}
      </BottomSheet>

      {/* 単語の編集ボトムシート */}
      <BottomSheet
        isOpen={Boolean(editingCard)}
        onClose={() => setEditingCard(null)}
        title="単語を編集"
        footer={
          <button
            type="button"
            onClick={handleSaveEditedCard}
            className="w-full py-3.5 rounded-full bg-[#B5DCFF] hover:bg-[#9FD0FF] text-gray-900 font-semibold text-sm transition"
          >
            保存する
          </button>
        }
      >
        {editingCard && (
          <div className="space-y-4 pt-1">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5 pl-1">
                表面（単語）
              </label>
              <input
                type="text"
                value={editingCard.term}
                onChange={(e) =>
                  setEditingCard({ ...editingCard, term: e.target.value })
                }
                className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm font-semibold text-gray-900 focus:outline-none focus:border-[#7BBFFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5 pl-1">
                裏面（意味）
              </label>
              <input
                type="text"
                value={editingCard.definition}
                onChange={(e) =>
                  setEditingCard({
                    ...editingCard,
                    definition: e.target.value,
                  })
                }
                className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm text-gray-900 focus:outline-none focus:border-[#7BBFFF]"
              />
            </div>
          </div>
        )}
      </BottomSheet>

      {/* ノートブック名変更ボトムシート */}
      <BottomSheet
        isOpen={isRenameModalOpen}
        onClose={() => setIsRenameModalOpen(false)}
        title="ノートブック名を変更"
        footer={
          <button
            type="button"
            onClick={handleConfirmRename}
            disabled={!renameInput.trim()}
            className="w-full py-3.5 rounded-full bg-[#B5DCFF] hover:bg-[#9FD0FF] disabled:bg-gray-200 disabled:text-gray-400 text-gray-900 font-semibold text-sm transition"
          >
            変更する
          </button>
        }
      >
        <div className="pt-1">
          <input
            type="text"
            autoFocus
            value={renameInput}
            onChange={(e) => setRenameInput(e.target.value)}
            placeholder="新しいノートブック名"
            className="w-full bg-white border border-gray-200 rounded-xl px-4 py-3 text-sm font-semibold text-gray-900 focus:outline-none focus:border-[#7BBFFF]"
          />
        </div>
      </BottomSheet>

      {/* ソースを追加シート */}
      <BottomSheet
        isOpen={activeSheet === 'add-source'}
        onClose={() => setActiveSheet(null)}
        title="ソースを追加"
      >
        <div className="space-y-3 pt-2 pb-4">
          <p className="text-xs text-center text-gray-500 pb-1">
            カメラ・写真・録音・テキストから単語を取り込む
          </p>

          <button
            type="button"
            disabled={isExtractingImages}
            onClick={() => cameraInputRef.current?.click()}
            className="w-full py-4 px-5 rounded-full bg-[#F3F4F6] hover:bg-[#E9ECEF] text-gray-900 text-sm font-semibold flex items-center justify-center space-x-2.5 transition active:scale-[0.99] disabled:opacity-50"
          >
            <Camera className="w-5 h-5 text-gray-700" />
            <span>カメラ</span>
          </button>

          <button
            type="button"
            disabled={isExtractingImages}
            onClick={() => galleryInputRef.current?.click()}
            className="w-full py-4 px-5 rounded-full bg-[#F3F4F6] hover:bg-[#E9ECEF] text-gray-900 text-sm font-semibold flex items-center justify-center space-x-2.5 transition active:scale-[0.99] disabled:opacity-50"
          >
            <ImagePlus className="w-5 h-5 text-gray-700" />
            <span>写真</span>
          </button>

          <button
            type="button"
            disabled={isExtractingImages}
            onClick={() => audioInputRef.current?.click()}
            className="w-full py-4 px-5 rounded-full bg-[#F3F4F6] hover:bg-[#E9ECEF] text-gray-900 text-sm font-semibold flex items-center justify-center space-x-2.5 transition active:scale-[0.99] disabled:opacity-50"
          >
            <Mic className="w-5 h-5 text-gray-700" />
            <span>録音</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveSheet(null);
              setActiveSubTab('source');
              handleAddEmptyCard();
            }}
            className="w-full py-4 px-5 rounded-full bg-[#F3F4F6] hover:bg-[#E9ECEF] text-gray-900 text-sm font-semibold flex items-center justify-center space-x-2.5 transition active:scale-[0.99]"
          >
            <PenLine className="w-5 h-5 text-gray-700" />
            <span>テキスト</span>
          </button>

          <p className="text-[11px] text-center text-gray-400 pt-2">
            単語帳の撮影・写真・録音、または手入力で追加できます
          </p>
        </div>
      </BottomSheet>

      {/* ラボ: フラッシュカード作成シート */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-creator'}
        onClose={() => {
          setReturnSheet(null);
          setActiveSheet(null);
        }}
        title="フラッシュカードを作成"
        footer={
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => openSubSheet('flashcard-list', 'flashcard-creator')}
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
          </div>
        }
      >
        <div className="space-y-5 pt-1">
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
                  placeholder="フラッシュカードセットのタイトル"
                  value={flashcardTitle}
                  onChange={(e) => setFlashcardTitle(e.target.value)}
                  className="w-full bg-white border border-gray-200/70 focus:border-[#7BBFFF] rounded-2xl px-4 py-3 text-sm text-gray-900 placeholder-gray-400 font-semibold outline-none transition"
                />
                <input
                  type="text"
                  placeholder="説明を追加（任意）"
                  value={flashcardDescription}
                  onChange={(e) => setFlashcardDescription(e.target.value)}
                  className="w-full bg-white border border-gray-200/70 focus:border-[#7BBFFF] rounded-2xl px-4 py-2.5 text-xs text-gray-900 placeholder-gray-400 outline-none transition"
                />
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-gray-500 px-1">設定</p>

            <div className="bg-white rounded-2xl border border-gray-200/60 overflow-hidden py-1">
              <button
                type="button"
                onClick={() => openSubSheet('flashcard-tts', 'flashcard-creator')}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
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

              <button
                type="button"
                onClick={() =>
                  openSubSheet('flashcard-tts-model', 'flashcard-creator')
                }
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
              >
                <div className="flex items-center space-x-3.5 min-w-0">
                  <PronunciationModelIcon className="w-6 h-6 text-gray-700 flex-shrink-0" />
                  <span className="text-sm font-medium text-gray-900">
                    発音モデル
                  </span>
                </div>
                <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                  <span className="text-sm truncate">
                    {selectedFlashcardTtsLabel}
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSourceImportError(null);
                  openSubSheet('flashcard-source', 'flashcard-creator');
                }}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
              >
                <div className="flex items-center space-x-3.5 min-w-0">
                  <SourceIcon className="w-6 h-6 text-gray-700 flex-shrink-0" />
                  <span className="text-sm font-medium text-gray-900">
                    ソース
                  </span>
                </div>
                <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                  <span className="text-sm truncate font-mono">
                    {totalCardCount}枚
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                </div>
              </button>
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* ラボ: ストーリー作成シート */}
      <BottomSheet
        isOpen={activeSheet === 'story-creator'}
        onClose={() => {
          setReturnSheet(null);
          setActiveSheet(null);
        }}
        title="ストーリーを生成"
        footer={
          <div className="flex items-center gap-3">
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
          </div>
        }
      >
        <div className="space-y-5 pt-1">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-gray-500 px-1">形式</p>

            <button
              type="button"
              onClick={() => setStoryWpmMode(false)}
              className={`w-full text-left rounded-2xl p-4 transition-all ${
                !storyWpmMode
                  ? 'bg-[#D8EEFF] text-gray-900'
                  : 'bg-white text-gray-900 border border-gray-200/60 hover:bg-gray-100/80'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <ComicStoryIcon className="w-5 h-5 text-gray-800 flex-shrink-0" />
                    <span className="text-sm sm:text-base font-bold text-gray-900">
                      通常のストーリー
                    </span>
                  </div>
                  <p className="text-xs text-gray-700 leading-relaxed">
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

            <button
              type="button"
              onClick={() => setStoryWpmMode(true)}
              className={`w-full text-left rounded-2xl p-4 transition-all ${
                storyWpmMode
                  ? 'bg-[#D8EEFF] text-gray-900'
                  : 'bg-white text-gray-900 border border-gray-200/60 hover:bg-gray-100/80'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <Timer className="w-5 h-5 text-gray-800 flex-shrink-0" />
                    <span className="text-sm sm:text-base font-bold text-gray-900">
                      WPM測定ストーリー
                    </span>
                  </div>
                  <p className="text-xs text-gray-700 leading-relaxed">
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

          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-gray-500 px-1">設定</p>

            <div className="bg-white rounded-2xl border border-gray-200/60 overflow-hidden py-1">
              <button
                type="button"
                onClick={() => openSubSheet('model', 'story-creator')}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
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

              <button
                type="button"
                onClick={() => openSubSheet('tts', 'story-creator')}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
              >
                <div className="flex items-center space-x-3.5 min-w-0">
                  <PronunciationModelIcon className="w-6 h-6 text-gray-700 flex-shrink-0" />
                  <span className="text-sm font-medium text-gray-900">
                    発音モデル
                  </span>
                </div>
                <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                  <span className="text-sm truncate">{selectedTtsLabel}</span>
                  <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                </div>
              </button>

              <button
                type="button"
                onClick={() => openSubSheet('cefr', 'story-creator')}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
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

              <button
                type="button"
                onClick={() => openSubSheet('length', 'story-creator')}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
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

              <button
                type="button"
                onClick={() => openSubSheet('source', 'story-creator')}
                className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-100/80 transition text-left"
              >
                <div className="flex items-center space-x-3.5 min-w-0">
                  <SourceIcon className="w-6 h-6 text-gray-700 flex-shrink-0" />
                  <span className="text-sm font-medium text-gray-900">
                    ソース
                  </span>
                </div>
                <div className="flex items-center space-x-2 text-gray-500 min-w-0 pl-3">
                  <span className="text-sm truncate max-w-[160px] sm:max-w-[240px]">
                    {selectedDeckName}・{selectedStatusLabel}（
                    {targetStoryCards.length}語）
                  </span>
                  <ChevronRight className="w-4 h-4 text-gray-400 flex-shrink-0" />
                </div>
              </button>
            </div>
          </div>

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
      </BottomSheet>

      {/* フラッシュカード: 発音設定シート */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-tts'}
        onClose={closeSubSheet}
        title="発音を選択"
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

      {/* フラッシュカード: 発音モデル選択シート */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-tts-model'}
        onClose={closeSubSheet}
        title="発音モデルを選択"
      >
        <div className="space-y-1">
          {ttsProviderOptions.map((opt) => {
            const active = flashcardTtsProvider === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setFlashcardTtsProvider(opt.value);
                  closeSubSheet();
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

      {/* フラッシュカード: ソースを選択シート */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-source'}
        onClose={closeSubSheet}
        title="ソースを選択"
        rightAction={
          <button
            type="button"
            onClick={closeSubSheet}
            aria-label="選択を確定"
            className="w-9 h-9 rounded-full bg-[#B5DCFF] hover:bg-[#9FD0FF] flex items-center justify-center text-gray-900 transition"
          >
            <Check className="w-4 h-4 stroke-[2.4]" />
          </button>
        }
      >
        {stagedCards.length === 0 ? (
          <div className="py-12 text-center space-y-3">
            <p className="text-sm text-gray-500">
              ソースタブに単語が追加されていません
            </p>
            <button
              type="button"
              onClick={() => {
                setReturnSheet(null);
                setActiveSheet(null);
                setActiveSubTab('source');
              }}
              className="px-5 py-2.5 rounded-full bg-[#B5DCFF] hover:bg-[#9FD0FF] text-gray-900 text-xs font-semibold transition"
            >
              ソースタブで単語を追加する
            </button>
          </div>
        ) : (
          <div className="space-y-1 pb-2">
            <button
              type="button"
              onClick={handleToggleAllStagedSelected}
              className="w-full flex items-center justify-between px-3 py-3.5 hover:bg-gray-50 rounded-xl text-left transition"
            >
              <span className="text-sm font-semibold text-gray-900">
                すべて選択
              </span>
              <span
                className={`w-5 h-5 rounded-md flex items-center justify-center transition ${
                  isAllStagedSelected
                    ? 'bg-gray-900 text-white'
                    : 'border-2 border-gray-300 bg-white'
                }`}
              >
                {isAllStagedSelected && (
                  <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                )}
              </span>
            </button>

            {stagedCards.map((row) => {
              const checked = row.selected !== false;
              return (
                <button
                  key={row.id}
                  type="button"
                  onClick={() => handleToggleStagedCardSelected(row.id)}
                  className="w-full flex items-center justify-between px-3 py-3 hover:bg-gray-50 rounded-xl text-left transition gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-gray-900 truncate">
                      {row.term.trim() || '（未入力の単語）'}
                    </div>
                    <div className="text-xs text-gray-500 truncate mt-0.5">
                      {row.definition.trim() || '（意味未入力）'}
                    </div>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-md flex items-center justify-center flex-shrink-0 transition ${
                      checked
                        ? 'bg-gray-900 text-white'
                        : 'border-2 border-gray-300 bg-white'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5 stroke-[2.8]" />}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </BottomSheet>

      {/* フラッシュカード: 追加済みリストシート */}
      <BottomSheet
        isOpen={activeSheet === 'flashcard-list'}
        onClose={closeSubSheet}
        title={`単語リスト（${totalCardCount}枚）`}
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
                className="bg-white border border-gray-200/70 rounded-2xl p-4"
              >
                <div className="flex items-center justify-end mb-1.5">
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
                      className="w-full bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] transition"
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
                      className="w-full bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:border-[#7BBFFF] transition"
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
        onClose={closeSubSheet}
        title="生成モデルを選択"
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
                  closeSubSheet();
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
        onClose={closeSubSheet}
        title="発音モデルを選択"
      >
        <div className="space-y-1">
          {ttsProviderOptions.map((opt) => {
            const active = storyTtsProvider === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setStoryErrorMsg(null);
                  setStoryTtsProvider(opt.value);
                  closeSubSheet();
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

      {/* 3. CEFR選択シート */}
      <BottomSheet
        isOpen={activeSheet === 'cefr'}
        onClose={closeSubSheet}
        title="CEFRを選択"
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
                  closeSubSheet();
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

      {/* 4. 長さ選択シート */}
      <BottomSheet
        isOpen={activeSheet === 'length'}
        onClose={closeSubSheet}
        title="長さを選択"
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
                  closeSubSheet();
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

      {/* ラボ: ポッドキャスト / クイズ / 穴埋め / スピーキング作成シート */}
      {(
        [
          {
            sheet: 'podcast-creator' as const,
            type: 'podcast' as const,
            title: 'ポッドキャストを作成',
            label: 'ポッドキャスト',
            description: 'ソースの単語を使った会話形式のポッドキャスト台本・音声教材を生成します。',
          },
          {
            sheet: 'quiz-creator' as const,
            type: 'quiz' as const,
            title: 'クイズを作成',
            label: 'クイズ',
            description: 'ソースの単語から4択形式の理解度チェッククイズを生成します。',
          },
          {
            sheet: 'fill-blank-creator' as const,
            type: 'fill-blank' as const,
            title: '穴埋めを作成',
            label: '穴埋め',
            description: 'ソースの単語を文脈の中で問う穴埋め問題を生成します。',
          },
          {
            sheet: 'speaking-creator' as const,
            type: 'speaking' as const,
            title: 'スピーキングを作成',
            label: 'スピーキング',
            description: 'ソースの単語を使ったスピーキング練習用プロンプト・例文を生成します。',
          },
        ] as const
      ).map((item) => (
        <BottomSheet
          key={item.sheet}
          isOpen={activeSheet === item.sheet}
          onClose={() => {
            setReturnSheet(null);
            setActiveSheet(null);
          }}
          title={item.title}
          footer={
            <button
              type="button"
              onClick={() => handleCreateLabMaterial(item.type, item.label)}
              disabled={stagedCards.length === 0}
              className="w-full py-3.5 px-5 rounded-full bg-[#B5DCFF] hover:bg-[#9FD0FF] disabled:bg-gray-200 disabled:text-gray-400 text-gray-900 font-semibold text-sm shadow-sm transition active:scale-[0.98]"
            >
              {item.label}を生成する
            </button>
          }
        >
          <div className="space-y-4 pt-1 pb-2">
            <p className="text-sm text-gray-600 leading-relaxed">
              {item.description}
            </p>
            <div className="bg-white rounded-2xl border border-gray-200/60 px-4 py-3.5 flex items-center justify-between">
              <span className="text-sm font-medium text-gray-900">対象のソース</span>
              <span className="text-sm font-mono text-gray-500">
                {stagedCards.length}語
              </span>
            </div>
            {stagedCards.length === 0 && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200/80 rounded-2xl px-4 py-3">
                ソースがまだ追加されていません。先にソースタブから単語を追加してください。
              </p>
            )}
          </div>
        </BottomSheet>
      ))}

      {/* 5. ソース選択シート */}
      <BottomSheet
        isOpen={activeSheet === 'source'}
        onClose={closeSubSheet}
        title="ソースを選択"
      >
        <div className="space-y-5">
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
                        : 'bg-white text-gray-700 hover:bg-gray-200/70'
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
                      : 'bg-white text-gray-600 hover:bg-gray-200/70'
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
                          : 'bg-white text-gray-700 hover:bg-gray-200/70'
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
                        : 'bg-white text-gray-600 hover:bg-gray-200/70'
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
