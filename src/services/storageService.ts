import type { Deck, Flashcard, AppSettings, ReviewHistory } from '../types';
import { createNewFSRSCard } from './fsrsService';

const DECKS_KEY = 'tangoist_decks';
const CARDS_KEY = 'tangoist_cards';
const SETTINGS_KEY = 'tangoist_settings';
const LOGS_KEY = 'tangoist_review_logs';

export const DEFAULT_SETTINGS: AppSettings = {
  ttsProvider: 'web-speech',
  openaiApiKey: '',
  openaiVoice: 'alloy',
  elevenlabsApiKey: '',
  elevenlabsVoiceId: '21m00Tcm4TlvDq8ikWAM',
  googleCloudApiKey: '',
  speechRate: 1.0,
  autoPlayTTS: true,
  enableFrontTTS: true,
  enableBackTTS: true,
  requestRetention: 0.9,
  maximumInterval: 36500,
  syncKey: '', 
};

// ...（SAMPLE_DECKS, SAMPLE_CARDS の定義はそのまま残してください）...
const SAMPLE_DECKS: Deck[] = []; // (元のコードと同じ)
const SAMPLE_CARDS: any[] = []; // (元のコードと同じ)

export function getStoredDecks(): Deck[] {
  if (typeof window === 'undefined') return SAMPLE_DECKS;
  const raw = localStorage.getItem(DECKS_KEY);
  return raw ? JSON.parse(raw) : SAMPLE_DECKS;
}

export function saveDecks(decks: Deck[]): void {
  localStorage.setItem(DECKS_KEY, JSON.stringify(decks));
}

export function getStoredCards(): Flashcard[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(CARDS_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return parsed.map((card: any) => ({
      ...card,
      fsrs: {
        ...card.fsrs,
        due: new Date(card.fsrs.due),
        last_review: card.fsrs.last_review ? new Date(card.fsrs.last_review) : undefined,
      },
    }));
  } catch {
    return [];
  }
}

export function saveCards(cards: Flashcard[]): void {
  localStorage.setItem(CARDS_KEY, JSON.stringify(cards));
}

export function getStoredSettings(): AppSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  const raw = localStorage.getItem(SETTINGS_KEY);
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      enableFrontTTS: parsed.enableFrontTTS ?? parsed.autoPlayTTS ?? true,
      enableBackTTS: parsed.enableBackTTS ?? false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function getReviewLogs(): ReviewHistory[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(LOGS_KEY);
  return raw ? JSON.parse(raw) : [];
}

export function logReview(log: Omit<ReviewHistory, 'id' | 'reviewedAt'>): void {
  const logs = getReviewLogs();
  logs.push({ ...log, id: `log-${Date.now()}`, reviewedAt: new Date().toISOString() });
  if (logs.length > 10000) logs.splice(0, logs.length - 10000);
  localStorage.setItem(LOGS_KEY, JSON.stringify(logs));
}

// --- クラウドDBデータ変換ヘルパー ---
export function mapDBToDeck(row: any): Deck {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color,
    icon: row.icon,
    createdAt: row.created_at,
  };
}

export function mapDBToCard(row: any): Flashcard {
  return {
    id: row.id,
    deckId: row.deck_id,
    term: row.term,
    definition: row.definition,
    audioUrl: row.audio_url,
    createdAt: row.created_at,
    fsrs: {
      ...row.fsrs,
      due: new Date(row.fsrs.due),
      last_review: row.fsrs.last_review ? new Date(row.fsrs.last_review) : undefined,
    },
  };
}
