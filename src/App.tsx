import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import type { User } from '@supabase/supabase-js';
import { Menu } from 'lucide-react';
import { supabase } from './services/supabase';
import {
  fetchAllCards,
  fetchAllReviewLogs,
  upsertCardsToSupabase,
  upsertStoriesToSupabase,
} from './services/dbService';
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
  getInitialSettings,
  saveApiKeys,
  extractCloudSettings,
  mergeCloudSettings,
  createReviewLogEntry,
  mapDBToDeck,
  mapDBToCard,
  mapDBToReviewLog,
  getTodayNewCardsCount,
  mapDBToStory,
  mapDBToNotebook,
  type Notebook,
} from './services/storageService';
import {
  createNewFSRSCard,
  getFSRSDueCards,
  getTodayStoryTargetCards,
  getTodayReviewedCards,
} from './services/fsrsService';
import {
  generateStoryFromCards,
  loadStoryGenPrefs,
} from './services/storyService';
import { Sidebar } from './components/Sidebar';
import { FlashcardStudy } from './components/FlashcardStudy';
import { StoryTab } from './components/StoryTab';
import { AddModal } from './components/AddModal';
import { SettingsTab } from './components/SettingsTab';
import { clearActiveDueNotifications, syncAppBadge } from './services/pushService';

const TAB_TITLES: Record<
  Exclude<TabType, 'study' | 'story' | 'add'>,
  string
