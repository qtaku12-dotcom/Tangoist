import type {
  Deck,
  Flashcard,
  AppSettings,
  ReviewHistory,
  GeneratedStory,
  TTSProvider,
} from '../types';

const BYOK_KEYS_STORAGE_KEY = 'tangoist_byok_keys';
const LEGACY_SETTINGS_KEY = 'tangoist_settings';

const DEFAULT_ELEVENLABS_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL';
const LEGACY_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';

const VALID_CEFR_LEVELS = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

export interface Notebook {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt?: string;
}

export function mapDBToNotebook(row: any): Notebook {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function sanitizeCefrLevel(raw: any): GeneratedStory['cefrLevel'] {
  if (typeof raw === 'string' && VALID_CEFR_LEVELS.has(raw.toUpperCase())) {
    return raw.toUpperCase() as GeneratedStory['cefrLevel'];
  }
  return undefined;
}

function sanitizeTTSProvider(raw: any, hasAudioUrl: boolean): TTSProvider {
  if (raw === 'elevenlabs' || raw === 'gemini-tts' || raw === 'web-speech') {
    return raw;
  }
  return hasAudioUrl ? 'elevenlabs' : 'web-speech';
}

export const DEFAULT_SETTINGS: AppSettings = {
  elevenlabsApiKey: '',
  elevenlabsVoiceId: DEFAULT_ELEVENLABS_VOICE_ID,
  llmProvider: 'gemini',
  geminiApiKey: '',
  speechRate: 1.0,
  autoPlayTTS: true,
  enableFrontTTS: true,
  enableBackTTS: true,
  requestRetention: 0.9,
  maximumInterval: 36500,
  newCardsPerDay: 20,
  notifyEnabled: false,
  notifyAutoAccumulate: true,
  notifyMinDueCards: 5,
  notifyTimes: ['08:00', '20:00'],
  notifyMaxPerDay: 3,
  usageStats: {},
};

/**
 * BYOK（APIキー）のみを localStorage から取得
 * （初回移行時は旧 tangoist_settings から自動引き継ぎ）
 */
export function getStoredApiKeys(): {
  geminiApiKey: string;
  elevenlabsApiKey: string;
} {
  if (typeof window === 'undefined') {
    return { geminiApiKey: '', elevenlabsApiKey: '' };
  }
  try {
    const raw = localStorage.getItem(BYOK_KEYS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        geminiApiKey: typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey : '',
        elevenlabsApiKey:
          typeof parsed.elevenlabsApiKey === 'string' ? parsed.elevenlabsApiKey : '',
      };
    }

    // 旧設定からの初回引き継ぎ
    const legacyRaw = localStorage.getItem(LEGACY_SETTINGS_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw);
      const migrated = {
        geminiApiKey: typeof legacy.geminiApiKey === 'string' ? legacy.geminiApiKey : '',
        elevenlabsApiKey:
          typeof legacy.elevenlabsApiKey === 'string' ? legacy.elevenlabsApiKey : '',
      };
      if (migrated.geminiApiKey || migrated.elevenlabsApiKey) {
        saveApiKeys(migrated.geminiApiKey, migrated.elevenlabsApiKey);
      }
      return migrated;
    }
  } catch {
    // 読み込み失敗時は空を返す
  }
  return { geminiApiKey: '', elevenlabsApiKey: '' };
}

/**
 * BYOK（APIキー）のみを localStorage に保存
 */
export function saveApiKeys(
  geminiApiKey = '',
  elevenlabsApiKey = ''
): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      BYOK_KEYS_STORAGE_KEY,
      JSON.stringify({
        geminiApiKey,
        elevenlabsApiKey,
      })
    );
  } catch {
    // 無視
  }
}

/**
 * 初期設定（デフォルト設定 ＋ ローカル保存済みのBYOKキー）
 */
export function getInitialSettings(): AppSettings {
  const keys = getStoredApiKeys();
  return {
    ...DEFAULT_SETTINGS,
    geminiApiKey: keys.geminiApiKey,
    elevenlabsApiKey: keys.elevenlabsApiKey,
  };
}

