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
  TalkRound,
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
  getStoredTalkRounds,
  saveTalkRounds,
  mapDBToTalkRound,
} from './services/storageService';
import { createNewFSRSCard, getFSRSDueCards } from './services/fsrsService';
import { Sidebar } from './components/Sidebar';
import { FlashcardStudy } from './components/FlashcardStudy';
import { StoryTab } from './components/StoryTab';
import { TalkTab } from './components/TalkTab';
import { LibraryTab } from './components/LibraryTab';
import { AddModal } from './components/AddModal';
import { SettingsTab } from './components/SettingsTab';
import { CalendarTab } from './components/CalendarTab';
import { clearActiveDueNotifications, syncAppBadge } from './services/pushService';

const TAB_TITLES: Record<
  Exclude<TabType, 'study' | 'story' | 'talk' | 'calendar'>,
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

async function fetchAllTalkRounds() {
  const PAGE_SIZE = 1000;
  let allRows: any[] = [];
  let from = 0;

  while (true) {
    const { data, error } = await supabase
      .from('talk_rounds')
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

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [decks, setDecks] = useState<Deck[]>(getStoredDecks());
  const [cards, setCards] = useState<Flashcard[]>(getStoredCards());
  const [stories, setStories] = useState<GeneratedStory[]>(getStoredStories());
  const [talkRounds, setTalkRounds] = useState<TalkRound[]>(getStoredTalkRounds());
  const [reviewLogs, setReviewLogs] = useState<ReviewHistory[]>(getReviewLogs());
  const [settings, setSettings] = useState<AppSettings>(getStoredSettings());
  const [currentTab, setCurrentTab] = useState<TabType>('study');
  const [addInitialSubTab, setAddInitialSubTab] = useState<'flashcard' | 'story'>('flashcard');
  const [activeStoryId, setActiveStoryId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const userRef = useRef<User | null>(null);
  userRef.current = user;

  const sessionStartRef = useRef<number | null>(null);

  const [studyMode, setStudyMode] = useState<StudyModeType>(
    () => getStoredStudyTarget().studyMode
  );
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(
    () => getStoredStudyTarget().selectedDeckId
  );

  const [libraryJumpTarget, setLibraryJumpTarget] = useState<{
    deckId: string | null;
    query: string;
  }>({ deckId: null, query: '' });

  const syncWithCloud = useCallback(async (userId?: string) => {
    try {
      const [
        decksRes,
        cardsRes,
        logsRes,
        settingsRes,
        storiesRes,
        talkRoundsRes,
      ] = await Promise.allSettled([
        supabase.from('decks').select('*'),
        fetchAllCards(),
        fetchAllReviewLogs(),
        userId
          ? supabase
              .from('user_settings')
              .select('settings')
              .eq('user_id', userId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        supabase
          .from('stories')
          .select('*')
          .order('created_at', { ascending: false }),
        fetchAllTalkRounds(),
      ]);

      if (decksRes.status === 'fulfilled' && decksRes.value.data) {
        const mappedDecks = decksRes.value.data.map(mapDBToDeck);
        setDecks(mappedDecks);
        saveDecks(mappedDecks);

        setSelectedDeckId((prevId) => {
          if (prevId && !mappedDecks.some((d) => d.id === prevId)) {
            saveStudyTarget(getStoredStudyTarget().studyMode, null);
            return null;
          }
          return prevId;
        });
      }

      if (cardsRes.status === 'fulfilled' && cardsRes.value) {
        const localMap = new Map(getStoredCards().map((c) => [c.id, c.ttsProvider]));
        const mappedCards = cardsRes.value.map((row: any) => {
          const mapped = mapDBToCard(row);
          if (!row.tts_provider && localMap.has(mapped.id)) {
            mapped.ttsProvider = localMap.get(mapped.id)!;
          }
          return mapped;
        });
        setCards(mappedCards);
        saveCards(mappedCards);
      } else if (cardsRes.status === 'rejected') {
        console.error('カード取得エラー:', cardsRes.reason);
      }

      if (settingsRes.status === 'fulfilled' && settingsRes.value.data?.settings) {
        const merged = mergeCloudSettings(
          getStoredSettings(),
          settingsRes.value.data.settings
        );
        saveSettings(merged);
        setSettings(merged);
      } else if (
        settingsRes.status === 'fulfilled' &&
        !settingsRes.value.error &&
        userId
      ) {
        await supabase.from('user_settings').upsert({
          user_id: userId,
          settings: extractCloudSettings(getStoredSettings()),
          updated_at: new Date().toISOString(),
        });
      }

      if (logsRes.status === 'fulfilled' && logsRes.value) {
        const dbLogs = logsRes.value;
        if (dbLogs.length === 0 && userId) {
          const localLogs = getReviewLogs();
          if (localLogs.length > 0) {
            await supabase.from('review_logs').upsert(
              localLogs.map((l) => ({
                id: l.id,
                card_id: l.cardId,
                deck_id: l.deckId,
                rating: l.rating,
                reviewed_at: l.reviewedAt,
                user_id: userId,
              }))
            );
            setReviewLogs(localLogs);
          } else {
            saveReviewLogs([]);
            setReviewLogs([]);
          }
        } else {
          const mappedLogs = dbLogs.map(mapDBToReviewLog);
          saveReviewLogs(mappedLogs);
          setReviewLogs(mappedLogs);
        }
      }

      if (
        storiesRes.status === 'fulfilled' &&
        !storiesRes.value.error &&
        storiesRes.value.data
      ) {
        const localStoryMap = new Map(
          getStoredStories().map((s) => [s.id, s.ttsProvider])
        );
        const mappedStories = storiesRes.value.data.map((row: any) => {
          const mapped = mapDBToStory(row);
          if (!row.tts_provider && localStoryMap.has(mapped.id)) {
            mapped.ttsProvider = localStoryMap.get(mapped.id)!;
          }
          return mapped;
        });
        setStories(mappedStories);
        saveStories(mappedStories);
      }

      if (talkRoundsRes.status === 'fulfilled' && talkRoundsRes.value) {
        const dbRounds = talkRoundsRes.value.map(mapDBToTalkRound);
        const localRounds = getStoredTalkRounds();
        const dbMap = new Map(dbRounds.map((r) => [r.id, r]));

        const unsyncedLocal = localRounds.filter((r) => !dbMap.has(r.id));
        if (unsyncedLocal.length > 0 && userId) {
          await supabase.from('talk_rounds').upsert(
            unsyncedLocal.map((r) => ({
              id: r.id,
              user_id: userId,
              question: r.question,
              selected_choice_idx: r.selectedChoiceIdx,
              created_at: r.createdAt,
            }))
          );
        }

        const mergedMap = new Map<string, TalkRound>();
        [...dbRounds, ...localRounds].forEach((r) => {
          const existing = mergedMap.get(r.id);
          if (
            !existing ||
            (existing.selectedChoiceIdx === null && r.selectedChoiceIdx !== null)
          ) {
            mergedMap.set(r.id, r);
          }
        });

        const mergedRounds = Array.from(mergedMap.values()).sort(
          (a, b) =>
            new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
        );
        setTalkRounds(mergedRounds);
        saveTalkRounds(mergedRounds);
      } else if (talkRoundsRes.status === 'rejected') {
        console.warn(
          'トーク履歴取得スキップ（テーブル未作成等）:',
          talkRoundsRes.reason
        );
      }
    } catch (e) {
      console.error('クラウド同期エラー:', e);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) syncWithCloud(currentUser.id);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) syncWithCloud(currentUser.id);
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        supabase.auth.getSession().then(({ data: { session } }) => {
          if (session?.user) syncWithCloud(session.user.id);
        });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      subscription.unsubscribe();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncWithCloud]);

  // 利用時間・オープン回数のイベント駆動計測（Reactのsettings stateは更新せず再レンダリングを防止）
  useEffect(() => {
    const isLearningTab =
      currentTab === 'study' || currentTab === 'story' || currentTab === 'talk';

    const getDateKey = (d = new Date()) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;

    const commitUsage = (addOpens: number, addSeconds: number) => {
      if (addOpens <= 0 && addSeconds <= 0) return;
      const key = getDateKey();
      const latest = getStoredSettings();
      const prevStats = latest.usageStats || {};
      const currentDay = prevStats[key] || { opens: 0, seconds: 0 };

      const updated: AppSettings = {
        ...latest,
        usageStats: {
          ...prevStats,
          [key]: {
            opens: currentDay.opens + addOpens,
            seconds: currentDay.seconds + addSeconds,
          },
        },
      };
      saveSettings(updated);
    };

    const flushElapsed = () => {
      if (sessionStartRef.current === null) return;
      const elapsedSec = Math.floor((Date.now() - sessionStartRef.current) / 1000);
      sessionStartRef.current = null;
      if (elapsedSec > 0) {
        commitUsage(0, elapsedSec);
      }
    };

    if (isLearningTab && document.visibilityState === 'visible') {
      commitUsage(1, 0);
      sessionStartRef.current = Date.now();
    }

    let lastHiddenAt: number | null = null;

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        lastHiddenAt = Date.now();
        flushElapsed();

        const activeUser = userRef.current;
        if (activeUser) {
          supabase
            .from('user_settings')
            .upsert({
              user_id: activeUser.id,
              settings: extractCloudSettings(getStoredSettings()),
              updated_at: new Date().toISOString(),
            })
            .then(() => {});
        }
      } else if (document.visibilityState === 'visible' && isLearningTab) {
        const shouldCountOpen =
          lastHiddenAt !== null && Date.now() - lastHiddenAt > 30 * 1000;
        lastHiddenAt = null;
        if (shouldCountOpen) {
          commitUsage(1, 0);
        }
        sessionStartRef.current = Date.now();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', flushElapsed);

    return () => {
      flushElapsed();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', flushElapsed);
    };
  }, [currentTab]);

  useEffect(() => {
    const switchToFsrsStudy = () => {
      setStudyMode('fsrs');
      setSelectedDeckId(null);
      saveStudyTarget('fsrs', null);
      setCurrentTab('study');
    };

    const params = new URLSearchParams(window.location.search);
    if (params.get('study') === 'fsrs') {
      switchToFsrsStudy();
      window.history.replaceState({}, '', window.location.pathname);
    }

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_FSRS_STUDY') {
        switchToFsrsStudy();
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', handleSwMessage);
    };
  }, []);

  const dailyDueCards = useMemo(() => {
    const todayNewCount = getTodayNewCardsCount(cards, reviewLogs);
    return getFSRSDueCards(cards, settings.newCardsPerDay, todayNewCount)
      .dueCards;
  }, [cards, reviewLogs, settings.newCardsPerDay]);

  useEffect(() => {
    syncAppBadge(dailyDueCards.length);
    if (dailyDueCards.length === 0) {
      clearActiveDueNotifications();
    }
  }, [dailyDueCards.length]);

  useEffect(() => {
    const handleOpenOrFocus = () => {
      if (document.visibilityState === 'visible') {
        clearActiveDueNotifications();
        syncAppBadge(dailyDueCards.length);
      }
    };

    handleOpenOrFocus();

    document.addEventListener('visibilitychange', handleOpenOrFocus);
    window.addEventListener('focus', handleOpenOrFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleOpenOrFocus);
      window.removeEventListener('focus', handleOpenOrFocus);
    };
  }, [dailyDueCards.length]);

  const activeStudyCards = useMemo(() => {
    const targetCards = selectedDeckId
      ? cards.filter((c) => c.deckId === selectedDeckId)
      : cards;

    if (studyMode === 'normal') {
      return targetCards;
    }

    const todayNewCount = getTodayNewCardsCount(cards, reviewLogs);
    return getFSRSDueCards(
      targetCards,
      settings.newCardsPerDay,
      todayNewCount
    ).dueCards;
  }, [
    studyMode,
    selectedDeckId,
    cards,
    reviewLogs,
    settings.newCardsPerDay,
  ]);

  const activeDeck = useMemo(() => {
    return selectedDeckId
      ? decks.find((d) => d.id === selectedDeckId)
      : undefined;
  }, [selectedDeckId, decks]);

  const handleUpdateSettings = async (newSettings: AppSettings) => {
    // 学習中に記録された最新の usageStats を保持したまま保存
    const latestUsage = getStoredSettings().usageStats;
    const mergedSettings: AppSettings = {
      ...newSettings,
      usageStats: latestUsage ?? newSettings.usageStats,
    };
    setSettings(mergedSettings);
    saveSettings(mergedSettings);

    if (user) {
      const { error } = await supabase.from('user_settings').upsert({
        user_id: user.id,
        settings: extractCloudSettings(mergedSettings),
        updated_at: new Date().toISOString(),
      });
      if (error) {
        console.error('設定同期エラー:', error);
      }
    }
  };

  const handleUpdateSingleCard = useCallback((updatedCard: Flashcard) => {
    setCards((prev) => {
      const newCards = prev.map((c) =>
        c.id === updatedCard.id ? updatedCard : c
      );
      saveCards(newCards);
      return newCards;
    });
  }, []);

  const handleTabChange = (tab: TabType) => {
    if (tab === 'library') {
      setLibraryJumpTarget({ deckId: null, query: '' });
    }
    if (tab === 'add') {
      setAddInitialSubTab('flashcard');
    }
    setCurrentTab(tab);
  };

  const handleSelectHistoryCard = (card: Flashcard) => {
    setLibraryJumpTarget({ deckId: card.deckId, query: card.term });
    setCurrentTab('library');
  };

  const handleSelectStudyTarget = (
    mode: StudyModeType,
    deckId: string | null
  ) => {
    setStudyMode(mode);
    setSelectedDeckId(deckId);
    saveStudyTarget(mode, deckId);
    setCurrentTab('study');
  };

  const handleStoryCreated = async (newStory: GeneratedStory) => {
    setStories((prev) => {
      const next = [newStory, ...prev];
      saveStories(next);
      return next;
    });
    setActiveStoryId(newStory.id);
    setCurrentTab('story');

    if (user) {
      const payload: Record<string, any> = {
        id: newStory.id,
        user_id: user.id,
        title_en: newStory.titleEn,
        title_ja: newStory.titleJa,
        sentences: newStory.sentences,
        used_terms: newStory.usedTerms,
        model: newStory.model,
        length: newStory.length,
        tts_provider: newStory.ttsProvider,
        audio_url: newStory.audioUrl ?? null,
        word_timings: newStory.wordTimings ?? null,
        created_at: newStory.createdAt,
      };
      const { error } = await supabase.from('stories').insert(payload);
      if (error) {
        const { tts_provider: _omit, ...fallbackPayload } = payload;
        await supabase.from('stories').insert(fallbackPayload);
      }
    }
  };

    const handleStoryUpdated = useCallback(
    async (updated: GeneratedStory) => {
      setStories((prev) => {
        const next = prev.map((s) => (s.id === updated.id ? updated : s));
        saveStories(next);
        return next;
      });

      if (user) {
        await supabase
          .from('stories')
          .update({
            sentences: updated.sentences,
            audio_url: updated.audioUrl ?? null,
            word_timings: updated.wordTimings ?? null,
          })
          .eq('id', updated.id)
          .eq('user_id', user.id)
          .then(({ error }) => {
            if (error) console.warn('ストーリー更新同期スキップ:', error.message);
          });
      }
    },
    [user]
  );


  const handleStoryDeleted = async (storyId: string) => {
    setStories((prev) => {
      const next = prev.filter((s) => s.id !== storyId);
      saveStories(next);
      return next;
    });

    if (user) {
      const { error } = await supabase
        .from('stories')
        .delete()
        .eq('id', storyId)
        .eq('user_id', user.id);
      if (error) {
        console.error('ストーリー削除エラー:', error);
      }
    }
  };

  const handleTalkRoundCreated = useCallback(
    async (newRound: TalkRound, replacedRoundId?: string) => {
      setTalkRounds((prev) => {
        const filtered = replacedRoundId
          ? prev.filter((r) => r.id !== replacedRoundId)
          : prev;
        const next = [...filtered, newRound];
        saveTalkRounds(next);
        return next;
      });

      if (user) {
        if (replacedRoundId) {
          await supabase
            .from('talk_rounds')
            .delete()
            .eq('id', replacedRoundId)
            .eq('user_id', user.id);
        }
        const { error } = await supabase.from('talk_rounds').upsert({
          id: newRound.id,
          user_id: user.id,
          question: newRound.question,
          selected_choice_idx: newRound.selectedChoiceIdx,
          created_at: newRound.createdAt,
        });
        if (error) {
          console.error('トーク作成保存エラー:', error);
        }
      }
    },
    [user]
  );

  const handleTalkRoundAnswered = useCallback(
    async (roundId: string, choiceIdx: number) => {
      setTalkRounds((prev) => {
        const next = prev.map((r) =>
          r.id === roundId ? { ...r, selectedChoiceIdx: choiceIdx } : r
        );
        saveTalkRounds(next);
        return next;
      });

      if (user) {
        const { error } = await supabase
          .from('talk_rounds')
          .update({ selected_choice_idx: choiceIdx })
          .eq('id', roundId)
          .eq('user_id', user.id);
        if (error) {
          console.error('トーク回答保存エラー:', error);
        }
      }
    },
    [user]
  );

  const handleRemoveUnansweredTalkRound = useCallback(
    async (roundId: string) => {
      setTalkRounds((prev) => {
        const next = prev.filter((r) => r.id !== roundId);
        saveTalkRounds(next);
        return next;
      });

      if (user) {
        await supabase
          .from('talk_rounds')
          .delete()
          .eq('id', roundId)
          .eq('user_id', user.id);
      }
    },
    [user]
  );

  const handleCardReviewed = async (
    updatedCard: Flashcard,
    rating: ReviewRating
  ) => {
    handleUpdateSingleCard(updatedCard);
    const newLog = logReview({
      cardId: updatedCard.id,
      deckId: updatedCard.deckId,
      rating,
    });
    setReviewLogs((prev) => [...prev, newLog]);

    if (user) {
      const { error: cardErr } = await supabase
        .from('cards')
        .update({ fsrs: updatedCard.fsrs })
        .eq('id', updatedCard.id)
        .eq('user_id', user.id);

      if (cardErr) {
        console.error('カード更新エラー:', cardErr);
      }

      const { error: logErr } = await supabase.from('review_logs').insert({
        id: newLog.id,
        card_id: newLog.cardId,
        deck_id: newLog.deckId,
        rating: newLog.rating,
        reviewed_at: newLog.reviewedAt,
        user_id: user.id,
      });

      if (logErr) {
        console.error('学習履歴保存エラー:', logErr);
      }
    }
  };

  const handleCreateSet = async (
    deckInfo: { name: string; description: string; existingDeckId?: string },
    rawCards: { term: string; definition: string }[],
    ttsProvider: TTSProvider,
    autoStudy = false,
    stayOnCurrentTab = false
  ) => {
    let targetDeckId = deckInfo.existingDeckId;

    if (!targetDeckId) {
      const newDeckId = `deck-${Date.now()}`;
      const newDeck: Deck = {
        id: newDeckId,
        name: deckInfo.name || '無題のセット',
        description: deckInfo.description,
        color: 'slate',
        icon: 'book',
        createdAt: new Date().toISOString(),
      };
      targetDeckId = newDeckId;
      const nextDecks = [...decks, newDeck];
      setDecks(nextDecks);
      saveDecks(nextDecks);

      if (user) {
        await supabase.from('decks').insert({
          id: newDeck.id,
          name: newDeck.name,
          description: newDeck.description,
          created_at: newDeck.createdAt,
          user_id: user.id,
        });
      }
    }

    const now = Date.now();
    const newCards: Flashcard[] = rawCards.map((c, idx) => ({
      id: `card-${now}-${idx}`,
      deckId: targetDeckId!,
      term: c.term,
      definition: c.definition,
      ttsProvider,
      fsrs: createNewFSRSCard(),
      createdAt: new Date(now + idx).toISOString(),
    }));

    const nextCards = [...cards, ...newCards];
    setCards(nextCards);
    saveCards(nextCards);

    if (user) {
      const rowsWithTts = newCards.map((c) => ({
        id: c.id,
        deck_id: c.deckId,
        term: c.term,
        definition: c.definition,
        tts_provider: c.ttsProvider,
        fsrs: c.fsrs,
        created_at: c.createdAt,
        user_id: user.id,
      }));
      const { error } = await supabase.from('cards').insert(rowsWithTts);
      if (error) {
        await supabase.from('cards').insert(
          newCards.map((c) => ({
            id: c.id,
            deck_id: c.deckId,
            term: c.term,
            definition: c.definition,
            fsrs: c.fsrs,
            created_at: c.createdAt,
            user_id: user.id,
          }))
        );
      }
    }

    if (stayOnCurrentTab) return;

    if (autoStudy) {
      handleSelectStudyTarget('fsrs', null);
    } else {
      handleTabChange('library');
    }
  };

  // AI辞書からワンタップで単語帳へ追加するハンドラ（画面遷移なし）
  const handleQuickAddFromDictionary = useCallback(
    (term: string, definition: string, deckId?: string) => {
      handleCreateSet(
        {
          name: 'AI辞書から追加',
          description: 'ストーリー・トークのAI辞書から登録した単語',
          existingDeckId: deckId,
        },
        [{ term, definition }],
        'web-speech',
        false,
        true
      );
    },
    [decks, cards, user]
  );

  const handleEditDeck = async (
    deckId: string,
    updates: {
      name: string;
      description: string;
      ttsProvider?: TTSProvider;
    }
  ) => {
    const nextDecks = decks.map((d) =>
      d.id === deckId
        ? { ...d, name: updates.name, description: updates.description }
        : d
    );
    setDecks(nextDecks);
    saveDecks(nextDecks);

    if (user) {
      await supabase
        .from('decks')
        .update({
          name: updates.name,
          description: updates.description,
        })
        .eq('id', deckId)
        .eq('user_id', user.id);
    }

    if (updates.ttsProvider) {
      const targetProvider = updates.ttsProvider;
      const targetCards = cards.filter(
        (c) => c.deckId === deckId && c.ttsProvider !== targetProvider
      );

      if (targetCards.length > 0) {
        const nextCards = cards.map((c) => {
          if (c.deckId !== deckId || c.ttsProvider === targetProvider) {
            return c;
          }
          return {
            ...c,
            ttsProvider: targetProvider,
            frontAudioUrl: undefined,
            backAudioUrl: undefined,
          };
        });
        setCards(nextCards);
        saveCards(nextCards);

        if (user) {
          const filesToRemove: string[] = [];
          targetCards.forEach((c) => {
            if (c.frontAudioUrl) {
              filesToRemove.push(`${user.id}/${c.id}_front.mp3`);
              filesToRemove.push(`${user.id}/${c.id}_front.wav`);
            }
            if (c.backAudioUrl) {
              filesToRemove.push(`${user.id}/${c.id}_back.mp3`);
              filesToRemove.push(`${user.id}/${c.id}_back.wav`);
            }
          });
          if (filesToRemove.length > 0) {
            await supabase.storage
              .from('card-audios')
              .remove(filesToRemove)
              .catch(() => {});
          }

          const targetIds = targetCards.map((c) => c.id);
          const { error } = await supabase
            .from('cards')
            .update({
              tts_provider: targetProvider,
              front_audio_url: null,
              back_audio_url: null,
            })
            .in('id', targetIds)
            .eq('user_id', user.id);

          if (error) {
            await supabase
              .from('cards')
              .update({
                front_audio_url: null,
                back_audio_url: null,
              })
              .in('id', targetIds)
              .eq('user_id', user.id);
          }
        }
      }
    }
  };

  const handleDeleteDeck = async (deckId: string) => {
    const nextDecks = decks.filter((d) => d.id !== deckId);
    const nextCards = cards.filter((c) => c.deckId !== deckId);
    setDecks(nextDecks);
    setCards(nextCards);
    saveDecks(nextDecks);
    saveCards(nextCards);

    if (selectedDeckId === deckId) {
      setSelectedDeckId(null);
      saveStudyTarget(studyMode, null);
    }

    if (user) {
      await supabase
        .from('decks')
        .delete()
        .eq('id', deckId)
        .eq('user_id', user.id);
      await supabase
        .from('cards')
        .delete()
        .eq('deck_id', deckId)
        .eq('user_id', user.id);
    }
  };

  const handleEditCard = async (
    cardId: string,
    updates: { term: string; definition: string; ttsProvider: TTSProvider }
  ) => {
    const target = cards.find((c) => c.id === cardId);
    if (!target) return;

    const frontChanged = target.term !== updates.term;
    const backChanged = target.definition !== updates.definition;
    const providerChanged = target.ttsProvider !== updates.ttsProvider;

    const resetFrontAudio = frontChanged || providerChanged;
    const resetBackAudio = backChanged || providerChanged;

    const updatedCard: Flashcard = {
      ...target,
      term: updates.term,
      definition: updates.definition,
      ttsProvider: updates.ttsProvider,
      frontAudioUrl: resetFrontAudio ? undefined : target.frontAudioUrl,
      backAudioUrl: resetBackAudio ? undefined : target.backAudioUrl,
    };

    const nextCards = cards.map((c) => (c.id === cardId ? updatedCard : c));
    setCards(nextCards);
    saveCards(nextCards);

    if (user) {
      const filesToRemove: string[] = [];
      if (resetFrontAudio && target.frontAudioUrl) {
        filesToRemove.push(`${user.id}/${cardId}_front.mp3`);
      }
      if (resetBackAudio && target.backAudioUrl) {
        filesToRemove.push(`${user.id}/${cardId}_back.mp3`);
      }
      if (filesToRemove.length > 0) {
        await supabase.storage
          .from('card-audios')
          .remove(filesToRemove)
          .catch(() => {});
      }

      const dbUpdates: Record<string, any> = {
        term: updates.term,
        definition: updates.definition,
        tts_provider: updates.ttsProvider,
      };
      if (resetFrontAudio) dbUpdates.front_audio_url = null;
      if (resetBackAudio) dbUpdates.back_audio_url = null;

      const { error } = await supabase
        .from('cards')
        .update(dbUpdates)
        .eq('id', cardId)
        .eq('user_id', user.id);

      if (error) {
        const { tts_provider: _omit, ...fallbackUpdates } = dbUpdates;
        await supabase
          .from('cards')
          .update(fallbackUpdates)
          .eq('id', cardId)
          .eq('user_id', user.id);
      }
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    const nextCards = cards.filter((c) => c.id !== cardId);
    setCards(nextCards);
    saveCards(nextCards);

    if (user) {
      await supabase
        .from('cards')
        .delete()
        .eq('id', cardId)
        .eq('user_id', user.id);
    }
  };

  const handleResetCard = async (cardId: string) => {
    const freshFSRS = createNewFSRSCard();
    const nextCards = cards.map((c) =>
      c.id === cardId ? { ...c, fsrs: freshFSRS } : c
    );
    setCards(nextCards);
    saveCards(nextCards);

    if (user) {
      await supabase
        .from('cards')
        .update({ fsrs: freshFSRS })
        .eq('id', cardId)
        .eq('user_id', user.id);
    }
  };

  const handleResetDeck = async (deckId: string) => {
    const nextCards = cards.map((c) =>
      c.deckId === deckId ? { ...c, fsrs: createNewFSRSCard() } : c
    );
    setCards(nextCards);
    saveCards(nextCards);

    if (user) {
      await supabase
        .from('cards')
        .update({ fsrs: createNewFSRSCard() })
        .eq('deck_id', deckId)
        .eq('user_id', user.id);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex font-sans selection:bg-blue-600 selection:text-white">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        currentTab={currentTab}
        onTabChange={handleTabChange}
        dueCount={dailyDueCards.length}
        totalDecks={decks.length}
        cards={cards}
        decks={decks}
        onSelectHistoryCard={handleSelectHistoryCard}
        user={user}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {currentTab === 'study' ? (
          <FlashcardStudy
            cards={activeStudyCards}
            allCards={cards}
            decks={decks}
            deck={activeDeck}
            studyMode={studyMode}
            selectedDeckId={selectedDeckId}
            settings={settings}
            onCardReviewed={handleCardReviewed}
            onCardUpdated={handleUpdateSingleCard}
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
            initialStoryId={activeStoryId}
            onStoryUpdated={handleStoryUpdated}
            onStoryDeleted={handleStoryDeleted}
            onAddWordToDeck={handleQuickAddFromDictionary}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onNavigateToCreateStory={() => {
              setAddInitialSubTab('story');
              setCurrentTab('add');
            }}
          />
        ) : currentTab === 'talk' ? (
          <TalkTab
            cards={cards}
            decks={decks}
            rounds={talkRounds}
            settings={settings}
            onRoundCreated={handleTalkRoundCreated}
            onRoundAnswered={handleTalkRoundAnswered}
            onRemoveUnansweredRound={handleRemoveUnansweredTalkRound}
            onAddWordToDeck={handleQuickAddFromDictionary}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onNavigateToSettings={() => setCurrentTab('settings')}
            onNavigateToAdd={() => {
              setAddInitialSubTab('flashcard');
              setCurrentTab('add');
            }}
          />
        ) : currentTab === 'calendar' ? (
          <div className="h-[100dvh] flex flex-col bg-slate-50 overflow-hidden">
            <CalendarTab
              cards={cards}
              reviewLogs={reviewLogs}
              usageStats={getStoredSettings().usageStats}
              onOpenSidebar={() => setIsSidebarOpen(true)}
            />
          </div>
        ) : (
          <>
            <header className="md:hidden sticky top-0 z-30 bg-slate-50/90 backdrop-blur-md px-4 py-2.5 flex items-center space-x-2">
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

            <main className="flex-1 max-w-2xl mx-auto w-full px-4 pt-2 md:pt-6">
              {currentTab === 'library' && (
                <LibraryTab
                  decks={decks}
                  cards={cards}
                  stories={stories}
                  settings={settings}
                  initialDeckId={libraryJumpTarget.deckId}
                  initialSearchQuery={libraryJumpTarget.query}
                  onStartStudy={(deckId) =>
                    handleSelectStudyTarget('normal', deckId)
                  }
                  onCardUpdated={handleUpdateSingleCard}
                  onEditDeck={handleEditDeck}
                  onEditCard={handleEditCard}
                  onAddCardToDeck={() => {
                    setAddInitialSubTab('flashcard');
                    setCurrentTab('add');
                  }}
                  onAddWordToDeck={handleQuickAddFromDictionary}
                  onDeleteDeck={handleDeleteDeck}
                  onDeleteCard={handleDeleteCard}
                  onResetCard={handleResetCard}
                  onResetDeck={handleResetDeck}
                  onOpenStory={(storyId) => {
                    setActiveStoryId(storyId);
                    setCurrentTab('story');
                  }}
                  onDeleteStory={handleStoryDeleted}
                />
              )}

              {currentTab === 'add' && (
                <AddModal
                  key={addInitialSubTab}
                  decks={decks}
                  cards={cards}
                  settings={settings}
                  initialSubTab={addInitialSubTab}
                  onCreateSet={handleCreateSet}
                  onStoryCreated={handleStoryCreated}
                  onUpdateSettings={handleUpdateSettings}
                  onNavigateToSettings={() => setCurrentTab('settings')}
                />
              )}

              {currentTab === 'settings' && (
                <SettingsTab
                  settings={settings}
                  cards={cards}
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

export default App;