> = {
  settings: '設定',
};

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
  const [isInitializing, setIsInitializing] = useState(true);
  const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [decks, setDecks] = useState<Deck[]>([]);
  const [cards, setCards] = useState<Flashcard[]>([]);
  const [reviewLogs, setReviewLogs] = useState<ReviewHistory[]>([]);
  const [stories, setStories] = useState<GeneratedStory[]>([]);
  const [settings, setSettings] = useState<AppSettings>(() => getInitialSettings());

  const [currentTab, setCurrentTab] = useState<TabType>('study');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const [studyMode, setStudyMode] = useState<StudyModeType>('passive');
  const [studyDeckId, setStudyDeckId] = useState<string | null>(null);

  const [manageDeckId, setManageDeckId] = useState<string | null>(null);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [addInitialSubTab, setAddInitialSubTab] = useState<'flashcard' | 'story'>('flashcard');
  const [isGeneratingTodaysStory, setIsGeneratingTodaysStory] = useState(false);

  const userRef = useRef<User | null>(user);
  userRef.current = user;

  // アプリのオープン回数とアクティブ利用時間を自動計測（Supabaseへ保存）
  useEffect(() => {
    const recordOpen = () => {
      const key = getTodayDateKey();
      setSettings((prev) => {
        const currentStats = prev.usageStats || {};
        const todayStat = currentStats[key] || { opens: 0, seconds: 0 };
        return {
          ...prev,
          usageStats: {
            ...currentStats,
            [key]: {
              opens: todayStat.opens + 1,
              seconds: todayStat.seconds,
            },
          },
        };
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
      setCurrentTab('study');
      window.history.replaceState({}, '', window.location.pathname);
    }

    const handleSWMessage = (event: MessageEvent) => {
      if (event.data?.type === 'OPEN_FSRS_STUDY') {
        setStudyMode('passive');
        setStudyDeckId(null);
        setCurrentTab('study');
      }
    };
    navigator.serviceWorker?.addEventListener('message', handleSWMessage);
    return () => {
      navigator.serviceWorker?.removeEventListener('message', handleSWMessage);
    };
  }, []);

  // Supabase から全データを取得（Single Source of Truth）
  const loadFromSupabase = useCallback(async (currentUser: User) => {
    try {
      const [
        decksRes,
        allCardsRows,
        allLogsRows,
        settingsRes,
        storiesRes,
        notebooksRes,
      ] = await Promise.all([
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
        supabase
          .from('notebooks')
          .select('*')
          .order('created_at', { ascending: false }),
      ]);

      if (decksRes.error) throw decksRes.error;
      if (notebooksRes.error) {
        console.warn('notebooksテーブル取得スキップ:', notebooksRes.error.message);
      } else {
        setNotebooks((notebooksRes.data || []).map(mapDBToNotebook));
      }

      setDecks((decksRes.data || []).map(mapDBToDeck));
      setCards(allCardsRows.map(mapDBToCard));
      setReviewLogs(allLogsRows.map(mapDBToReviewLog));
      setStories((storiesRes.data || []).map(mapDBToStory));

      if (settingsRes.data?.settings) {
        setSettings(mergeCloudSettings(settingsRes.data.settings));
      } else {
        setSettings(getInitialSettings());
      }
    } catch (err) {
      console.error('Supabaseデータ取得エラー:', err);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const initAuthAndData = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const currentUser = session?.user ?? null;
        if (!isMounted) return;

        setUser(currentUser);
        if (currentUser) {
          await loadFromSupabase(currentUser);
        }
      } catch (err) {
        console.error('初期化エラー:', err);
      } finally {
        if (isMounted) {
          setIsInitializing(false);
        }
      }
    };

    initAuthAndData();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'INITIAL_SESSION') return;

      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) {
        loadFromSupabase(currentUser);
      } else {
        setNotebooks([]);
        setDecks([]);
        setCards([]);
        setReviewLogs([]);
        setStories([]);
        setSettings(getInitialSettings());
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [loadFromSupabase]);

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
    return getTodayReviewedCards(filtered, reviewLogs);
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
      setCurrentTab('study');
    },
    []
  );

  const handleUpdateSettings = async (newSettings: AppSettings) => {
    setSettings(newSettings);
    saveApiKeys(newSettings.geminiApiKey, newSettings.elevenlabsApiKey);

    if (user) {
      const { error } = await supabase.from('user_settings').upsert({
        user_id: user.id,
        settings: extractCloudSettings(newSettings),
        updated_at: new Date().toISOString(),
      });
      if (error) console.error('設定のクラウド保存エラー:', error);
    }
  };

  // ① ソース追加時：notebooks と cards(deck_id: null) だけ保存（decksは作らない）
  const handleSaveSources = async (
    notebookInfo: { id?: string; name: string },
    newCardItems: { id: string; term: string; definition: string }[],
    ttsProvider: TTSProvider = 'web-speech'
  ): Promise<string> => {
    let targetNotebookId = notebookInfo.id;

    if (!targetNotebookId) {
      const now = new Date().toISOString();
      targetNotebookId = crypto.randomUUID();
      const nbName = notebookInfo.name.trim() || '無題';

      const newNotebook: Notebook = {
        id: targetNotebookId,
        name: nbName,
        description: '',
        createdAt: now,
        updatedAt: now,
      };
      setNotebooks((prev) => [newNotebook, ...prev]);

      if (user) {
        const { error } = await supabase.from('notebooks').insert({
          id: targetNotebookId,
          user_id: user.id,
          name: nbName,
          description: '',
          created_at: now,
          updated_at: now,
        });
        if (error) console.error('ノートブック保存エラー:', error);
      }
    }

    const baseTime = Date.now();
    const createdCards: Flashcard[] = newCardItems.map((item, idx) => ({
      id: item.id,
      deckId: undefined,
      notebookId: targetNotebookId,
      term: item.term,
      definition: item.definition,
      ttsProvider,
      fsrs: createNewFSRSCard(),
      createdAt: new Date(baseTime + idx).toISOString(),
    }));

    setCards((prev) => [...prev, ...createdCards]);

    if (user) {
      await upsertCardsToSupabase(user.id, createdCards);
    }

    return targetNotebookId;
  };

  // ② ラボで「カードを生成する」を押したとき：ここで初めて decks を作成してカードを紐付け
  const handleCreateDeckFromNotebook = async (
    deckInfo: {
      name: string;
      description: string;
      existingDeckId?: string;
      notebookId: string;
    },
    cardIds: string[],
    ttsProvider: TTSProvider = 'web-speech',
    autoStudy = false
  ) => {
    let targetDeckId = deckInfo.existingDeckId;

    if (!targetDeckId) {
      const now = new Date().toISOString();
      targetDeckId = `deck-${Date.now()}`;
      const newDeck: Deck = {
        id: targetDeckId,
        name: deckInfo.name.trim() || '無題',
        description: deckInfo.description,
        color: '#2563eb',
        icon: 'BookOpen',
        createdAt: now,
        notebookId: deckInfo.notebookId,
      };
      setDecks((prev) => [newDeck, ...prev]);

      if (user) {
        const { error } = await supabase.from('decks').insert({
          id: targetDeckId,
          user_id: user.id,
          notebook_id: deckInfo.notebookId,
          name: newDeck.name,
          description: newDeck.description,
          color: newDeck.color,
          icon: newDeck.icon,
          created_at: now,
        });
        if (error) console.error('デッキ保存エラー:', error);
      }
    }

    // 選択されたカードの deckId を更新
    setCards((prev) =>
      prev.map((c) =>
        cardIds.includes(c.id)
          ? { ...c, deckId: targetDeckId, ttsProvider }
          : c
      )
    );

    if (user && cardIds.length > 0) {
      const { error } = await supabase
        .from('cards')
        .update({ deck_id: targetDeckId, tts_provider: ttsProvider })
        .in('id', cardIds)
        .eq('user_id', user.id);
      if (error) console.error('カードのデッキ紐付けエラー:', error);
    }

    if (autoStudy && targetDeckId) {
      handleSelectStudyTarget('passive', targetDeckId);
    }
  };

  // （互換用）既存の onCreateSet
  const handleCreateSet = async (
    deckInfo: {
      name: string;
      description: string;
      existingDeckId?: string;
      notebookName?: string;
    },
    newCardItems: { term: string; definition: string }[],
    ttsProvider: TTSProvider = 'web-speech',
    autoStudy = false
  ) => {
    let targetDeckId = deckInfo.existingDeckId;
    let targetNotebookId: string | undefined;

    if (!targetDeckId) {
      const now = new Date().toISOString();
      const notebookId = crypto.randomUUID();
      targetNotebookId = notebookId;
      const nbName = deckInfo.notebookName?.trim() || '無題';
      const deckName = deckInfo.name.trim() || '無題';

      const newNotebook: Notebook = {
        id: notebookId,
        name: nbName,
        description: '',
        createdAt: now,
        updatedAt: now,
      };
      setNotebooks((prev) => [newNotebook, ...prev]);

      if (user) {
        const { error: nbError } = await supabase.from('notebooks').insert({
          id: notebookId,
          user_id: user.id,
          name: newNotebook.name,
          description: newNotebook.description,
          created_at: now,
          updated_at: now,
        });
        if (nbError) console.error('ノートブック保存エラー:', nbError);
      }

      const newDeck: Deck = {
        id: `deck-${Date.now()}`,
        name: deckName,
        description: deckInfo.description,
        color: '#2563eb',
        icon: 'BookOpen',
        createdAt: now,
        notebookId,
      };
      setDecks((prev) => [newDeck, ...prev]);
      targetDeckId = newDeck.id;

      if (user) {
        const { error } = await supabase.from('decks').insert({
          id: newDeck.id,
          user_id: user.id,
          notebook_id: notebookId,
          name: newDeck.name,
          description: newDeck.description,
          color: newDeck.color,
          icon: newDeck.icon,
          created_at: newDeck.createdAt,
        });
        if (error) console.error('デッキ保存エラー:', error);
      }
    } else {
      targetNotebookId = decks.find((d) => d.id === targetDeckId)?.notebookId;
    }

    const baseTime = Date.now();
    const createdCards: Flashcard[] = newCardItems.map((item, idx) => ({
      id: `card-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      deckId: targetDeckId!,
      notebookId: targetNotebookId,
      term: item.term,
      definition: item.definition,
      ttsProvider,
      fsrs: createNewFSRSCard(),
      createdAt: new Date(baseTime + idx).toISOString(),
    }));

    setCards((prev) => [...prev, ...createdCards]);

    if (user) {
      await upsertCardsToSupabase(user.id, createdCards);
    }

    if (autoStudy && targetDeckId) {
      handleSelectStudyTarget('passive', targetDeckId);
    } else {
      setManageDeckId(targetDeckId ?? null);
      setCurrentTab('add');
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
        setDecks((prev) => [newDeck, ...prev]);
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

    setCards((prev) => [...prev, newCard]);

    if (user) {
      await upsertCardsToSupabase(user.id, [newCard]);
    }
  };

  // ストーリー新規作成・更新・削除（タイトル重複時は自動連番）
  const handleStoryCreated = async (
    newStory: GeneratedStory,
    autoOpen = true
  ) => {
    const uniqueTitleEn = resolveUniqueStoryTitle(newStory.titleEn, stories);
    const finalizedStory: GeneratedStory =
      uniqueTitleEn !== newStory.titleEn
        ? { ...newStory, titleEn: uniqueTitleEn }
        : newStory;

    setStories((prev) => [finalizedStory, ...prev]);

    if (autoOpen) {
      setSelectedStoryId(finalizedStory.id);
      setCurrentTab('story');
    }

    if (user) {
      await upsertStoriesToSupabase(user.id, [finalizedStory]);
    }
  };

  // Today's Story ワンタップ生成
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

      await handleStoryCreated(generated, true);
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
    setStories((prev) =>
      prev.map((s) => (s.id === updatedStory.id ? updatedStory : s))
    );

    if (user) {
      await upsertStoriesToSupabase(user.id, [updatedStory]);
    }
  };

  const handleStoryDeleted = async (storyId: string) => {
    setStories((prev) => {
      const updated = prev.filter((s) => s.id !== storyId);
      if (selectedStoryId === storyId) {
        setSelectedStoryId(updated[0]?.id ?? null);
      }
      return updated;
    });

    if (user) {
      await supabase
        .from('stories')
        .delete()
        .eq('id', storyId)
        .eq('user_id', user.id);
    }
  };

  // デッキ名のみを変更（ノートブック名とは連動しない）
  const handleEditDeck = async (
    deckId: string,
    updates: {
      name: string;
      description: string;
    }
  ) => {
    setDecks((prev) =>
      prev.map((d) =>
        d.id === deckId
          ? { ...d, name: updates.name, description: updates.description }
          : d
      )
    );

    if (user) {
      const { error } = await supabase
        .from('decks')
        .update({ name: updates.name, description: updates.description })
        .eq('id', deckId)
        .eq('user_id', user.id);
      if (error) console.error('デッキ更新エラー:', error);
    }
  };

  // ノートブック名のみを変更（デッキ名とは連動しない）
  const handleRenameNotebook = async (deckId: string, newName: string) => {
    const targetDeck = decks.find((d) => d.id === deckId);
    const notebookId = targetDeck?.notebookId;
    if (!notebookId) return;

    const now = new Date().toISOString();
    setNotebooks((prev) =>
      prev.map((nb) =>
        nb.id === notebookId ? { ...nb, name: newName, updatedAt: now } : nb
      )
    );

    if (user) {
      const { error } = await supabase
        .from('notebooks')
        .update({ name: newName, updated_at: now })
        .eq('id', notebookId)
        .eq('user_id', user.id);
      if (error) console.error('ノートブック名変更エラー:', error);
    }
  };

  // ノートブックを削除（紐付く decks / cards も同時に削除）
  const handleDeleteNotebook = async (notebookId: string) => {
    const linkedDeckIds = decks
      .filter((d) => d.notebookId === notebookId)
      .map((d) => d.id);

    setNotebooks((prev) => prev.filter((nb) => nb.id !== notebookId));
    setDecks((prev) => prev.filter((d) => d.notebookId !== notebookId));
    setCards((prev) =>
      prev.filter(
        (c) => c.notebookId !== notebookId && !linkedDeckIds.includes(c.deckId ?? '')
      )
    );

    if (studyDeckId && linkedDeckIds.includes(studyDeckId)) {
      setStudyDeckId(null);
    }

    if (user) {
      const { error } = await supabase
        .from('notebooks')
        .delete()
        .eq('id', notebookId)
        .eq('user_id', user.id);
      if (error) console.error('ノートブック削除エラー:', error);
    }
  };

  const handleDeleteDeck = async (deckId: string) => {
    const targetDeck = decks.find((d) => d.id === deckId);

    setDecks((prev) => prev.filter((d) => d.id !== deckId));
    setCards((prev) => prev.filter((c) => c.deckId !== deckId));

    if (targetDeck?.notebookId) {
      setNotebooks((prev) => prev.filter((nb) => nb.id !== targetDeck.notebookId));
    }

    if (studyDeckId === deckId) {
      setStudyDeckId(null);
    }

    if (user) {
      await supabase.from('decks').delete().eq('id', deckId).eq('user_id', user.id);
      if (targetDeck?.notebookId) {
        await supabase
          .from('notebooks')
          .delete()
          .eq('id', targetDeck.notebookId)
          .eq('user_id', user.id);
      }
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    setCards((prev) => prev.filter((c) => c.id !== cardId));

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

    setCards((prev) => prev.map((c) => (c.id === cardId ? updatedCard : c)));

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
    setCards((prev) =>
      prev.map((c) => (c.id === updatedCard.id ? updatedCard : c))
    );

    const newLog = createReviewLogEntry({
      cardId: updatedCard.id,
      deckId: updatedCard.deckId ?? '',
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
    setCards((prev) =>
      prev.map((c) => (c.id === updatedCard.id ? updatedCard : c))
    );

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
    setManageDeckId(card.deckId ?? null);
    setAddInitialSubTab('flashcard');
    setCurrentTab('add');
  };

  const handleTabChange = (tab: TabType) => {
    if (tab === 'add') {
      setManageDeckId(null);
      setAddInitialSubTab('flashcard');
    }
    setCurrentTab(tab);
  };

  if (isInitializing) {
    return (
      <div className="h-[100dvh] flex flex-col justify-between bg-slate-50 select-none overflow-hidden">
        {/* ヘッダー部分の枠 */}
        <div className="px-4 pt-3 pb-1 max-w-2xl mx-auto w-full flex-shrink-0">
          <div className="flex items-center space-x-2">
            <div className="h-8 w-36 bg-slate-200/80 rounded-xl animate-pulse" />
          </div>
          <div className="mt-4 max-w-xl mx-auto w-full">
            <div className="w-full bg-slate-200/80 h-3.5 sm:h-3 rounded-full animate-pulse" />
          </div>
        </div>

        {/* カード部分の枠 */}
        <div className="flex-1 flex items-center justify-center px-4 pb-4 pt-2 max-w-xl mx-auto w-full">
          <div className="w-full h-full max-h-[720px] bg-white border-2 border-slate-200/80 rounded-3xl p-8 flex flex-col items-center justify-center shadow-sm">
            <div className="h-10 w-48 bg-slate-200/80 rounded-2xl animate-pulse mb-8" />
            <div className="h-12 w-12 bg-slate-100 rounded-full animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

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
            reviewLogs={reviewLogs}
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
        ) : currentTab === 'add' ? (
          <AddModal
            notebooks={notebooks}
            decks={decks}
            cards={cards}
            stories={stories}
            settings={settings}
            defaultDeckId={manageDeckId ?? undefined}
            initialSubTab={addInitialSubTab}
            onSaveSources={handleSaveSources}
            onCreateDeckFromNotebook={handleCreateDeckFromNotebook}
            onCreateSet={handleCreateSet}
            onStoryCreated={handleStoryCreated}
            onUpdateSettings={handleUpdateSettings}
            onRenameDeck={(deckId, newName) =>
              handleRenameNotebook(deckId, newName)
            }
            onDeleteNotebook={handleDeleteNotebook}
            onDeleteDeck={handleDeleteDeck}
            onEditCard={handleEditCard}
            onDeleteCard={handleDeleteCard}
            onOpenSidebar={() => setIsSidebarOpen(true)}
            onNavigateToSettings={() => setCurrentTab('settings')}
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