/**
 * クラウドに保存する設定項目のみを抽出（BYOK APIキーは除外）
 */
export function extractCloudSettings(settings: AppSettings): Partial<AppSettings> {
  return {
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
    usageStats: settings.usageStats ?? {},
  };
}

/**
 * クラウドの設定とローカルのBYOK APIキーを統合
 */
export function mergeCloudSettings(
  cloudSettings: Partial<AppSettings>
): AppSettings {
  const keys = getStoredApiKeys();

  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...cloudSettings,
    usageStats:
      cloudSettings.usageStats && typeof cloudSettings.usageStats === 'object'
        ? cloudSettings.usageStats
        : {},
    elevenlabsApiKey: keys.elevenlabsApiKey,
    geminiApiKey: keys.geminiApiKey,
    llmProvider: 'gemini',
  };

  if (
    !merged.elevenlabsVoiceId ||
    merged.elevenlabsVoiceId === LEGACY_ELEVENLABS_VOICE_ID
  ) {
    merged.elevenlabsVoiceId = DEFAULT_ELEVENLABS_VOICE_ID;
  }

  return merged;
}

/**
 * 復習ログエントリを生成（メモリ上のみ・保存はSupabaseで行う）
 */
export function createReviewLogEntry(
  log: Omit<ReviewHistory, 'id' | 'reviewedAt'>
): ReviewHistory {
  return {
    ...log,
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    reviewedAt: new Date().toISOString(),
  };
}

export function mapDBToDeck(row: any): Deck {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    color: row.color,
    icon: row.icon,
    createdAt: row.created_at,
    notebookId: row.notebook_id ?? undefined,
  };
}

export function mapDBToCard(row: any): Flashcard {
  const hasAudio = Boolean(row.front_audio_url || row.back_audio_url);
  return {
    id: row.id,
    deckId: row.deck_id ?? undefined,
    notebookId: row.notebook_id ?? undefined,
    term: row.term,
    definition: row.definition,
    ttsProvider: sanitizeTTSProvider(row.tts_provider, hasAudio),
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
  logs: ReviewHistory[] = []
): number {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfTodayMs = startOfToday.getTime();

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

export function mapDBToStory(row: any): GeneratedStory {
  const hasAudio = Boolean(row.audio_url);
  const sentences = Array.isArray(row.sentences) ? row.sentences : [];
  return {
    id: row.id,
    titleEn: row.title_en,
    titleJa: row.title_ja,
    sentences,
    usedTerms: Array.isArray(row.used_terms) ? row.used_terms : [],
    model: row.model,
    length: row.length,
    cefrLevel: sanitizeCefrLevel(row.cefr_level),
    ttsProvider: sanitizeTTSProvider(row.tts_provider, hasAudio),
    audioUrl: row.audio_url ?? undefined,
    wordTimings: Array.isArray(row.word_timings) ? row.word_timings : undefined,
    lookedUpWords: Array.isArray(row.looked_up_words) ? row.looked_up_words : [],
    totalWordCount:
      typeof row.total_word_count === 'number' && row.total_word_count > 0
        ? row.total_word_count
        : undefined,
    uniqueWordCount:
      typeof row.unique_word_count === 'number' && row.unique_word_count > 0
        ? row.unique_word_count
        : undefined,
    comprehensionRate:
      typeof row.comprehension_rate === 'number'
        ? row.comprehension_rate
        : undefined,
    wpmMode: Boolean(row.wpm_mode),
    measuredWpm:
      typeof row.measured_wpm === 'number' ? row.measured_wpm : undefined,
    readingSeconds:
      typeof row.reading_seconds === 'number' ? row.reading_seconds : undefined,
    quizCorrectCount:
      typeof row.quiz_correct_count === 'number' ? row.quiz_correct_count : undefined,
    comprehensionQuestions: Array.isArray(row.comprehension_questions)
      ? row.comprehension_questions
      : undefined,
    readAt: row.read_at ?? undefined,
    notebookId: row.notebook_id ?? undefined,
    createdAt: row.created_at,
  };
}

