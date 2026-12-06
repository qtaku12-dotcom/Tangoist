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
import { createNewFSRSCard, getFSRSDueCards } from './services/fsrsService';
import { Sidebar } from './components/Sidebar';
import { FlashcardStudy } from './components/FlashcardStudy';
import { StoryTab } from './components/StoryTab';
import { LibraryTab } from './components/LibraryTab';
import { AddModal } from './components/AddModal';
import { SettingsTab } from './components/SettingsTab';
import { CalendarTab } from './components/CalendarTab';
import { WritingTab } from './components/WritingTab';
import { clearActiveDueNotifications, syncAppBadge } from './services/pushService';

const TAB_TITLES: Record<
  Exclude<TabType, 'study' | 'story' | 'writing' | 'calendar'>,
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

function getTodayDateKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(d.getDate()).padStart(2, '0')}`;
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
      setStudyMode('fsrs');
      setStudyDeckId(null);
      saveStudyTarget('fsrs', null);
      setCurrentTab('study');
      window.history.replaceState({}, '', window.location.pathname);
    }

    const handleSWMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_FSRS_STUDY') {
        setStudyMode('fsrs');
        setStudyDeckId(null);
        saveStudyTarget('fsrs', null);
        setCurrentTab('study');
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSWMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', handleSWMessage);
    };
  }, []);

  // クラウドデータ同期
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

      if (cloudDecks.length === 0 && cloudCards.length === 0) {
        const localDecks = getStoredDecks();
        const localCards = getStoredCards();
        const localLogs = getReviewLogs();
        const localStories = getStoredStories();

        if (localDecks.length > 0) {
          await supabase.from('decks').upsert(
            localDecks.map((d) => ({
              id: d.id,
              user_id: currentUser.id,
              name: d.name,
              description: d.description,
              color: d.color,
              icon: d.icon,
              created_at: d.createdAt,
            }))
          );
        }
        if (localCards.length > 0) {
          await supabase.from('cards').upsert(
            localCards.map((c) => ({
              id: c.id,
              user_id: currentUser.id,
              deck_id: c.deckId,
              term: c.term,
              definition: c.definition,
              tts_provider: c.ttsProvider,
              front_audio_url: c.frontAudioUrl ?? null,
              back_audio_url: c.backAudioUrl ?? null,
              fsrs: c.fsrs,
              created_at: c.createdAt,
            }))
          );
        }
        if (localLogs.length > 0) {
          await supabase.from('review_logs').upsert(
            localLogs.map((l) => ({
              id: l.id,
              user_id: currentUser.id,
              card_id: l.cardId,
              deck_id: l.deckId,
              rating: l.rating,
              reviewed_at: l.reviewedAt,
            }))
          );
        }
        if (localStories.length > 0) {
          await supabase.from('stories').upsert(
            localStories.map((s) => ({
              id: s.id,
              user_id: currentUser.id,
              title_en: s.titleEn,
              title_ja: s.titleJa,
              sentences: s.sentences,
              used_terms: s.usedTerms,
              model: s.model,
              length: s.length,
              tts_provider: s.ttsProvider,
              audio_url: s.audioUrl ?? null,
              word_timings: s.wordTimings ?? null,
              created_at: s.createdAt,
            }))
          );
        }
      } else {
        setDecks(cloudDecks);
        saveDecks(cloudDecks);
        setCards(cloudCards);
        saveCards(cloudCards);
        setReviewLogs(cloudLogs);
        saveReviewLogs(cloudLogs);
        setStories(cloudStories);
        saveStories(cloudStories);
      }
    } catch (err) {
      console.error('クラウド同期エラー:', err);
    }
  }, []);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      const u = session?.user ?? null;
      setUser(u);
      if (u) syncFromCloud(u);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const u = session?.user ?? null;
      setUser(u);
      if (u) {
        syncFromCloud(u);
      }
    });

    return () => subscription.unsubscribe();
  }, [syncFromCloud]);

  const handleUpdateSettings = useCallback(
    async (newSettings: AppSettings) => {
      setSettings(newSettings);
      saveSettings(newSettings);

      if (user) {
        const cloudPayload = extractCloudSettings(newSettings);
        const { error } = await supabase.from('user_settings').upsert({
          user_id: user.id,
          settings: cloudPayload,
          updated_at: new Date().toISOString(),
        });
        if (error) {
          console.error('設定のクラウド保存失敗:', error);
        }
      }
    },
    [user]
  );

  // ==========================================
  // フラッシュカード関連ハンドラ
  // ==========================================
  const handleCreateSet = async (
    deckInfo: { name: string; description: string; existingDeckId?: string },
    newCardItems: { term: string; definition: string }[],
    ttsProvider: TTSProvider,
    autoStudy = false
  ) => {
    let targetDeckId = deckInfo.existingDeckId;
    const nowIso = new Date().toISOString();

    if (!targetDeckId) {
      const newDeck: Deck = {
        id: `deck-${Date.now()}`,
        name: deckInfo.name,
        description: deckInfo.description,
        color: '#2563eb',
        icon: '📚',
        createdAt: nowIso,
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

    const createdCards: Flashcard[] = newCardItems.map((item, idx) => ({
      id: `card-${Date.now()}-${idx}`,
      deckId: targetDeckId!,
      term: item.term,
      definition: item.definition,
      ttsProvider,
      fsrs: createNewFSRSCard(),
      createdAt: new Date(Date.now() + idx).toISOString(),
    }));

    const updatedCards = [...cards, ...createdCards];
    setCards(updatedCards);
    saveCards(updatedCards);

    if (user) {
      await supabase.from('cards').insert(
        createdCards.map((c) => ({
          id: c.id,
          user_id: user.id,
          deck_id: c.deckId,
          term: c.term,
          definition: c.definition,
          tts_provider: c.ttsProvider,
          front_audio_url: null,
          back_audio_url: null,
          fsrs: c.fsrs,
          created_at: c.createdAt,
        }))
      );
    }

    if (autoStudy && targetDeckId) {
      setStudyMode('fsrs');
      setStudyDeckId(targetDeckId);
      saveStudyTarget('fsrs', targetDeckId);
      setCurrentTab('study');
    } else {
      setLibraryFilter({ deckId: null, query: '' });
      setCurrentTab('library');
    }
  };

  // AI辞書から単語帳へ1枚追加するハンドラ
  const handleAddWordToDeck = useCallback(
    async (term: string, definition: string, targetDeckId?: string) => {
      const nowIso = new Date().toISOString();
      let deckIdToUse = targetDeckId;

      if (!deckIdToUse) {
        const existingDictDeck = decks.find(
          (d) => d.name === 'AI辞書から追加'
        );
        if (existingDictDeck) {
          deckIdToUse = existingDictDeck.id;
        } else {
          const newDeck: Deck = {
            id: `deck-${Date.now()}`,
            name: 'AI辞書から追加',
            description: 'ストーリーや単語帳の辞書から登録した単語',
            color: '#2563eb',
            icon: '📖',
            createdAt: nowIso,
          };
          const updatedDecks = [newDeck, ...decks];
          setDecks(updatedDecks);
          saveDecks(updatedDecks);
          deckIdToUse = newDeck.id;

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
        deckId: deckIdToUse,
        term: term.trim(),
        definition: definition.trim(),
        ttsProvider: 'web-speech',
        fsrs: createNewFSRSCard(),
        createdAt: nowIso,
      };

      const updatedCards = [...cards, newCard];
      setCards(updatedCards);
      saveCards(updatedCards);

      if (user) {
        await supabase.from('cards').insert({
          id: newCard.id,
          user_id: user.id,
          deck_id: newCard.deckId,
          term: newCard.term,
          definition: newCard.definition,
          tts_provider: newCard.ttsProvider,
          front_audio_url: null,
          back_audio_url: null,
          fsrs: newCard.fsrs,
          created_at: newCard.createdAt,
        });
      }
    },
    [decks, cards, user]
  );

  const handleEditDeck = useCallback(
    async (
      deckId: string,
      updates: {
        name: string;
        description: string;
        ttsProvider?: TTSProvider;
      }
    ) => {
      const updatedDecks = decks.map((d) =>
        d.id === deckId
          ? {
              ...d,
              name: updates.name,
              description: updates.description,
            }
          : d
      );
      setDecks(updatedDecks);
      saveDecks(updatedDecks);

      if (user) {
        const { error } = await supabase
          .from('decks')
          .update({
            name: updates.name,
            description: updates.description,
          })
          .eq('id', deckId)
          .eq('user_id', user.id);

        if (error) {
          console.error('デッキ更新エラー:', error);
        }
      }
    },
    [decks, user]
  );

  const handleCardReviewed = useCallback(
    async (updatedCard: Flashcard, rating: ReviewRating) => {
      setCards((prev) => {
        const next = prev.map((c) => (c.id === updatedCard.id ? updatedCard : c));
        saveCards(next);
        return next;
      });

      const entry = logReview({
        cardId: updatedCard.id,
        deckId: updatedCard.deckId,
        rating,
      });
      setReviewLogs((prev) => [...prev, entry]);

      if (user) {
        await Promise.all([
          supabase
            .from('cards')
            .update({ fsrs: updatedCard.fsrs })
            .eq('id', updatedCard.id),
          supabase.from('review_logs').insert({
            id: entry.id,
            user_id: user.id,
            card_id: entry.cardId,
            deck_id: entry.deckId,
            rating: entry.rating,
            reviewed_at: entry.reviewedAt,
          }),
        ]);
      }
    },
    [user]
  );

  const handleCardUpdated = useCallback(
    async (updatedCard: Flashcard) => {
      setCards((prev) => {
        const next = prev.map((c) => (c.id === updatedCard.id ? updatedCard : c));
        saveCards(next);
        return next;
      });

      if (user) {
        await supabase
          .from('cards')
          .update({
            front_audio_url: updatedCard.frontAudioUrl ?? null,
            back_audio_url: updatedCard.backAudioUrl ?? null,
          })
          .eq('id', updatedCard.id);
      }
    },
    [user]
  );

  const handleEditCard = useCallback(
    async (
      cardId: string,
      updates: { term: string; definition: string; ttsProvider: TTSProvider }
    ) => {
      const target = cards.find((c) => c.id === cardId);
      if (!target) return;

      const updatedCard: Flashcard = {
        ...target,
        term: updates.term,
        definition: updates.definition,
        ttsProvider: updates.ttsProvider,
        frontAudioUrl: undefined,
        backAudioUrl: undefined,
      };

      setCards((prev) => {
        const next = prev.map((c) => (c.id === cardId ? updatedCard : c));
        saveCards(next);
        return next;
      });

      if (user) {
        await supabase
          .from('cards')
          .update({
            term: updatedCard.term,
            definition: updatedCard.definition,
            tts_provider: updatedCard.ttsProvider,
            front_audio_url: null,
            back_audio_url: null,
          })
          .eq('id', cardId);
      }
    },
    [cards, user]
  );

  const handleDeleteDeck = async (deckId: string) => {
    const remainingDecks = decks.filter((d) => d.id !== deckId);
    const remainingCards = cards.filter((c) => c.deckId !== deckId);
    setDecks(remainingDecks);
    saveDecks(remainingDecks);
    setCards(remainingCards);
    saveCards(remainingCards);

    if (studyDeckId === deckId) {
      setStudyDeckId(null);
      saveStudyTarget(studyMode, null);
    }

    if (user) {
      await supabase.from('decks').delete().eq('id', deckId);
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    const remainingCards = cards.filter((c) => c.id !== cardId);
    setCards(remainingCards);
    saveCards(remainingCards);

    if (user) {
      await supabase.from('cards').delete().eq('id', cardId);
    }
  };

  const handleResetCard = async (cardId: string) => {
    const freshFsrs = createNewFSRSCard();
    const updated = cards.map((c) =>
      c.id === cardId ? { ...c, fsrs: freshFsrs } : c
    );
    setCards(updated);
    saveCards(updated);

    if (user) {
      await supabase
        .from('cards')
        .update({ fsrs: freshFsrs })
        .eq('id', cardId);
    }
  };

  const handleResetDeck = async (deckId: string) => {
    const updated = cards.map((c) =>
      c.deckId === deckId ? { ...c, fsrs: createNewFSRSCard() } : c
    );
    setCards(updated);
    saveCards(updated);

    if (user) {
      const targetCards = updated.filter((c) => c.deckId === deckId);
      await Promise.all(
        targetCards.map((c) =>
          supabase.from('cards').update({ fsrs: c.fsrs }).eq('id', c.id)
        )
      );
    }
  };

  // ==========================================
  // ストーリー関連ハンドラ
  // ==========================================
  const handleStoryCreated = useCallback(
    async (newStory: GeneratedStory) => {
      setStories((prev) => {
        const next = [newStory, ...prev];
        saveStories(next);
        return next;
      });
      setSelectedStoryId(newStory.id);
      setCurrentTab('story');

      if (user) {
        const { error } = await supabase.from('stories').insert({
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
        });
        if (error) {
          console.error('ストーリーのクラウド保存エラー:', error);
        }
      }
    },
    [user]
  );

  const handleStoryUpdated = useCallback(
    async (updatedStory: GeneratedStory) => {
      setStories((prev) => {
        const next = prev.map((s) =>
          s.id === updatedStory.id ? updatedStory : s
        );
        saveStories(next);
        return next;
      });

      if (user) {
        const { error } = await supabase
          .from('stories')
          .update({
            sentences: updatedStory.sentences,
            audio_url: updatedStory.audioUrl ?? null,
            word_timings: updatedStory.wordTimings ?? null,
          })
          .eq('id', updatedStory.id)
          .eq('user_id', user.id);

        if (error) {
          console.error('ストーリーの更新エラー:', error);
        }
      }
    },
    [user]
  );

  const handleDeleteStory = useCallback(
    async (storyId: string) => {
      setStories((prev) => {
        const next = prev.filter((s) => s.id !== storyId);
        saveStories(next);
        return next;
      });
      if (selectedStoryId === storyId) {
        setSelectedStoryId(null);
      }

      if (user) {
        await supabase
          .from('stories')
          .delete()
          .eq('id', storyId)
          .eq('user_id', user.id);
      }
    },
    [user, selectedStoryId]
  );

  const handleSelectTarget = (mode: StudyModeType, deckId: string | null) => {
    setStudyMode(mode);
    setStudyDeckId(deckId);
    saveStudyTarget(mode, deckId);
  };

  const todayNewCount = useMemo(
    () => getTodayNewCardsCount(cards, reviewLogs),
    [cards, reviewLogs]
  );

  const totalDueCount = useMemo(() => {
    return getFSRSDueCards(cards, settings.newCardsPerDay, todayNewCount)
      .dueCards.length;
  }, [cards, settings.newCardsPerDay, todayNewCount]);

  // 復習待ち枚数が変わったらアプリアイコンのバッジを更新＆完了時は通知を消去
  useEffect(() => {
    syncAppBadge(totalDueCount);
    if (totalDueCount === 0) {
      clearActiveDueNotifications();
    }
  }, [totalDueCount]);

  // アプリを前面で開いた時にスマホ通知バーから残っている通知を即座に消去
  useEffect(() => {
    clearActiveDueNotifications();

    const handleVisible = () => {
      if (document.visibilityState === 'visible') {
        clearActiveDueNotifications();
      }
    };
    document.addEventListener('visibilitychange', handleVisible);
    window.addEventListener('focus', handleVisible);

    return () => {
      document.removeEventListener('visibilitychange', handleVisible);
      window.removeEventListener('focus', handleVisible);
    };
  }, []);

  const currentStudyDeck = studyDeckId
    ? decks.find((d) => d.id === studyDeckId)
    : undefined;

  const targetStudyCards = useMemo(() => {
    const filteredByDeck = studyDeckId
      ? cards.filter((c) => c.deckId === studyDeckId)
      : cards;

    if (studyMode === 'normal') {
      return filteredByDeck;
    }

    return getFSRSDueCards(
      filteredByDeck,
      settings.newCardsPerDay,
      todayNewCount
    ).dueCards;
  }, [cards, studyDeckId, studyMode, settings.newCardsPerDay, todayNewCount]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col md:flex-row">
      <Sidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        currentTab={currentTab}
        onTabChange={(tab) => {
          if (tab === 'library') {
            setLibraryFilter({ deckId: null, query: '' });
          } else if (tab === 'add') {
            setAddInitialSubTab('flashcard');
          }
          setCurrentTab(tab);
        }}
        dueCount={totalDueCount}
        totalDecks={decks.length}
        cards={cards}
        decks={decks}
        user={user}
        onSelectHistoryCard={(card) => {
          setLibraryFilter({ deckId: card.deckId, query: card.term });
          setCurrentTab('library');
        }}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {currentTab === 'study' ? (
          <FlashcardStudy
            cards={targetStudyCards}
            allCards={cards}
            decks={decks}
            deck={currentStudyDeck}
            studyMode={studyMode}
            selectedDeckId={studyDeckId}
            settings={settings}
            onCardReviewed={handleCardReviewed}
            onCardUpdated={handleCardUpdated}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onSelectTarget={handleSelectTarget}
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
            onStoryUpdated={handleStoryUpdated}
            onStoryDeleted={handleDeleteStory}
            onAddWordToDeck={handleAddWordToDeck}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onNavigateToCreateStory={() => {
              setAddInitialSubTab('story');
              setCurrentTab('add');
            }}
          />
        ) : currentTab === 'writing' ? (
          <WritingTab
            cards={cards}
            decks={decks}
            settings={settings}
            onAddWordToDeck={handleAddWordToDeck}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onNavigateToSettings={() => setCurrentTab('settings')}
            onNavigateToAdd={() => {
              setAddInitialSubTab('flashcard');
              setCurrentTab('add');
            }}
          />
        ) : currentTab === 'calendar' ? (
          <CalendarTab
            cards={cards}
            reviewLogs={reviewLogs}
            usageStats={settings.usageStats}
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

            <main className="flex-1 max-w-3xl w-full mx-auto px-4 pt-3 md:pt-7 pb-10">
              {currentTab === 'library' && (
                <LibraryTab
                  decks={decks}
                  cards={cards}
                  stories={stories}
                  settings={settings}
                  initialDeckId={libraryFilter.deckId}
                  initialSearchQuery={libraryFilter.query}
                  onStartStudy={(deckId, isPractice) => {
                    const mode: StudyModeType = isPractice ? 'normal' : 'fsrs';
                    setStudyMode(mode);
                    setStudyDeckId(deckId);
                    saveStudyTarget(mode, deckId);
                    setCurrentTab('study');
                  }}
                  onAddCardToDeck={() => {
                    setAddInitialSubTab('flashcard');
                    setCurrentTab('add');
                  }}
                  onAddWordToDeck={handleAddWordToDeck}
                  onEditDeck={handleEditDeck}
                  onDeleteDeck={handleDeleteDeck}
                  onDeleteCard={handleDeleteCard}
                  onCardUpdated={handleCardUpdated}
                  onEditCard={handleEditCard}
                  onResetCard={handleResetCard}
                  onResetDeck={handleResetDeck}
                  onOpenStory={(storyId) => {
                    setSelectedStoryId(storyId);
                    setCurrentTab('story');
                  }}
                  onDeleteStory={handleDeleteStory}
                />
              )}

              {currentTab === 'add' && (
                <AddModal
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
