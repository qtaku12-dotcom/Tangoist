import type { Card as FSRSCard, Grade } from 'ts-fsrs';

export type ReviewRating = Grade;

export type TTSProvider = 'web-speech' | 'openai' | 'elevenlabs' | 'google-cloud';

export interface Deck {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  createdAt: string;
}

export interface EtymologyRootItem {
  canonicalKey: string; // ハブを束ねる統一キー（例: "cap / cept / ceiv / cip"）
  surfaceForm: string;  // この単語内での実際の綴り（例: "cept"）
  meaning: string;      // 語根のコア意味（例: "掴む、取る"）
  origin?: string;      // 語源（例: "Latin" / "Greek"）
}

export interface EtymologyData {
  isAnalyzable: boolean;       // 基礎語・固有名詞など分解不向きな単語は false
  lemma: string;               // 原形（例: "predicted" -> "predict"）
  inflections: string[];       // 活用形リスト（拡張機能の既知語除外フィルター用）
  prefixIds: string[];         // affixMaster.ts の ID 配列
  roots: EtymologyRootItem[];  // 語根
  suffixIds: string[];         // affixMaster.ts の ID 配列
  nuanceNote?: string;         // パーツから意味へのつながり（1行の補足）
}

export interface MorphemeMaster {
  id: string;
  canonicalKey: string;
  type: 'root';
  meaning: string;
  origin?: string;
}

export interface Flashcard {
  id: string;
  deckId: string;
  term: string;
  definition: string;
  frontAudioUrl?: string;
  backAudioUrl?: string;
  etymology?: EtymologyData;
  fsrs: FSRSCard;
  createdAt: string;
}

export interface CustomStudySession {
  title: string;
  hintBadge: string;
  cards: Flashcard[];
  reverseCard?: boolean;
}

export interface ReviewHistory {
  id: string;
  cardId: string;
  deckId: string;
  rating: ReviewRating;
  reviewedAt: string;
}

export interface AppSettings {
  ttsProvider: TTSProvider;
  openaiApiKey: string;
  openaiVoice: string;
  elevenlabsApiKey: string;
  elevenlabsVoiceId: string;
  googleCloudApiKey: string;
  llmProvider?: 'openai' | 'gemini';
  geminiApiKey?: string;
  speechRate: number;
  autoPlayTTS: boolean;
  enableFrontTTS: boolean;
  enableBackTTS: boolean;
  requestRetention: number;
  maximumInterval: number;
  syncKey: string;
  newCardsPerDay: number;
  notifyEnabled: boolean;
  notifyAutoAccumulate: boolean;
  notifyMinDueCards: number;
  notifyTimes: string[];
  notifyMaxPerDay: number; 
}

export type TabType = 'study' | 'story' | 'library' | 'add' | 'settings' | 'calendar';
export type StudyModeType = 'fsrs' | 'normal';

export type StoryLengthType = 'short' | 'medium' | 'long';
export type StoryModelType =
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-hydrogen'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export type StoryTTSProviderType = 'openai' | 'elevenlabs' | 'google-cloud';

export interface StorySentence {
  en: string;
  ja: string;
}

export interface GeneratedStory {
  id: string;
  titleEn: string;
  titleJa: string;
  sentences: StorySentence[];
  usedTerms: string[];
  model: StoryModelType;
  length: StoryLengthType;
  ttsProvider?: StoryTTSProviderType;
  audioUrl?: string;
  createdAt: string;
}

