importScripts('shared.js');

const enableSidePanel = () => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error('SidePanel error:', error));
};

enableSidePanel();
chrome.runtime.onInstalled.addListener(enableSidePanel);
chrome.runtime.onStartup.addListener(enableSidePanel);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === 'lookupWord' && message.word) {
    loadClipperConfig()
      .then((config) =>
        lookupWordWithGeminiShared(config, message.word, message.contextSentence || '')
      )
      .then((item) => sendResponse({ ok: true, item }))
      .catch((err) => sendResponse({ ok: false, error: err.message || '検索エラー' }));
    return true;
  }

  if (message?.action === 'addWord' && message.item) {
    loadClipperConfig()
      .then((config) => {
        const deckId =
          config.selectedDeckId &&
          config.selectedDeckId !== '__auto_create__' &&
          config.selectedDeckId !== '__new_deck__'
            ? config.selectedDeckId
            : config.decks?.[0]?.id;
        return saveWordsToSupabase(config, [message.item], deckId);
      })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message || '保存エラー' }));
    return true;
  }
});

