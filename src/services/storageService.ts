import type {
  Deck,
  Flashcard,
  AppSettings,
  ReviewHistory,
  StudyModeType,
  GeneratedStory,
} from '../types';

const DECKS_KEY = 'tangoist_decks';
const CARDS_KEY = 'tangoist_cards';
const SETTINGS_KEY = 'tangoist_settings';
const LOGS_KEY = 'tangoist_review_logs';
const STUDY_TARGET_KEY = 'tangoist_study_target';
const STORIES_KEY = 'tangoist_stories';

const DEFAULT_ELEVENLABS_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL'; // Sarah (標準英語ボイス)
const LEGACY_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';

export const DEFAULT_SETTINGS: AppSettings = {
  ttsProvider: 'web-speech',
  openaiApiKey: '',
  openaiVoice: 'alloy',
  elevenlabsApiKey: '',
  elevenlabsVoiceId: DEFAULT_ELEVENLABS_VOICE_ID,
  googleCloudApiKey: '',
  speechRate: 1.0,
  autoPlayTTS: true,
  enableFrontTTS: true,
  enableBackTTS: true,
  requestRetention: 0.9,
  maximumInterval: 36500,
  syncKey: '',
  newCardsPerDay: 20,
  notifyEnabled: false,
  notifyAutoAccumulate: true,
  notifyMinDueCards: 5,
  notifyTimes: ['08:00', '20:00'],
  notifyMaxPerDay: 3,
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
    const savedVoiceId = parsed.elevenlabsVoiceId;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      elevenlabsVoiceId:
        !savedVoiceId || savedVoiceId === LEGACY_ELEVENLABS_VOICE_ID
          ? DEFAULT_ELEVENLABS_VOICE_ID
          : savedVoiceId,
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

// クラウドに保存する設定項目のみを抽出（APIキー等の機密情報は除外）
export function extractCloudSettings(settings: AppSettings): Partial<AppSettings> {
  return {
    ttsProvider: settings.ttsProvider,
    openaiVoice: settings.openaiVoice,
    elevenlabsVoiceId: settings.elevenlabsVoiceId,
    speechRate: settings.speechRate,
    autoPlayTTS: settings.autoPlayTTS,
    enableFrontTTS: settings.enableFrontTTS,
    enableBackTTS: settings.enableBackTTS,
    requestRetention: settings.requestRetention,
    maximumInterval: settings.maximumInterval,
    newCardsPerDay: settings.newCardsPerDay,
    notifyEnabled: settings.notifyEnabled,
    notifyAutoAccumulate: settings.notifyAutoAccumulate,
    notifyMinDueCards: settings.notifyMinDueCards,
    notifyTimes: settings.notifyTimes,
    notifyMaxPerDay: settings.notifyMaxPerDay,
  };
}

// クラウドの設定とローカルのAPIキーを安全に統合
export function mergeCloudSettings(
  localSettings: AppSettings,
  cloudSettings: Partial<AppSettings>
): AppSettings {
  const merged: AppSettings = {
    ...localSettings,
    ...cloudSettings,
    openaiApiKey: localSettings.openaiApiKey,
    elevenlabsApiKey: localSettings.elevenlabsApiKey,
    googleCloudApiKey: localSettings.googleCloudApiKey,
    syncKey: localSettings.syncKey,
  };

  if (
    !merged.elevenlabsVoiceId ||
    merged.elevenlabsVoiceId === LEGACY_ELEVENLABS_VOICE_ID
  ) {
    merged.elevenlabsVoiceId = DEFAULT_ELEVENLABS_VOICE_ID;
  }

  // この端末にAPIキーが未設定の場合は端末標準音声にフォールバック
  if (merged.ttsProvider === 'openai' && !merged.openaiApiKey) {
    merged.ttsProvider = 'web-speech';
  } else if (merged.ttsProvider === 'elevenlabs' && !merged.elevenlabsApiKey) {
    merged.ttsProvider = 'web-speech';
  } else if (merged.ttsProvider === 'google-cloud' && !merged.googleCloudApiKey) {
    merged.ttsProvider = 'web-speech';
  }

  return merged;
}

export function getReviewLogs(): ReviewHistory[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(LOGS_KEY);
  return raw ? JSON.parse(raw) : [];
}

export function saveReviewLogs(logs: ReviewHistory[]): void {
  const trimmed = logs.length > 10000 ? logs.slice(logs.length - 10000) : logs;
  localStorage.setItem(LOGS_KEY, JSON.stringify(trimmed));
}

export function logReview(log: Omit<ReviewHistory, 'id' | 'reviewedAt'>): ReviewHistory {
  const logs = getReviewLogs();
  const entry: ReviewHistory = {
    ...log,
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    reviewedAt: new Date().toISOString(),
  };
  logs.push(entry);
  saveReviewLogs(logs);
  return entry;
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
    etymology: row.etymology ?? undefined,
    createdAt: row.created_at,
    fsrs: {
      ...row.fsrs,
      due: new Date(row.fsrs.due),
      last_review: row.fsrs.last_review ? new Date(row.fsrs.last_review) : undefined,
    },
  };
}

export function mapDBToReviewLog(row: any): ReviewHistory {
  return {
    id: row.id,
    cardId: row.card_id,
    deckId: row.deck_id,
    rating: row.rating,
    reviewedAt: row.reviewed_at || row.created_at || new Date().toISOString(),
  };
}

export function getTodayNewCardsCount(
  cards: Flashcard[],
  customLogs?: ReviewHistory[]
): number {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();

  const logs = customLogs ?? getReviewLogs();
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
          ? 'normal'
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

export function getStoredStories(): GeneratedStory[] {
  if (typeof window === 'undefined') return [];
  const raw = localStorage.getItem(STORIES_KEY);
  if (!raw) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

export function saveStories(stories: GeneratedStory[]): void {
  localStorage.setItem(STORIES_KEY, JSON.stringify(stories));
}

export function mapDBToStory(row: any): GeneratedStory {
  return {
    id: row.id,
    titleEn: row.title_en,
    titleJa: row.title_ja,
    sentences: Array.isArray(row.sentences) ? row.sentences : [],
    usedTerms: Array.isArray(row.used_terms) ? row.used_terms : [],
    model: row.model,
    length: row.length,
    ttsProvider: row.tts_provider ?? undefined,
    audioUrl: row.audio_url ?? undefined,
    createdAt: row.created_at,
  };
}
