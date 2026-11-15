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

export interface Flashcard {
  id: string;
  deckId: string;
  term: string;
  definition: string;
  frontAudioUrl?: string;
  backAudioUrl?: string;
  fsrs: FSRSCard;
  createdAt: string;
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
  speechRate: number;
  autoPlayTTS: boolean;
  enableFrontTTS: boolean;
  enableBackTTS: boolean;
  requestRetention: number;
  maximumInterval: number;
  syncKey: string;
  newCardsPerDay: number;
}

export type TabType = 'study' | 'listening' | 'library' | 'add' | 'settings' | 'calendar' ;
export type StudyModeType = 'fsrs' | 'normal';


