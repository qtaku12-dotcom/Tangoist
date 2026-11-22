import type { Deck, Flashcard, AppSettings, ReviewHistory, StudyModeType} from '../types';

const DECKS_KEY = 'tangoist_decks';
const CARDS_KEY = 'tangoist_cards';
const SETTINGS_KEY = 'tangoist_settings';
const LOGS_KEY = 'tangoist_review_logs';
const STUDY_TARGET_KEY = 'tangoist_study_target';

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
  newCardsPerDay: 20,
};

export function getStoredDecks(): Deck[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(DECKS_KEY);
  return raw ? JSON.parse(raw) : [];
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
      frontAudioUrl: card.frontAudioUrl,
      backAudioUrl: card.backAudioUrl,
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
      newCardsPerDay: parsed.newCardsPerDay !== undefined ? parsed.newCardsPerDay : 20,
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
    frontAudioUrl: row.front_audio_url,
    backAudioUrl: row.back_audio_url,
    createdAt: row.created_at,
    fsrs: {
      ...row.fsrs,
      due: new Date(row.fsrs.due),
      last_review: row.fsrs.last_review ? new Date(row.fsrs.last_review) : undefined,
    },
  };
}

export function getTodayNewCardsCount(cards: Flashcard[]): number {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();

  // レビューログから今日初めてレビューされたカードIDを集計
  const logs = getReviewLogs();
  const firstReviewTimes = new Map<string, number>();
  logs.forEach((log) => {
    const time = new Date(log.reviewedAt).getTime();
    const prev = firstReviewTimes.get(log.cardId);
    if (prev === undefined || time < prev) {
      firstReviewTimes.set(log.cardId, time);
    }
  });

  let count = 0;
  firstReviewTimes.forEach((firstTime) => {
    if (firstTime >= startOfTodayMs) {
      count++;
    }
  });

  // ログが未記録の場合のフォールバック (reps === 1 かつ last_review が今日)
  cards.forEach((card) => {
    if (!firstReviewTimes.has(card.id) && card.fsrs.last_review) {
      const lrTime = new Date(card.fsrs.last_review).getTime();
      if (lrTime >= startOfTodayMs && card.fsrs.reps === 1) {
        count++;
      }
    }
  });

  return count;
}

export interface StoredStudyTarget {
  studyMode: StudyModeType;
  selectedDeckId: string | null;
}

export function getStoredStudyTarget(): StoredStudyTarget {
  if (typeof window === 'undefined') {
    return { studyMode: 'fsrs', selectedDeckId: null };
  }
  const raw = localStorage.getItem(STUDY_TARGET_KEY);
  if (!raw) {
    return { studyMode: 'fsrs', selectedDeckId: null };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      studyMode:
        parsed.studyMode === 'loop' || parsed.studyMode === 'normal'
          ? 'loop'
          : 'fsrs',
      selectedDeckId:
        typeof parsed.selectedDeckId === 'string' ? parsed.selectedDeckId : null,
    };
  } catch {
    return { studyMode: 'fsrs', selectedDeckId: null };
  }
}


export function saveStudyTarget(studyMode: StudyModeType, selectedDeckId: string | null): void {
  localStorage.setItem(STUDY_TARGET_KEY, JSON.stringify({ studyMode, selectedDeckId }));
}
