import React, { useState, useEffect, useCallback } from 'react';
import type { User } from '@supabase/supabase-js';
import { Plus } from 'lucide-react';
import { supabase } from './services/supabase';
import type { Deck, Flashcard, AppSettings, TabType, ReviewRating } from './types';
import {
  getStoredDecks,
  saveDecks,
  getStoredCards,
  saveCards,
  getStoredSettings,
  saveSettings,
  logReview,
  mapDBToDeck,
  mapDBToCard,
  getTodayNewCardsCount,
} from './services/storageService';
import { isCardDue, createNewFSRSCard, getFSRSDueCards} from './services/fsrsService';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { HomeTab } from './components/HomeTab';
import { LibraryTab } from './components/LibraryTab';
import { AddModal } from './components/AddModal';
import { SettingsTab } from './components/SettingsTab';
import { FlashcardStudy } from './components/FlashcardStudy';

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [decks, setDecks] = useState<Deck[]>(getStoredDecks());
  const [cards, setCards] = useState<Flashcard[]>(getStoredCards());
  const [settings, setSettings] = useState<AppSettings>(getStoredSettings());
  const [currentTab, setCurrentTab] = useState<TabType>('home');
  const [activeStudyCards, setActiveStudyCards] = useState<Flashcard[] | null>(null);
  const [activeStudyDeck, setActiveStudyDeck] = useState<Deck | undefined>(undefined);
  const [isPracticeMode, setIsPracticeMode] = useState(false);

  // クラウドからユーザー自身のデータを取得
  const syncWithCloud = useCallback(async () => {
    try {
      const [{ data: dbDecks, error: decksErr }, { data: dbCards, error: cardsErr }] =
        await Promise.all([
          supabase.from('decks').select('*'),
          supabase.from('cards').select('*'),
        ]);

      if (decksErr || cardsErr) throw decksErr || cardsErr;

      if (dbDecks && dbDecks.length > 0) {
        const mappedDecks = dbDecks.map(mapDBToDeck);
        setDecks(mappedDecks);
        saveDecks(mappedDecks);
      }
      if (dbCards && dbCards.length > 0) {
        const mappedCards = dbCards.map(mapDBToCard);
        setCards(mappedCards);
        saveCards(mappedCards);
      }
    } catch (e) {
      console.error('クラウド同期エラー:', e);
    }
  }, []);

  // 認証状態の監視
  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user ?? null);
      if (session?.user) {
        syncWithCloud();
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) {
        syncWithCloud();
      }
    });

    return () => subscription.unsubscribe();
  }, [syncWithCloud]);

  const handleUpdateSettings = (newSettings: AppSettings) => {
    setSettings(newSettings);
    saveSettings(newSettings);
  };

  const handleUpdateSingleCard = (updatedCard: Flashcard) => {
    const newCards = cards.map((c) => (c.id === updatedCard.id ? updatedCard : c));
    setCards(newCards);
    saveCards(newCards);
    if (activeStudyCards) {
      setActiveStudyCards(activeStudyCards.map((c) => (c.id === updatedCard.id ? updatedCard : c)));
    }
  };

    const handleStartStudy = (deckId?: string, isPractice = false) => {
    const candidateCards = deckId ? cards.filter((c) => c.deckId === deckId) : cards;
    const selectedDeck = deckId ? decks.find((d) => d.id === deckId) : undefined;

    let studyQueue: Flashcard[] = [];

    if (isPractice) {
      // 【事前復習 / 練習モード】
      // 新規カード制限は一切かけず、対象の全単語をそのまま学習キューに投入
      studyQueue = candidateCards;
    } else {
      // 【通常のFSRS学習】
      // 1日の新規カード上限を考慮したカードのみを抽出
      const todayNewCount = getTodayNewCardsCount(candidateCards);
      const { dueCards } = getFSRSDueCards(candidateCards, settings.newCardsPerDay, todayNewCount);
      studyQueue = dueCards;
    }

    if (studyQueue.length === 0) {
      return alert(
        isPractice
          ? '学習対象の単語カードがありません。'
          : '今日の復習・新規学習カードはありません。全単語を学習したい場合は事前復習をご利用ください。'
      );
    }

    setActiveStudyCards([...studyQueue].sort(() => Math.random() - 0.5));
    setActiveStudyDeck(selectedDeck);
    setIsPracticeMode(isPractice);
  };


  // 学習後の記録・更新
  const handleCardReviewed = async (updatedCard: Flashcard, rating: ReviewRating) => {
    handleUpdateSingleCard(updatedCard);
    logReview({ cardId: updatedCard.id, deckId: updatedCard.deckId, rating });

    if (user) {
      await supabase
        .from('cards')
        .update({ fsrs: updatedCard.fsrs })
        .eq('id', updatedCard.id)
        .eq('user_id', user.id);

      await supabase.from('review_logs').insert({
        id: `log-${Date.now()}`,
        card_id: updatedCard.id,
        deck_id: updatedCard.deckId,
        rating,
        user_id: user.id,
      });
    }
  };

  // Quizlet風作成画面からの学習セット＆カード一括作成処理
  const handleCreateSet = async (
    deckInfo: { name: string; description: string; existingDeckId?: string },
    rawCards: { term: string; definition: string }[],
    autoStudy = false
  ) => {
    let targetDeckId = deckInfo.existingDeckId;

    // 新規セット作成の場合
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

    // カード一括登録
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
      handleStartStudy(targetDeckId);
    } else {
      setCurrentTab('library');
    }
  };

  const handleDeleteDeck = async (deckId: string) => {
    setDecks(decks.filter((d) => d.id !== deckId));
    setCards(cards.filter((c) => c.deckId !== deckId));
    saveDecks(decks.filter((d) => d.id !== deckId));
    saveCards(cards.filter((c) => c.deckId !== deckId));

    if (user) {
      await supabase.from('decks').delete().eq('id', deckId).eq('user_id', user.id);
      await supabase.from('cards').delete().eq('deck_id', deckId).eq('user_id', user.id);
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    const nextCards = cards.filter((c) => c.id !== cardId);
    setCards(nextCards);
    saveCards(nextCards);

    if (user) {
      await supabase.from('cards').delete().eq('id', cardId).eq('user_id', user.id);
    }
  };

  const handleResetCard = async (cardId: string) => {
    const freshFSRS = createNewFSRSCard();
    const nextCards = cards.map((c) => c.id === cardId ? { ...c, fsrs: freshFSRS } : c);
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
    const nextCards = cards.map((c) => c.deckId === deckId ? { ...c, fsrs: createNewFSRSCard() } : c);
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans selection:bg-blue-600 selection:text-white relative">
      <Header />
      <main className="flex-1 max-w-xl mx-auto w-full px-4 pt-2">
        {currentTab === 'home' && (
          <HomeTab
            decks={decks}
            cards={cards}
            settings={settings}
            onStartStudy={handleStartStudy}
            onSelectTab={setCurrentTab}
          />
        )}
        {currentTab === 'library' && (
          <LibraryTab
            decks={decks}
            cards={cards}
            settings={settings}
            onStartStudy={handleStartStudy}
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
            user={user}
            onUpdateSettings={handleUpdateSettings}
          />
        )}
      </main>

      {(currentTab === 'home' || currentTab === 'library') && (
        <button
          onClick={() => setCurrentTab('add')}
          className="fixed bottom-20 right-5 z-40 w-14 h-14 rounded-full bg-blue-600 hover:bg-blue-700 text-white shadow-xl shadow-blue-600/30 flex items-center justify-center transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 active:scale-90"
          aria-label="コンテンツを追加"
        >
          <Plus className="w-7 h-7 stroke-[2.5]" />
        </button>
      )}

            {/* 画面下のBottomNav */}
      <BottomNav
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        dueCount={
          getFSRSDueCards(cards, settings.newCardsPerDay, getTodayNewCardsCount(cards)).dueCards.length
        }
        user={user}
      />


      {activeStudyCards && (
        <FlashcardStudy
          cards={activeStudyCards}
          deck={activeStudyDeck}
          settings={settings}
          isPracticeMode={isPracticeMode}
          onCardReviewed={handleCardReviewed}
          onCardUpdated={handleUpdateSingleCard}
          onClose={() => setActiveStudyCards(null)}
        />
      )}
    </div>
  );
}

export default App;

