import type { Card as FSRSCard, Grade } from 'ts-fsrs';

export type ReviewRating = Grade;

export type TTSProvider = 'web-speech' | 'gemini-tts' | 'elevenlabs';

export interface Deck {
  id: string;
  name: string;
  description: string;
  color: string;
  icon: string;
  createdAt: string;
  notebookId?: string;
}

export interface Flashcard {
  id: string;
  deckId?: string; 
  term: string;
  definition: string;
  ttsProvider: TTSProvider;
  frontAudioUrl?: string;
  backAudioUrl?: string;
  fsrs: FSRSCard;
  createdAt: string;
  notebookId?: string;
}

export interface ReviewHistory {
  id: string;
  cardId: string;
  deckId: string;
  rating: ReviewRating;
  reviewedAt: string;
}

export interface DailyUsageStat {
  opens: number;
  seconds: number;
}

export interface AppSettings {
  elevenlabsApiKey: string;
  elevenlabsVoiceId: string;
  llmProvider?: 'gemini';
  geminiApiKey?: string;
  speechRate: number;
  autoPlayTTS: boolean;
  enableFrontTTS: boolean;
  enableBackTTS: boolean;
  requestRetention: number;
  maximumInterval: number;
  newCardsPerDay: number;
  notifyEnabled: boolean;
  notifyAutoAccumulate: boolean;
  notifyMinDueCards: number;
  notifyTimes: string[];
  notifyMaxPerDay: number;
  usageStats?: Record<string, DailyUsageStat>;
}

export type TabType = 'study' | 'story' | 'add' | 'settings';
export type StudyModeType = 'passive' | 'active';

export type StoryLengthType = number;
export type StoryThemeType =
  | 'daily'
  | 'business'
  | 'dialogue'
  | 'mystery'
  | 'technology'
  | 'medicine'
  | 'biology'
  | 'earth_space'
  | 'social_science'
  | 'humanities'
  | 'law_politics'
  | 'news_opinion'
  | 'culture_media'
  | 'urban_design';
export type StoryCefrLevelType = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type StorySyntaxType = 'simple' | 'standard' | 'complex';

export type StoryModelType =
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.8-flash'
  | 'gemini-4-hydrogen';

export type StoryTTSProviderType = TTSProvider;

export type SyntaxRole = 'S' | 'V' | 'O' | 'C' | 'M';

export interface SyntaxNode {
  role?: SyntaxRole;
  text?: string;
  children?: SyntaxNode[];
}

export interface StorySentence {
  en: string;
  ja: string;
  syntaxNodes?: SyntaxNode[];
}

export interface WordTiming {
  word: string;
  sentenceIdx: number;
  start: number;
  end: number;
}

export interface StoryComprehensionQuestion {
  questionJa: string;
  options: string[];
  correctIndex: number;
  explanationJa: string;
}

export interface GeneratedStory {
  id: string;
  titleEn: string;
  titleJa: string;
  sentences: StorySentence[];
  usedTerms: string[];
  model: StoryModelType;
  length: StoryLengthType;
  cefrLevel?: StoryCefrLevelType;
  ttsProvider: StoryTTSProviderType;
  audioUrl?: string;
  wordTimings?: WordTiming[];
  lookedUpWords?: string[];
  totalWordCount?: number;
  uniqueWordCount?: number;
  comprehensionRate?: number;
  wpmMode?: boolean;
  measuredWpm?: number;
  readingSeconds?: number;
  comprehensionQuestions?: StoryComprehensionQuestion[];
  quizCorrectCount?: number;
  readAt?: string;
  createdAt: string;
  notebookId?: string;
}

export interface DictionaryEntry {
  word: string;
  displayWord: string;
  partOfSpeech: string;
  cefr?: StoryCefrLevelType;
  meaningJa: string;
  nuanceJa: string;
  createdAt: string;
}

export type WritingWordLimitType = 'none' | '30-50' | '80-120' | '150-200';

export interface WritingTargetWord {
  id: string;
  deckId: string;
  term: string;
  definition: string;
}

export interface WritingPrompt {
  id: string;
  topicType: string;
  promptEn: string;
  promptJa: string;
  targetWords: WritingTargetWord[];
  wordLimit: WritingWordLimitType;
  createdAt: string;
}

export interface WritingCorrectionPoint {
  original: string;
  corrected: string;
  category: 'grammar' | 'vocabulary' | 'naturalness' | 'structure';
  explanationJa: string;
}

export interface WritingFeedback {
  score: number;
  wordCount: number;
  isWithinWordLimit: boolean;
  overallCommentJa: string;
  correctedFullText: string;
  corrections: WritingCorrectionPoint[];
  modelAnswerEn: string;
  modelAnswerJa: string;
}
