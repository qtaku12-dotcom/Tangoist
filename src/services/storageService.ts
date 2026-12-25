import type {
  Deck,
  Flashcard,
  AppSettings,
  DailyUsageStat,
  ReviewHistory,
  StudyModeType,
  GeneratedStory,
  TTSProvider,
} from '../types';

const DECKS_KEY = 'tangoist_decks';
const CARDS_KEY = 'tangoist_cards';
const SETTINGS_KEY = 'tangoist_settings';
const LOGS_KEY = 'tangoist_review_logs';
const STUDY_TARGET_KEY = 'tangoist_study_target';
const STORIES_KEY = 'tangoist_stories';

const DEFAULT_ELEVENLABS_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL';
const LEGACY_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';

const VALID_CEFR_LEVELS = new Set(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

function sanitizeCefrLevel(raw: any): GeneratedStory['cefrLevel'] {
  if (typeof raw === 'string' && VALID_CEFR_LEVELS.has(raw.toUpperCase())) {
    return raw.toUpperCase() as GeneratedStory['cefrLevel'];
  }
  return undefined;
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

function sanitizeTTSProvider(raw: any, hasAudioUrl: boolean): TTSProvider {
  if (raw === 'elevenlabs' || raw === 'gemini-tts' || raw === 'web-speech') {
    return raw;
  }
  return hasAudioUrl ? 'elevenlabs' : 'web-speech';
}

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
      ttsProvider: sanitizeTTSProvider(
        card.ttsProvider,
        Boolean(card.frontAudioUrl || card.backAudioUrl)
      ),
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
      elevenlabsApiKey: parsed.elevenlabsApiKey || '',
      elevenlabsVoiceId:
        !savedVoiceId || savedVoiceId === LEGACY_ELEVENLABS_VOICE_ID
          ? DEFAULT_ELEVENLABS_VOICE_ID
          : savedVoiceId,
      llmProvider: 'gemini',
      geminiApiKey: parsed.geminiApiKey || '',
      speechRate: parsed.speechRate ?? 1.0,
      autoPlayTTS: parsed.autoPlayTTS ?? true,
      enableFrontTTS: parsed.enableFrontTTS ?? parsed.autoPlayTTS ?? true,
      enableBackTTS: parsed.enableBackTTS ?? false,
      requestRetention: parsed.requestRetention ?? 0.9,
      maximumInterval: parsed.maximumInterval ?? 36500,
      newCardsPerDay: parsed.newCardsPerDay !== undefined ? parsed.newCardsPerDay : 20,
      notifyEnabled: parsed.notifyEnabled ?? false,
      notifyAutoAccumulate: parsed.notifyAutoAccumulate ?? true,
      notifyMinDueCards: parsed.notifyMinDueCards ?? 5,
      notifyTimes: Array.isArray(parsed.notifyTimes)
        ? parsed.notifyTimes
        : ['08:00', '20:00'],
      notifyMaxPerDay: parsed.notifyMaxPerDay ?? 3,
      usageStats:
        parsed.usageStats && typeof parsed.usageStats === 'object'
          ? parsed.usageStats
          : {},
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

// クラウドの設定とローカルのAPIキー・利用統計を安全に統合
export function mergeCloudSettings(
  localSettings: AppSettings,
  cloudSettings: Partial<AppSettings>
): AppSettings {
  const localUsage = localSettings.usageStats || {};
  const cloudUsage = cloudSettings.usageStats || {};
  const mergedUsage: Record<string, DailyUsageStat> = { ...cloudUsage };

  Object.entries(localUsage).forEach(([dateKey, stat]) => {
    const cStat = mergedUsage[dateKey];
    if (!cStat) {
      mergedUsage[dateKey] = stat;
    } else {
      mergedUsage[dateKey] = {
        opens: Math.max(cStat.opens || 0, stat.opens || 0),
        seconds: Math.max(cStat.seconds || 0, stat.seconds || 0),
      };
    }
  });

  const merged: AppSettings = {
    ...localSettings,
    elevenlabsVoiceId: cloudSettings.elevenlabsVoiceId ?? localSettings.elevenlabsVoiceId,
    speechRate: cloudSettings.speechRate ?? localSettings.speechRate,
    autoPlayTTS: cloudSettings.autoPlayTTS ?? localSettings.autoPlayTTS,
    enableFrontTTS: cloudSettings.enableFrontTTS ?? localSettings.enableFrontTTS,
    enableBackTTS: cloudSettings.enableBackTTS ?? localSettings.enableBackTTS,
    requestRetention: cloudSettings.requestRetention ?? localSettings.requestRetention,
    maximumInterval: cloudSettings.maximumInterval ?? localSettings.maximumInterval,
    newCardsPerDay: cloudSettings.newCardsPerDay ?? localSettings.newCardsPerDay,
    notifyEnabled: cloudSettings.notifyEnabled ?? localSettings.notifyEnabled,
    notifyAutoAccumulate:
      cloudSettings.notifyAutoAccumulate ?? localSettings.notifyAutoAccumulate,
    notifyMinDueCards: cloudSettings.notifyMinDueCards ?? localSettings.notifyMinDueCards,
    notifyTimes: cloudSettings.notifyTimes ?? localSettings.notifyTimes,
    notifyMaxPerDay: cloudSettings.notifyMaxPerDay ?? localSettings.notifyMaxPerDay,
    usageStats: mergedUsage,
    elevenlabsApiKey: localSettings.elevenlabsApiKey,
    geminiApiKey: localSettings.geminiApiKey,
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
  const hasAudio = Boolean(row.front_audio_url || row.back_audio_url);
  return {
    id: row.id,
    deckId: row.deck_id,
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
    return { studyMode: 'passive', selectedDeckId: null };
  }
  const raw = localStorage.getItem(STUDY_TARGET_KEY);
  if (!raw) {
    return { studyMode: 'passive', selectedDeckId: null };
  }
  try {
    const parsed = JSON.parse(raw);
    return {
      studyMode:
        parsed.studyMode === 'active' ||
        parsed.studyMode === 'loop' ||
        parsed.studyMode === 'normal'
          ? 'active'
          : 'passive',
      selectedDeckId:
        typeof parsed.selectedDeckId === 'string' ? parsed.selectedDeckId : null,
    };
  } catch {
    return { studyMode: 'passive', selectedDeckId: null };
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
    const parsed = JSON.parse(raw);
    return parsed.map((s: any) => ({
      ...s,
      cefrLevel: sanitizeCefrLevel(s.cefrLevel),
      ttsProvider: sanitizeTTSProvider(s.ttsProvider, Boolean(s.audioUrl)),
      lookedUpWords: Array.isArray(s.lookedUpWords) ? s.lookedUpWords : [],
      wpmMode: Boolean(s.wpmMode),
      measuredWpm: typeof s.measuredWpm === 'number' ? s.measuredWpm : undefined,
      readingSeconds: typeof s.readingSeconds === 'number' ? s.readingSeconds : undefined,
      quizCorrectCount: typeof s.quizCorrectCount === 'number' ? s.quizCorrectCount : undefined,
      comprehensionQuestions: Array.isArray(s.comprehensionQuestions)
        ? s.comprehensionQuestions
        : undefined,
    }));
  } catch {
    return [];
  }
}

export function saveStories(stories: GeneratedStory[]): void {
  localStorage.setItem(STORIES_KEY, JSON.stringify(stories));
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
    createdAt: row.created_at,
  };
}
