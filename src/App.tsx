import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { User } from '@supabase/supabase-js';
import { Menu } from 'lucide-react';
import { supabase } from './services/supabase';
import type {
  Deck,
  Flashcard,
  AppSettings,
  TabType,
  TTSProvider,
  ReviewRating,
  StudyModeType,
  ReviewHistory,
  GeneratedStory,
} from './types';
import {
  getStoredDecks,
  saveDecks,
  getStoredCards,
  saveCards,
  getStoredSettings,
  saveSettings,
  extractCloudSettings,
  mergeCloudSettings,
  getReviewLogs,
  saveReviewLogs,
  logReview,
  mapDBToDeck,
  mapDBToCard,
  mapDBToReviewLog,
  getTodayNewCardsCount,
  getStoredStudyTarget,
  saveStudyTarget,
  getStoredStories,
  saveStories,
  mapDBToStory,
} from './services/storageService';
import {
  createNewFSRSCard,
  getFSRSDueCards,
  getTodayStoryTargetCards,
  getTodayReviewedCards,
} from './services/fsrsService';
import {
  calculateStoryComprehensionRate,
  countTotalWordsInSentences,
  generateStoryFromCards,
  loadStoryGenPrefs,
} from './services/storyService';
import { Sidebar } from './components/Sidebar';
import { FlashcardStudy } from './components/FlashcardStudy';
import { StoryTab } from './components/StoryTab';
import { LibraryTab } from './components/LibraryTab';
import { AddModal } from './components/AddModal';
import { SettingsTab } from './components/SettingsTab';
import { CalendarTab } from './components/CalendarTab';
import { clearActiveDueNotifications, syncAppBadge } from './services/pushService';

const TAB_TITLES: Record<
  Exclude<TabType, 'study' | 'story' | 'calendar'>,
  string
> = {
  add: '新規作成',
  library: 'ライブラリー',
  settings: '設定',
};

