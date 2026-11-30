import type { Card as FSRSCard, Grade } from 'ts-fsrs';

export type ReviewRating = Grade;

export type TTSProvider = 'web-speech' | 'elevenlabs' | 'google-cloud';

export interface Deck {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  createdAt: string;
}

export interface EtymologyRootItem {
  canonicalKey: string;
  surfaceForm: string;
  meaning: string;
  origin?: string;
}

export interface EtymologyData {
  isAnalyzable: boolean;
  lemma: string;
  inflections: string[];
  prefixIds: string[];
  roots: EtymologyRootItem[];
  suffixIds: string[];
  nuanceNote?: string;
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
  ttsProvider: TTSProvider;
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
  elevenlabsApiKey: string;
  elevenlabsVoiceId: string;
  googleCloudApiKey: string;
  llmProvider?: 'gemini';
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

export type TabType = 'study' | 'story' | 'talk' | 'library' | 'add' | 'settings' | 'calendar';
export type StudyModeType = 'fsrs' | 'normal';

export type StoryLengthType = 'short' | 'medium' | 'long';
export type StoryModelType =
  | 'gemini-3.5-flash-lite'
  | 'gemini-4-hydrogen'
  | 'gemini-4-neon'
  | 'gemini-4-carbon';

export type StoryTTSProviderType = TTSProvider;

export interface StorySentence {
  en: string;
  ja: string;
}

export interface WordTiming {
  word: string;
  sentenceIdx: number;
  start: number;
  end: number;
}

export interface GeneratedStory {
  id: string;
  titleEn: string;
  titleJa: string;
  sentences: StorySentence[];
  usedTerms: string[];
  model: StoryModelType;
  length: StoryLengthType;
  ttsProvider: StoryTTSProviderType;
  audioUrl?: string;
  wordTimings?: WordTiming[];
  createdAt: string;
}

export interface TalkChoice {
  en: string;
  ja: string;
  isCorrect: boolean;
}

export interface TalkQuestion {
  id: string;
  targetCard: {
    id: string;
    deckId: string;
    term: string;
    definition: string;
  };
  partnerEn: string;
  partnerJa: string;
  choices: TalkChoice[];
  explanationJa: string;
  createdAt: string;
}

export interface TalkRound {
  id: string;
  question: TalkQuestion;
  selectedChoiceIdx: number | null;
  createdAt: string;
}


