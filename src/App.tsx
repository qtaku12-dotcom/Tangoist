import React, { useState, useEffect, useCallback, useMemo } from 'react';
import type { User } from '@supabase/supabase-js';
import { Menu } from 'lucide-react';
import { supabase } from './services/supabase';
import type {
  Deck,
  Flashcard,
  AppSettings,
  TabType,
  ReviewRating,
  StudyModeType,
  ReviewHistory,
  CustomStudySession,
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
import { clearActiveDueNotifications } from './services/pushService';

const TAB_TITLES: Record<Exclude<TabType, 'study' | 'story'>, string> = {
  add: '新しい学習セットを作成',
  library: 'ライブラリー',
  calendar: 'スケジュール',
  settings: '設定',
};

// Supabaseの1,000件制限を回避してカードを全件取得するヘルパー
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

// Supabaseの1,000件制限を回避して学習履歴を全件取得するヘルパー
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

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [decks, setDecks] = useState<Deck[]>(getStoredDecks());
  const [cards, setCards] = useState<Flashcard[]>(getStoredCards());
  const [stories, setStories] = useState<GeneratedStory[]>(getStoredStories());
  const [reviewLogs, setReviewLogs] = useState<ReviewHistory[]>(getReviewLogs());
  const [settings, setSettings] = useState<AppSettings>(getStoredSettings());
  const [currentTab, setCurrentTab] = useState<TabType>('study');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // 学習モード（'fsrs' | 'normal'）と対象フォルダ（null = すべての単語帳）をローカルストレージから復元
  const [studyMode, setStudyMode] = useState<StudyModeType>(
    () => getStoredStudyTarget().studyMode
  );
  const [selectedDeckId, setSelectedDeckId] = useState<string | null>(
    () => getStoredStudyTarget().selectedDeckId
  );

  // カスタム特訓セッション
  const [customSession, setCustomSession] = useState<CustomStudySession | null>(
    null
  );

  // サイドバーの履歴からライブラリ内の対象単語へジャンプするための状態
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
      ]);

      // 1. フォルダの反映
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

      // 2. カードの反映
      if (cardsRes.status === 'fulfilled' && cardsRes.value) {
        const mappedCards = cardsRes.value.map(mapDBToCard);
        setCards(mappedCards);
        saveCards(mappedCards);
      } else if (cardsRes.status === 'rejected') {
        console.error('カード取得エラー:', cardsRes.reason);
      }

      // 3. 学習設定の反映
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

      // 4. 学習履歴の反映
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

      // 5. ストーリーの反映
      if (
        storiesRes.status === 'fulfilled' &&
        !storiesRes.value.error &&
        storiesRes.value.data
      ) {
        const mappedStories = storiesRes.value.data.map(mapDBToStory);
        setStories(mappedStories);
        saveStories(mappedStories);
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

// 1. 通知タップ時に瞬時にFSRSフラッシュカード画面へ移動する
useEffect(() => {
  const switchToFsrsStudy = () => {
    setCustomSession(null);
    setStudyMode('fsrs');
    setSelectedDeckId(null);
    saveStudyTarget('fsrs', null);
    setCurrentTab('study');
  };

  // アプリが閉じた状態から通知タップで起動した場合 (?study=fsrs)
  const params = new URLSearchParams(window.location.search);
  if (params.get('study') === 'fsrs') {
    switchToFsrsStudy();
    window.history.replaceState({}, '', window.location.pathname);
  }

  // バックグラウンド起動中に通知タップされた場合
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

  // サイドバーのバッジ表示用（FSRS復習の全件数）
  const dailyDueCards = useMemo(() => {
    const todayNewCount = getTodayNewCardsCount(cards, reviewLogs);
    return getFSRSDueCards(cards, settings.newCardsPerDay, todayNewCount)
      .dueCards;
  }, [cards, reviewLogs, settings.newCardsPerDay]);

  // 2. 復習待ちが0枚になったらスマホの通知欄に残っている通知も自動で消す
useEffect(() => {
  if (dailyDueCards.length === 0) {
    clearActiveDueNotifications();
  }
}, [dailyDueCards.length]);

  // 2. 復習待ちが0枚になったらスマホの通知欄に残っている通知も自動で消す
  useEffect(() => {
    if (dailyDueCards.length === 0) {
      clearActiveDueNotifications();
    }
  }, [dailyDueCards.length]);

  // 3. アプリアイコンから直接開いた（またはフォアグラウンドに戻った）ときにも通知バーとバッジを消す
  useEffect(() => {
    const clearOnOpen = () => {
      clearActiveDueNotifications();
      if ('clearAppBadge' in navigator) {
        (navigator as any).clearAppBadge().catch(() => {});
      }
    };

    clearOnOpen();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        clearOnOpen();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);


  // 学習画面に渡す現在のカード配列
  const activeStudyCards = useMemo(() => {
    if (customSession) {
      return customSession.cards;
    }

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
    customSession,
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
    setSettings(newSettings);
    saveSettings(newSettings);

    if (user) {
      const { error } = await supabase.from('user_settings').upsert({
        user_id: user.id,
        settings: extractCloudSettings(newSettings),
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

  // サイドバーのタブ切替ハンドラ
  const handleTabChange = (tab: TabType) => {
    if (tab === 'library') {
      setLibraryJumpTarget({ deckId: null, query: '' });
    }
    if (tab === 'study') {
      setCustomSession(null);
    }
    setCurrentTab(tab);
  };

  // サイドバーの履歴単語タップ時のジャンプハンドラ
  const handleSelectHistoryCard = (card: Flashcard) => {
    setLibraryJumpTarget({ deckId: card.deckId, query: card.term });
    setCurrentTab('library');
  };

  // モード・対象フォルダ切替ハンドラ
  const handleSelectStudyTarget = (
    mode: StudyModeType,
    deckId: string | null
  ) => {
    setCustomSession(null);
    setStudyMode(mode);
    setSelectedDeckId(deckId);
    saveStudyTarget(mode, deckId);
    setCurrentTab('study');
  };

  // ストーリー作成・更新・削除ハンドラ
  const handleStoryCreated = async (newStory: GeneratedStory) => {
    setStories((prev) => {
      const next = [newStory, ...prev];
      saveStories(next);
      return next;
    });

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
        audio_url: newStory.audioUrl ?? null,
        created_at: newStory.createdAt,
      });
      if (error) {
        console.error('ストーリー保存エラー:', error);
      }
    }
  };

  const handleStoryUpdated = useCallback((updated: GeneratedStory) => {
    setStories((prev) => {
      const next = prev.map((s) => (s.id === updated.id ? updated : s));
      saveStories(next);
      return next;
    });
  }, []);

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
    autoStudy = false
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
      fsrs: createNewFSRSCard(),
      createdAt: new Date(now + idx).toISOString(),
    }));

    const nextCards = [...cards, ...newCards];
    setCards(nextCards);
    saveCards(nextCards);

    if (user) {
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

    if (autoStudy) {
      handleSelectStudyTarget('fsrs', null);
    } else {
      handleTabChange('library');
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
            customSession={customSession}
            settings={settings}
            onCardReviewed={handleCardReviewed}
            onCardUpdated={handleUpdateSingleCard}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onSelectTarget={handleSelectStudyTarget}
            onExitCustomSession={() => {
              setCustomSession(null);
            }}
            onNavigateToAdd={() => setCurrentTab('add')}
          />
        ) : currentTab === 'story' ? (
          <StoryTab
            decks={decks}
            cards={cards}
            stories={stories}
            settings={settings}
            onStoryCreated={handleStoryCreated}
            onStoryUpdated={handleStoryUpdated}
            onStoryDeleted={handleStoryDeleted}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onNavigateToSettings={() => setCurrentTab('settings')}
          />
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
                  settings={settings}
                  initialDeckId={libraryJumpTarget.deckId}
                  initialSearchQuery={libraryJumpTarget.query}
                  onStartStudy={(deckId) =>
                    handleSelectStudyTarget('normal', deckId)
                  }
                  onCardUpdated={handleUpdateSingleCard}
                  onAddCardToDeck={() => setCurrentTab('add')}
                  onDeleteDeck={handleDeleteDeck}
                  onDeleteCard={handleDeleteCard}
                  onResetCard={handleResetCard}
                  onResetDeck={handleResetDeck}
                />
              )}

              {currentTab === 'add' && (
                <AddModal
                  decks={decks}
                  settings={settings}
                  onCreateSet={handleCreateSet}
                  onUpdateSettings={handleUpdateSettings}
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
              {currentTab === 'calendar' && (
                <CalendarTab cards={cards} reviewLogs={reviewLogs} />
              )}
            </main>
          </>
        )}
      </div>
    </div>
  );
}

export default App;