async function fetchAllCards() {
  const PAGE_SIZE = 1000;
  let allRows: any[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('cards')
      .select('*')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;

    allRows = allRows.concat(data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return allRows;
}

async function fetchAllReviewLogs() {
  const PAGE_SIZE = 1000;
  let allRows: any[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('review_logs')
      .select('*')
      .order('reviewed_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;

    allRows = allRows.concat(data);
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }

  return allRows;
}

/**
 * カードのクラウド保存（カラム未作成環境でも400エラーで落ちないフォールバック付き）
 */
async function upsertCardsToSupabase(
  userId: string,
  cardList: Flashcard[]
) {
  if (cardList.length === 0) return;

  const fullPayload = cardList.map((c) => ({
    id: c.id,
    user_id: userId,
    deck_id: c.deckId,
    term: c.term,
    definition: c.definition,
    tts_provider: c.ttsProvider,
    front_audio_url: c.frontAudioUrl ?? null,
    back_audio_url: c.backAudioUrl ?? null,
    fsrs: c.fsrs,
    created_at: c.createdAt,
  }));

  const { error } = await supabase.from('cards').upsert(fullPayload);
  if (!error) return;

  console.warn('cards初回保存リトライ（拡張カラム除外）:', error.message);

  // tts_provider / front_audio_url / back_audio_url がDBに無い場合のフォールバック
  const minimalPayload = fullPayload.map(
    ({ tts_provider, front_audio_url, back_audio_url, ...rest }) => rest
  );

  const { error: retryErr } = await supabase.from('cards').upsert(minimalPayload);
  if (retryErr) {
    console.error('カード保存エラー:', retryErr);
  }
}

async function upsertStoriesToSupabase(
  userId: string,
  storyList: GeneratedStory[]
) {
  if (storyList.length === 0) return;

  const fullPayload = storyList.map((s) => {
    const comp = calculateStoryComprehensionRate(s);
    const totalWords =
      typeof s.totalWordCount === 'number' && s.totalWordCount > 0
        ? s.totalWordCount
        : countTotalWordsInSentences(s.sentences);

    return {
      id: s.id,
      user_id: userId,
      title_en: s.titleEn,
      title_ja: s.titleJa,
      sentences: s.sentences,
      used_terms: s.usedTerms,
      model: s.model,
      length: s.length,
      cefr_level: s.cefrLevel ?? null,
      tts_provider: s.ttsProvider,
      audio_url: s.audioUrl ?? null,
      word_timings: s.wordTimings ?? null,
      looked_up_words: s.lookedUpWords ?? [],
      total_word_count: totalWords,
      unique_word_count: comp.totalUnique,
      comprehension_rate: comp.rate,
      wpm_mode: Boolean(s.wpmMode),
      measured_wpm: s.measuredWpm ?? null,
      reading_seconds: s.readingSeconds ?? null,
      comprehension_questions: s.comprehensionQuestions ?? null,
      read_at: s.readAt ?? null,
      created_at: s.createdAt,
    };
  });

  const { error } = await supabase.from('stories').upsert(fullPayload);
  if (!error) return;

  console.warn('stories初回保存リトライ（拡張カラム除外）:', error.message);

  const withoutOptional = fullPayload.map(
    ({
      cefr_level,
      word_timings,
      looked_up_words,
      total_word_count,
      unique_word_count,
      comprehension_rate,
      wpm_mode,
      measured_wpm,
      reading_seconds,
      comprehension_questions,
      read_at,
      ...rest
    }) => rest
  );
  const { error: retryErr1 } = await supabase
    .from('stories')
    .upsert(withoutOptional);
  if (!retryErr1) return;

  console.warn('stories第2リトライ（旧スキーマ互換）:', retryErr1.message);

  const minimalPayload = withoutOptional.map(
    ({ audio_url, tts_provider, ...minimal }) => minimal
  );
  const { error: retryErr2 } = await supabase
    .from('stories')
    .upsert(minimalPayload);

  if (retryErr2) {
    console.error('storiesのクラウド保存に完全に失敗:', retryErr2);
  }
}

function getTodayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(d.getDate()).padStart(2, '0')}`;
}

function resolveUniqueStoryTitle(
  baseTitle: string,
  existingStories: GeneratedStory[]
): string {
  const cleanTitle = baseTitle.trim() || 'Untitled Story';
  const existingSet = new Set(
    existingStories.map((s) => s.titleEn.trim().toLowerCase())
  );

  if (!existingSet.has(cleanTitle.toLowerCase())) {
    return cleanTitle;
  }

  let suffix = 2;
  while (existingSet.has(`${cleanTitle} (${suffix})`.toLowerCase())) {
    suffix++;
  }
  return `${cleanTitle} (${suffix})`;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [decks, setDecks] = useState<Deck[]>(() => getStoredDecks());
  const [cards, setCards] = useState<Flashcard[]>(() => getStoredCards());
  const [reviewLogs, setReviewLogs] = useState<ReviewHistory[]>(() => getReviewLogs());
  const [stories, setStories] = useState<GeneratedStory[]>(() => getStoredStories());
  const [settings, setSettings] = useState<AppSettings>(() => getStoredSettings());

  const [currentTab, setCurrentTab] = useState<TabType>('study');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const initialTarget = useMemo(() => getStoredStudyTarget(), []);
  const [studyMode, setStudyMode] = useState<StudyModeType>(initialTarget.studyMode);
  const [studyDeckId, setStudyDeckId] = useState<string | null>(initialTarget.selectedDeckId);

  const [libraryFilter, setLibraryFilter] = useState<{
    deckId: string | null;
    query: string;
  }>({ deckId: null, query: '' });

  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [addInitialSubTab, setAddInitialSubTab] = useState<'flashcard' | 'story'>('flashcard');
  const [isGeneratingTodaysStory, setIsGeneratingTodaysStory] = useState(false);

  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const userRef = useRef<User | null>(user);
  userRef.current = user;

  // アプリのオープン回数とアクティブ利用時間を自動計測
  useEffect(() => {
    const recordOpen = () => {
      const key = getTodayDateKey();
      setSettings((prev) => {
        const currentStats = prev.usageStats || {};
        const todayStat = currentStats[key] || { opens: 0, seconds: 0 };
        const next: AppSettings = {
          ...prev,
          usageStats: {
            ...currentStats,
            [key]: {
              opens: todayStat.opens + 1,
              seconds: todayStat.seconds,
            },
          },
        };
        saveSettings(next);
        return next;
      });
    };

    recordOpen();

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        recordOpen();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        const key = getTodayDateKey();
        setSettings((prev) => {
          const currentStats = prev.usageStats || {};
          const todayStat = currentStats[key] || { opens: 1, seconds: 0 };
          const nextSeconds = todayStat.seconds + 5;
          const next: AppSettings = {
            ...prev,
            usageStats: {
              ...currentStats,
              [key]: {
                opens: todayStat.opens,
                seconds: nextSeconds,
              },
            },
          };
          saveSettings(next);
          if (userRef.current && nextSeconds % 30 === 0) {
            supabase
              .from('user_settings')
              .upsert({
                user_id: userRef.current.id,
                settings: extractCloudSettings(next),
                updated_at: new Date().toISOString(),
              })
              .then(({ error }) => {
                if (error) console.warn('利用時間のクラウド同期スキップ:', error.message);
              });
          }
          return next;
        });
      }
    }, 5000);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(intervalId);
    };
  }, []);

  // Push通知タップ起動時の処理
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('study') === 'fsrs') {
      setStudyMode('passive');
      setStudyDeckId(null);
      saveStudyTarget('passive', null);
      setCurrentTab('study');
      window.history.replaceState({}, '', window.location.pathname);
    }

    const handleSWMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_FSRS_STUDY') {
        setStudyMode('passive');
        setStudyDeckId(null);
        saveStudyTarget('passive', null);
        setCurrentTab('study');
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSWMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', handleSWMessage);
    };
  }, []);

  // クラウドデータ同期（すべてのテーブルでIDマージを行い、ローカルの未同期データを保護）
  const syncFromCloud = useCallback(async (currentUser: User) => {
    try {
      const [decksRes, allCardsRows, allLogsRows, settingsRes, storiesRes] =
        await Promise.all([
          supabase.from('decks').select('*').order('created_at', { ascending: false }),
          fetchAllCards(),
          fetchAllReviewLogs(),
          supabase
            .from('user_settings')
            .select('settings')
            .eq('user_id', currentUser.id)
            .maybeSingle(),
          supabase
            .from('stories')
            .select('*')
            .order('created_at', { ascending: false }),
        ]);

      if (decksRes.error) throw decksRes.error;

      const cloudDecks = (decksRes.data || []).map(mapDBToDeck);
      const cloudCards = allCardsRows.map(mapDBToCard);
      const cloudLogs = allLogsRows.map(mapDBToReviewLog);
      const cloudStories = (storiesRes.data || []).map(mapDBToStory);

      if (settingsRes.data?.settings) {
        const merged = mergeCloudSettings(
          getStoredSettings(),
          settingsRes.data.settings
        );
        setSettings(merged);
        saveSettings(merged);
      }

      const localDecks = getStoredDecks();
      const localCards = getStoredCards();
      const localLogs = getReviewLogs();
      const localStories = getStoredStories();

      // デッキをIDでマージ
      const cloudDeckIds = new Set(cloudDecks.map((d) => d.id));
      const unsyncedDecks = localDecks.filter((d) => !cloudDeckIds.has(d.id));
      const mergedDecks = [...cloudDecks, ...unsyncedDecks].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setDecks(mergedDecks);
      saveDecks(mergedDecks);

      if (unsyncedDecks.length > 0) {
        const { error: deckSyncErr } = await supabase.from('decks').upsert(
          unsyncedDecks.map((d) => ({
            id: d.id,
            user_id: currentUser.id,
            name: d.name,
            description: d.description,
            color: d.color,
            icon: d.icon,
            created_at: d.createdAt,
          }))
        );
        if (deckSyncErr) {
          console.error('デッキの補完同期エラー:', deckSyncErr);
        }
      }

      // カードをIDでマージ（クラウド側の件数が少なくてもローカルの未同期カードを消さない）
      const cloudCardIds = new Set(cloudCards.map((c) => c.id));
      const unsyncedCards = localCards.filter((c) => !cloudCardIds.has(c.id));
      const mergedCards = [...cloudCards, ...unsyncedCards].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      setCards(mergedCards);
      saveCards(mergedCards);

      if (unsyncedCards.length > 0) {
        await upsertCardsToSupabase(currentUser.id, unsyncedCards);
      }

      // 復習ログ（ストリーク）をIDでマージし、未同期分はクラウドへ補完
      const cloudLogIds = new Set(cloudLogs.map((l) => l.id));
      const unsyncedLogs = localLogs.filter((l) => !cloudLogIds.has(l.id));
      const mergedLogs = [...cloudLogs, ...unsyncedLogs].sort(
        (a, b) => new Date(a.reviewedAt).getTime() - new Date(b.reviewedAt).getTime()
      );
      setReviewLogs(mergedLogs);
      saveReviewLogs(mergedLogs);

      if (unsyncedLogs.length > 0) {
        const { error: logSyncErr } = await supabase.from('review_logs').upsert(
          unsyncedLogs.map((l) => ({
            id: l.id,
            user_id: currentUser.id,
            card_id: l.cardId,
            deck_id: l.deckId,
            rating: l.rating,
            reviewed_at: l.reviewedAt,
          }))
        );
        if (logSyncErr) {
          console.error('復習ログの補完同期エラー:', logSyncErr);
        }
      }

      // ストーリーをIDでマージし、未同期分はクラウドへ補完
      const cloudStoryIds = new Set(cloudStories.map((s) => s.id));
      const unsyncedStories = localStories.filter((s) => !cloudStoryIds.has(s.id));
      const mergedStories = [...cloudStories, ...unsyncedStories].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setStories(mergedStories);
      saveStories(mergedStories);

      if (unsyncedStories.length > 0) {
        await upsertStoriesToSupabase(currentUser.id, unsyncedStories);
      }
    } catch (err) {
      console.error('クラウド同期エラー:', err);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) syncFromCloud(currentUser);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) syncFromCloud(currentUser);
    });

    return () => subscription.unsubscribe();
  }, [syncFromCloud]);

  // 復習待ちカウント計算
  const dueCount = useMemo(() => {
    const todayNewCount = getTodayNewCardsCount(cards, reviewLogs);
    return getFSRSDueCards(cards, settings.newCardsPerDay, todayNewCount).dueCards.length;
  }, [cards, reviewLogs, settings.newCardsPerDay]);

  useEffect(() => {
    syncAppBadge(dueCount);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        clearActiveDueNotifications();
        syncAppBadge(dueCount);
      }
    };
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [dueCount]);

  // 学習対象カードの計算
  const studyCards = useMemo(() => {
    const filtered = studyDeckId
      ? cards.filter((c) => c.deckId === studyDeckId)
      : cards;

    if (studyMode === 'passive') {
      const todayNewCount = getTodayNewCardsCount(cards, reviewLogs);
      return getFSRSDueCards(filtered, settings.newCardsPerDay, todayNewCount).dueCards;
    }
    return filtered;
  }, [cards, reviewLogs, studyDeckId, studyMode, settings.newCardsPerDay]);

  const activeDeck = useMemo(
    () => decks.find((d) => d.id === studyDeckId),
    [decks, studyDeckId]
  );

  // 学習モード・デッキ切り替えハンドラ
  const handleSelectStudyTarget = useCallback(
    (mode: StudyModeType, deckId: string | null) => {
      setStudyMode(mode);
      setStudyDeckId(deckId);
      saveStudyTarget(mode, deckId);
      setCurrentTab('study');
    },
    []
  );

  const handleUpdateSettings = async (newSettings: AppSettings) => {
    setSettings(newSettings);
    saveSettings(newSettings);

    if (user) {
      const { error } = await supabase.from('user_settings').upsert({
        user_id: user.id,
        settings: extractCloudSettings(newSettings),
        updated_at: new Date().toISOString(),
      });
      if (error) console.error('設定のクラウド保存エラー:', error);
    }
  };

  // 単語セット新規作成
  const handleCreateSet = async (
    deckInfo: { name: string; description: string; existingDeckId?: string },
    newCardItems: { term: string; definition: string }[],
    ttsProvider: TTSProvider = 'web-speech',
    autoStudy = false
  ) => {
    let targetDeckId = deckInfo.existingDeckId;

    if (!targetDeckId) {
      const newDeck: Deck = {
        id: `deck-${Date.now()}`,
        name: deckInfo.name,
        description: deckInfo.description,
        color: '#2563eb',
        icon: 'BookOpen',
        createdAt: new Date().toISOString(),
      };
      const updatedDecks = [newDeck, ...decks];
      setDecks(updatedDecks);
      saveDecks(updatedDecks);
      targetDeckId = newDeck.id;

      if (user) {
        const { error } = await supabase.from('decks').insert({
          id: newDeck.id,
          user_id: user.id,
          name: newDeck.name,
          description: newDeck.description,
          color: newDeck.color,
          icon: newDeck.icon,
          created_at: newDeck.createdAt,
        });
        if (error) console.error('デッキ保存エラー:', error);
      }
    }

    const baseTime = Date.now();
    const createdCards: Flashcard[] = newCardItems.map((item, idx) => ({
      id: `card-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      deckId: targetDeckId!,
      term: item.term,
      definition: item.definition,
      ttsProvider,
      fsrs: createNewFSRSCard(),
      createdAt: new Date(baseTime + idx).toISOString(),
    }));

    const updatedCards = [...cards, ...createdCards];
    setCards(updatedCards);
    saveCards(updatedCards);

    if (user) {
      await upsertCardsToSupabase(user.id, createdCards);
    }

    if (autoStudy && targetDeckId) {
      handleSelectStudyTarget('passive', targetDeckId);
    } else {
      setLibraryFilter({ deckId: targetDeckId ?? null, query: '' });
      setCurrentTab('library');
    }
  };

  // AI辞書から1単語をデッキへ追加
  const handleAddWordFromDictionary = async (
    term: string,
    definition: string,
    deckId?: string
  ) => {
    let targetDeckId = deckId;

    if (!targetDeckId || !decks.some((d) => d.id === targetDeckId)) {
      if (decks.length > 0) {
        targetDeckId = decks[0].id;
      } else {
        const newDeck: Deck = {
          id: `deck-${Date.now()}`,
          name: 'AI辞書から追加',
          description: 'ストーリー・辞書から保存した英単語',
          color: '#2563eb',
          icon: 'BookOpen',
          createdAt: new Date().toISOString(),
        };
        const updatedDecks = [newDeck, ...decks];
        setDecks(updatedDecks);
        saveDecks(updatedDecks);
        targetDeckId = newDeck.id;

        if (user) {
          await supabase.from('decks').insert({
            id: newDeck.id,
            user_id: user.id,
            name: newDeck.name,
            description: newDeck.description,
            color: newDeck.color,
            icon: newDeck.icon,
            created_at: newDeck.createdAt,
          });
        }
      }
    }

    const newCard: Flashcard = {
      id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      deckId: targetDeckId!,
      term,
      definition,
      ttsProvider: 'web-speech',
      fsrs: createNewFSRSCard(),
      createdAt: new Date().toISOString(),
    };

    const updatedCards = [...cards, newCard];
    setCards(updatedCards);
    saveCards(updatedCards);

    if (user) {
      await upsertCardsToSupabase(user.id, [newCard]);
    }
  };

  // ストーリー新規作成・更新・削除（タイトル重複時は自動連番）
  const handleStoryCreated = async (newStory: GeneratedStory) => {
    const uniqueTitleEn = resolveUniqueStoryTitle(newStory.titleEn, stories);
    const finalizedStory: GeneratedStory =
      uniqueTitleEn !== newStory.titleEn
        ? { ...newStory, titleEn: uniqueTitleEn }
        : newStory;

    const updated = [finalizedStory, ...stories];
    setStories(updated);
    saveStories(updated);
    setSelectedStoryId(finalizedStory.id);
    setCurrentTab('story');

    if (user) {
      await upsertStoriesToSupabase(user.id, [finalizedStory]);
    }
  };

  // Today's Story ワンタップ生成（前回保存した生成設定を使用）
  const handleGenerateTodaysStory = useCallback(async () => {
    if (isGeneratingTodaysStory) return;

    if (!settings.geminiApiKey?.trim()) {
      alert('設定画面で Gemini APIキーを登録してください。');
      setCurrentTab('settings');
      return;
    }

    const targetCards = getTodayStoryTargetCards(cards, reviewLogs);
    if (targetCards.length === 0) {
      alert('単語がまだ登録されていません。先に単語を追加してください。');
      return;
    }

    const prefs = loadStoryGenPrefs();
    const idealAutoWordCount = Math.max(1, Math.round(prefs.length * 0.04));
    const resolvedWordCount = Math.min(targetCards.length, idealAutoWordCount);
    const existingTitles = stories.map((s) => s.titleEn);

    setIsGeneratingTodaysStory(true);
    try {
      const generated = await generateStoryFromCards(
        targetCards,
        prefs.model,
        prefs.length,
        resolvedWordCount,
        'auto' as any,
        prefs.cefrLevel,
        'standard',
        prefs.ttsProvider,
        settings,
        prefs.wpmMode,
        existingTitles,
        stories
      );

      await handleStoryCreated(generated);
    } catch (err: any) {
      alert(err?.message || "Today's Story の生成に失敗しました。");
    } finally {
      setIsGeneratingTodaysStory(false);
    }
  }, [
    isGeneratingTodaysStory,
    settings,
    cards,
    reviewLogs,
    stories,
    handleStoryCreated,
  ]);

  const handleStoryUpdated = async (updatedStory: GeneratedStory) => {
    const updated = stories.map((s) =>
      s.id === updatedStory.id ? updatedStory : s
    );
    setStories(updated);
    saveStories(updated);

    if (user) {
      await upsertStoriesToSupabase(user.id, [updatedStory]);
    }
  };

  const handleStoryDeleted = async (storyId: string) => {
    const updated = stories.filter((s) => s.id !== storyId);
    setStories(updated);
    saveStories(updated);
    if (selectedStoryId === storyId) {
      setSelectedStoryId(updated[0]?.id ?? null);
    }

    if (user) {
      await supabase
        .from('stories')
        .delete()
        .eq('id', storyId)
        .eq('user_id', user.id);
    }
  };

  const handleEditDeck = async (
    deckId: string,
    updates: {
      name: string;
      description: string;
    }
  ) => {
    const updatedDecks = decks.map((d) =>
      d.id === deckId
        ? { ...d, name: updates.name, description: updates.description }
        : d
    );
    setDecks(updatedDecks);
    saveDecks(updatedDecks);

    if (user) {
      const { error } = await supabase
        .from('decks')
        .update({ name: updates.name, description: updates.description })
        .eq('id', deckId)
        .eq('user_id', user.id);
      if (error) console.error('デッキ更新エラー:', error);
    }
  };

  const handleDeleteDeck = async (deckId: string) => {
    const updatedDecks = decks.filter((d) => d.id !== deckId);
    const updatedCards = cards.filter((c) => c.deckId !== deckId);
    setDecks(updatedDecks);
    saveDecks(updatedDecks);
    setCards(updatedCards);
    saveCards(updatedCards);

    if (studyDeckId === deckId) {
      setStudyDeckId(null);
      saveStudyTarget(studyMode, null);
    }

    if (user) {
      await supabase.from('decks').delete().eq('id', deckId).eq('user_id', user.id);
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    const updatedCards = cards.filter((c) => c.id !== cardId);
    setCards(updatedCards);
    saveCards(updatedCards);

    if (user) {
      await supabase.from('cards').delete().eq('id', cardId).eq('user_id', user.id);
    }
  };

  const handleEditCard = async (
    cardId: string,
    updates: { term: string; definition: string; ttsProvider: TTSProvider }
  ) => {
    const targetCard = cards.find((c) => c.id === cardId);
    if (!targetCard) return;

    const termChanged = targetCard.term !== updates.term;
    const defChanged = targetCard.definition !== updates.definition;

    const updatedCard: Flashcard = {
      ...targetCard,
      term: updates.term,
      definition: updates.definition,
      ttsProvider: 'web-speech',
      frontAudioUrl: termChanged ? undefined : targetCard.frontAudioUrl,
      backAudioUrl: defChanged ? undefined : targetCard.backAudioUrl,
    };

    const updatedCards = cards.map((c) => (c.id === cardId ? updatedCard : c));
    setCards(updatedCards);
    saveCards(updatedCards);

    if (user) {
      const { error } = await supabase
        .from('cards')
        .update({
          term: updatedCard.term,
          definition: updatedCard.definition,
          tts_provider: 'web-speech',
          front_audio_url: updatedCard.frontAudioUrl ?? null,
          back_audio_url: updatedCard.backAudioUrl ?? null,
        })
        .eq('id', cardId)
        .eq('user_id', user.id);

      if (error) {
        await supabase
          .from('cards')
          .update({
            term: updatedCard.term,
            definition: updatedCard.definition,
          })
          .eq('id', cardId)
          .eq('user_id', user.id);
      }
    }
  };

  const handleResetDeck = async (deckId: string) => {
    const updatedCards = cards.map((c) =>
      c.deckId === deckId ? { ...c, fsrs: createNewFSRSCard() } : c
    );
    setCards(updatedCards);
    saveCards(updatedCards);

    if (user) {
      const targetCards = updatedCards.filter((c) => c.deckId === deckId);
      for (const card of targetCards) {
        await supabase
          .from('cards')
          .update({ fsrs: card.fsrs })
          .eq('id', card.id)
          .eq('user_id', user.id);
      }
    }
  };

  const handleCardReviewed = async (
    updatedCard: Flashcard,
    rating: ReviewRating
  ) => {
    const updatedCards = cards.map((c) =>
      c.id === updatedCard.id ? updatedCard : c
    );
    setCards(updatedCards);
    saveCards(updatedCards);

    const newLog = logReview({
      cardId: updatedCard.id,
      deckId: updatedCard.deckId,
      rating,
    });
    setReviewLogs((prev) => [...prev, newLog]);

    if (user) {
      await Promise.all([
        supabase
          .from('cards')
          .update({ fsrs: updatedCard.fsrs })
          .eq('id', updatedCard.id)
          .eq('user_id', user.id),
        supabase.from('review_logs').insert({
          id: newLog.id,
          user_id: user.id,
          card_id: newLog.cardId,
          deck_id: newLog.deckId,
          rating: newLog.rating,
          reviewed_at: newLog.reviewedAt,
        }),
      ]);
    }
  };

  const handleCardUpdated = async (updatedCard: Flashcard) => {
    const updatedCards = cards.map((c) =>
      c.id === updatedCard.id ? updatedCard : c
    );
    setCards(updatedCards);
    saveCards(updatedCards);

    if (user) {
      await supabase
        .from('cards')
        .update({
          front_audio_url: updatedCard.frontAudioUrl ?? null,
          back_audio_url: updatedCard.backAudioUrl ?? null,
        })
        .eq('id', updatedCard.id)
        .eq('user_id', user.id);
    }
  };

  const handleSelectHistoryCard = (card: Flashcard) => {
    setLibraryFilter({ deckId: card.deckId, query: card.term });
    setCurrentTab('library');
  };

  const handleTabChange = (tab: TabType) => {
    if (tab === 'library') {
      setLibraryFilter({ deckId: null, query: '' });
    }
    if (tab === 'add') {
      setAddInitialSubTab('flashcard');
    }
    setCurrentTab(tab);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col md:flex-row">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        currentTab={currentTab}
        onTabChange={handleTabChange}
        dueCount={dueCount}
        totalDecks={decks.length}
        cards={cards}
        decks={decks}
        onSelectHistoryCard={handleSelectHistoryCard}
        user={user}
      />

      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {currentTab === 'study' ? (
          <FlashcardStudy
            cards={studyCards}
            allCards={cards}
            decks={decks}
            deck={activeDeck}
            studyMode={studyMode}
            selectedDeckId={studyDeckId}
            settings={settings}
            onCardReviewed={handleCardReviewed}
            onCardUpdated={handleCardUpdated}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onSelectTarget={handleSelectStudyTarget}
            onNavigateToAdd={() => {
              setAddInitialSubTab('flashcard');
              setCurrentTab('add');
            }}
          />
        ) : currentTab === 'story' ? (
          <StoryTab
            stories={stories}
            decks={decks}
            cards={cards}
            settings={settings}
            initialStoryId={selectedStoryId}
            isGeneratingTodaysStory={isGeneratingTodaysStory}
            onGenerateTodaysStory={handleGenerateTodaysStory}
            onStoryUpdated={handleStoryUpdated}
            onStoryDeleted={handleStoryDeleted}
            onAddWordToDeck={handleAddWordFromDictionary}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onNavigateToCreateStory={() => {
              setAddInitialSubTab('story');
              setCurrentTab('add');
            }}
            onNavigateToSettings={() => setCurrentTab('settings')}
          />
        ) : currentTab === 'calendar' ? (
          <CalendarTab
            cards={cards}
            reviewLogs={reviewLogs}
            stories={stories}
            onOpenSidebar={() => setIsSidebarOpen(true)}
          />
        ) : (


          <>
            <header className="md:hidden sticky top-0 z-30 bg-slate-50/90 backdrop-blur-md px-4 py-2.5 flex items-center space-x-2 border-b border-slate-200/60">
              <button
                type="button"
                onClick={() => setIsSidebarOpen(true)}
                className="p-2 -ml-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition active:scale-95 flex-shrink-0"
                aria-label="サイドバーを開く"
              >
                <Menu className="w-5 h-5" />
              </button>
              <h1 className="text-base font-extrabold text-slate-900 tracking-tight truncate">
                {TAB_TITLES[currentTab]}
              </h1>
            </header>

            <main className="flex-1 max-w-3xl w-full mx-auto px-4 pt-3 md:pt-7">
              {currentTab === 'add' && (
                <AddModal
                  decks={decks}
                  cards={cards}
                  stories={stories}
                  settings={settings}
                  initialSubTab={addInitialSubTab}
                  onCreateSet={handleCreateSet}
                  onStoryCreated={handleStoryCreated}
                  onUpdateSettings={handleUpdateSettings}
                  onNavigateToSettings={() => setCurrentTab('settings')}
                />
              )}

              {currentTab === 'library' && (
                <LibraryTab
                  decks={decks}
                  cards={cards}
                  stories={stories}
                  settings={settings}
                  initialDeckId={libraryFilter.deckId}
                  initialSearchQuery={libraryFilter.query}
                  onStartStudy={(deckId) => {
                    handleSelectStudyTarget('active', deckId);
                  }}
                  onAddWordToDeck={handleAddWordFromDictionary}
                  onEditDeck={handleEditDeck}
                  onDeleteDeck={handleDeleteDeck}
                  onDeleteCard={handleDeleteCard}
                  onEditCard={handleEditCard}
                  onResetDeck={handleResetDeck}
                  onOpenStory={(storyId) => {
                    setSelectedStoryId(storyId);
                    setCurrentTab('story');
                  }}
                  onDeleteStory={handleStoryDeleted}
                />
              )}

              {currentTab === 'settings' && (
                <SettingsTab
                  settings={settings}
                  user={user}
                  onUpdateSettings={handleUpdateSettings}
                />
              )}
            </main>
          </>
        )}
      </div>
    </div>
  );
}
