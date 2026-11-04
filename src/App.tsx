import React, { useState, useEffect } from 'react';
import { Plus } from 'lucide-react';
import { supabase } from './services/supabase';
import type { Deck, Flashcard, AppSettings, TabType, ReviewRating } from './types';
import { getStoredDecks, saveDecks, getStoredCards, saveCards, getStoredSettings, saveSettings, logReview, getReviewLogs, mapDBToDeck, mapDBToCard } from './services/storageService';
import { isCardDue } from './services/fsrsService';
import { Header } from './components/Header';
import { BottomNav } from './components/BottomNav';
import { HomeTab } from './components/HomeTab';
import { LibraryTab } from './components/LibraryTab';
import { AddModal } from './components/AddModal';
import { SettingsTab } from './components/SettingsTab';
import { FlashcardStudy } from './components/FlashcardStudy';

export function App() {
  const [decks, setDecks] = useState<Deck[]>(getStoredDecks());
  const [cards, setCards] = useState<Flashcard[]>(getStoredCards());
  const [settings, setSettings] = useState<AppSettings>(getStoredSettings());
  const [currentTab, setCurrentTab] = useState<TabType>('home');
  const [streakDays, setStreakDays] = useState(1);
  const [activeStudyCards, setActiveStudyCards] = useState<Flashcard[] | null>(null);
  const [activeStudyDeck, setActiveStudyDeck] = useState<Deck | undefined>(undefined);

  const syncWithCloud = async (syncKey: string) => {
    if (!syncKey) return;
    try {
      const [{ data: dbDecks }, { data: dbCards }] = await Promise.all([
        supabase.from('decks').select('*').eq('sync_key', syncKey),
        supabase.from('cards').select('*').eq('sync_key', syncKey)
      ]);

      if (dbDecks) {
        const mappedDecks = dbDecks.map(mapDBToDeck);
        setDecks(mappedDecks);
        saveDecks(mappedDecks);
      }
      if (dbCards) {
        const mappedCards = dbCards.map(mapDBToCard);
        setCards(mappedCards);
        saveCards(mappedCards);
      }
    } catch (e) {
      console.error('同期エラー:', e);
    }
  };

  useEffect(() => {
    if (settings.syncKey) {
      syncWithCloud(settings.syncKey);
    }
    const logs = getReviewLogs();
    if (logs.length > 0) {
      const dates = new Set(logs.map((l) => new Date(l.reviewedAt).toISOString().slice(0, 10)));
      setStreakDays(Math.max(1, dates.size));
    }
  }, [settings.syncKey]);

  const handleUpdateSettings = (newSettings: AppSettings) => {
    setSettings(newSettings);
    saveSettings(newSettings);
  };

  const handleUpdateSingleCard = (updatedCard: Flashcard) => {
    const newCards = cards.map(c => c.id === updatedCard.id ? updatedCard : c);
    setCards(newCards);
    saveCards(newCards);
    if (activeStudyCards) {
      setActiveStudyCards(activeStudyCards.map(c => c.id === updatedCard.id ? updatedCard : c));
    }
  };

  const handleStartStudy = (deckId?: string) => {
    let candidateCards = deckId ? cards.filter((c) => c.deckId === deckId) : cards;
    let selectedDeck = deckId ? decks.find((d) => d.id === deckId) : undefined;
    let studyQueue = candidateCards.filter((c) => isCardDue(c));
    
    if (studyQueue.length === 0) studyQueue = candidateCards;
    if (studyQueue.length === 0) return alert('学習対象の単語カードがありません。');
    
    setActiveStudyCards([...studyQueue].sort(() => Math.random() - 0.5));
    setActiveStudyDeck(selectedDeck);
  };

  const handleCardReviewed = async (updatedCard: Flashcard, rating: ReviewRating) => {
    handleUpdateSingleCard(updatedCard);
    logReview({ cardId: updatedCard.id, deckId: updatedCard.deckId, rating });

    if (settings.syncKey) {
      await supabase.from('cards').update({ fsrs: updatedCard.fsrs }).eq('id', updatedCard.id).eq('sync_key', settings.syncKey);
      await supabase.from('review_logs').insert({ id: `log-${Date.now()}`, sync_key: settings.syncKey, card_id: updatedCard.id, deck_id: updatedCard.deckId, rating });
    }
  };

  const handleAddCard = async (cardData: Omit<Flashcard, 'id' | 'createdAt'>) => {
    const newCard: Flashcard = { ...cardData, id: `card-${Date.now()}`, createdAt: new Date().toISOString() };
    const newCardsList = [...cards, newCard];
    setCards(newCardsList);
    saveCards(newCardsList);

    if (settings.syncKey) {
      await supabase.from('cards').insert({
        id: newCard.id, sync_key: settings.syncKey, deck_id: newCard.deckId,
        term: newCard.term, definition: newCard.definition,
        fsrs: newCard.fsrs, created_at: newCard.createdAt
      });
    }
  };

  const handleAddCardsBatch = async (batchData: Omit<Flashcard, 'id' | 'createdAt'>[]) => {
    const now = Date.now();
    const newCards: Flashcard[] = batchData.map((data, index) => ({
      ...data,
      id: `card-${now}-${index}`,
      createdAt: new Date(now + index).toISOString(),
    }));

    const newCardsList = [...cards, ...newCards];
    setCards(newCardsList);
    saveCards(newCardsList);

    if (settings.syncKey) {
      const recordsToInsert = newCards.map((c) => ({
        id: c.id,
        sync_key: settings.syncKey,
        deck_id: c.deckId,
        term: c.term,
        definition: c.definition,
        fsrs: c.fsrs,
        created_at: c.createdAt,
      }));

      const { error } = await supabase.from('cards').insert(recordsToInsert);
      if (error) {
        console.error('Supabase一括インポートエラー:', error);
        alert('クラウドへの一括同期に失敗しました: ' + error.message);
      }
    }
  };

  const handleCreateDeck = async (name: string, description: string) => {
    const newDeck: Deck = { id: `deck-${Date.now()}`, name, description, color: 'emerald', icon: 'book', createdAt: new Date().toISOString() };
    const newDecksList = [...decks, newDeck];
    setDecks(newDecksList);
    saveDecks(newDecksList);

    if (settings.syncKey) {
      await supabase.from('decks').insert({
        id: newDeck.id, sync_key: settings.syncKey, name: newDeck.name, description: newDeck.description, created_at: newDeck.createdAt
      });
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans selection:bg-emerald-500 selection:text-white relative">
      <Header />
      <main className="flex-1 max-w-xl mx-auto w-full px-4 pt-2">
        {currentTab === 'home' && (
          <HomeTab
            decks={decks}
            cards={cards}
            streakDays={streakDays}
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
            onDeleteDeck={() => {}}
            onDeleteCard={() => {}}
          />
        )}
        {currentTab === 'add' && (
          <AddModal
            decks={decks}
            settings={settings}
            onAddCard={handleAddCard}
            onAddCardsBatch={handleAddCardsBatch}
            onCreateDeck={handleCreateDeck}
            onOpenSettings={() => setCurrentTab('settings')}
          />
        )}
        {currentTab === 'settings' && (
          <SettingsTab
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
          />
        )}
      </main>

      {/* ホーム・ライブラリ画面共通の右下オーバーレイ プラスボタン */}
      {(currentTab === 'home' || currentTab === 'library') && (
        <button
          onClick={() => setCurrentTab('add')}
          className="fixed bottom-20 right-5 z-40 w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl shadow-emerald-600/35 flex items-center justify-center transition-transform active:scale-90"
          aria-label="コンテンツを追加"
        >
          <Plus className="w-7 h-7 stroke-[2.5]" />
        </button>
      )}

      <BottomNav currentTab={currentTab} onTabChange={setCurrentTab} dueCount={cards.filter(c => isCardDue(c)).length} />
      
      {activeStudyCards && (
        <FlashcardStudy
          cards={activeStudyCards}
          deck={activeStudyDeck}
          settings={settings}
          onCardReviewed={handleCardReviewed}
          onCardUpdated={handleUpdateSingleCard}
          onClose={() => setActiveStudyCards(null)}
        />
      )}
    </div>
  );
}
export default App;
