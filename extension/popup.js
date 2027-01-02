// Tangoist Clipper - Side Panel Script (Manifest V3 / Vanilla JS)
// 共通処理は shared.js を読み込み済み

const FIXED_MAX_WORDS = 50;
const NEW_DECK_OPTION_VALUE = '__new_deck__';

let state = {
  supabaseUrl: '',
  supabaseAnonKey: '',
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  accessToken: '',
  refreshToken: '',
  expiresAt: 0,
  user: null,
  selectedDeckId: '',
  knownWords: [],
  decks: [],
  extractedItems: [],
};

let activeCefrFilter = 'ALL';
let isScanCancelled = false;
let currentScanSessionId = 0;

// 途中再開用の状態
let scanProgress = {
  url: '',
  title: '',
  chunks: [],
  nextIndex: 0,
  seenNorms: [],
};

const els = {
  toggleSettingsBtn: document.getElementById('toggleSettingsBtn'),
  settingsView: document.getElementById('settingsView'),
  mainView: document.getElementById('mainView'),
  autoSyncBtn: document.getElementById('autoSyncBtn'),
  syncStatusMsg: document.getElementById('syncStatusMsg'),
  supabaseUrlInput: document.getElementById('supabaseUrlInput'),
  supabaseAnonKeyInput: document.getElementById('supabaseAnonKeyInput'),
  geminiKeyInput: document.getElementById('geminiKeyInput'),
  geminiModelSelect: document.getElementById('geminiModelSelect'),
  accountBox: document.getElementById('accountBox'),
  closeSettingsBtn: document.getElementById('closeSettingsBtn'),
  saveSettingsBtn: document.getElementById('saveSettingsBtn'),
  activeTabTitle: document.getElementById('activeTabTitle'),
  activeTabUrl: document.getElementById('activeTabUrl'),
  deckSelect: document.getElementById('deckSelect'),
  scanPageBtn: document.getElementById('scanPageBtn'),
  mainErrorBox: document.getElementById('mainErrorBox'),
  cefrFilterSelect: document.getElementById('cefrFilterSelect'),
  loadingBox: document.getElementById('loadingBox'),
  loadingText: document.getElementById('loadingText'),
  resultsHeader: document.getElementById('resultsHeader'),
  resultsCountText: document.getElementById('resultsCountText'),
  addAllBtn: document.getElementById('addAllBtn'),
  resultsList: document.getElementById('resultsList'),
  chunkProgressBar: document.getElementById('chunkProgressBar'),
  chunkProgressText: document.getElementById('chunkProgressText'),
  stopScanBtn: document.getElementById('stopScanBtn'),
};

async function loadState() {
  const stored = await loadClipperConfig();
  if (stored) {
    state = { ...state, ...stored };
  }
}

async function saveState() {
  await saveClipperConfig(state);
}

function showView(viewName) {
  if (viewName === 'settings') {
    els.settingsView.classList.remove('hidden');
    els.mainView.classList.add('hidden');
    els.supabaseUrlInput.value = state.supabaseUrl || '';
    els.supabaseAnonKeyInput.value = state.supabaseAnonKey || '';
    els.geminiKeyInput.value = state.geminiApiKey || '';
    els.geminiModelSelect.value = state.geminiModel || 'gemini-3.5-flash-lite';
    renderAccountBox();
  } else {
    els.settingsView.classList.add('hidden');
    els.mainView.classList.remove('hidden');
  }
}

function renderAccountBox() {
  if (state.user && state.user.email) {
    els.accountBox.textContent = `ログイン中: ${state.user.email}`;
  } else if (state.accessToken) {
    els.accountBox.textContent = 'セッション取得済み（保存して同期を押してください）';
  } else {
    els.accountBox.textContent = '未ログイン（Tangoistタブから自動取得してください）';
  }
}

function renderDecks() {
  els.deckSelect.innerHTML = '';

  if (state.decks && state.decks.length > 0) {
    state.decks.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.name;
      els.deckSelect.appendChild(opt);
    });
  } else {
    const opt = document.createElement('option');
    opt.value = '__auto_create__';
    opt.textContent = 'Web多読 (自動作成)';
    els.deckSelect.appendChild(opt);
  }

  const newOpt = document.createElement('option');
  newOpt.value = NEW_DECK_OPTION_VALUE;
  newOpt.textContent = '＋ 新規デッキを作成...';
  els.deckSelect.appendChild(newOpt);

  if (state.selectedDeckId && state.decks.some((d) => d.id === state.selectedDeckId)) {
    els.deckSelect.value = state.selectedDeckId;
  } else if (state.decks.length > 0) {
    state.selectedDeckId = state.decks[0].id;
    els.deckSelect.value = state.selectedDeckId;
  } else {
    els.deckSelect.value = '__auto_create__';
  }
}

function setSyncMessage(msg, isError = false) {
  els.syncStatusMsg.textContent = msg;
  els.syncStatusMsg.className = `status-msg ${isError ? 'status-err' : 'status-ok'}`;
  els.syncStatusMsg.classList.remove('hidden');
}

function setMainError(msg) {
  if (!msg) {
    els.mainErrorBox.classList.add('hidden');
    els.mainErrorBox.textContent = '';
    return;
  }
  els.mainErrorBox.textContent = msg;
  els.mainErrorBox.classList.remove('hidden');
}

function setChunkProgress(visible, text = '') {
  if (!els.chunkProgressBar || !els.chunkProgressText) return;
  if (!visible) {
    els.chunkProgressBar.classList.add('hidden');
    els.chunkProgressText.textContent = '';
    return;
  }
  els.chunkProgressText.textContent = text;
  els.chunkProgressBar.classList.remove('hidden');
}

async function autoSyncFromTangoistTab() {
  els.autoSyncBtn.disabled = true;
  setSyncMessage('Tangoist のタブを探しています...', false);

  try {
    const tabs = await chrome.tabs.query({});
    const candidateTabs = tabs.filter((t) => t.url && /^https?:\/\//.test(t.url));

    let foundData = null;

    for (const tab of candidateTabs) {
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: async () => {
            const byokRaw = localStorage.getItem('tangoist_byok_keys');
            let authKey = null;
            let projectRef = null;

            for (let i = 0; i < localStorage.length; i++) {
              const k = localStorage.key(i);
              const m = k && k.match(/^sb-([a-z0-9]+)-auth-token$/);
              if (m) {
                authKey = k;
                projectRef = m[1];
                break;
              }
            }

            if (!byokRaw && !authKey) return null;

            const byok = byokRaw ? JSON.parse(byokRaw) : {};
            const authObj = authKey ? JSON.parse(localStorage.getItem(authKey) || '{}') : null;

            let detectedAnonKey = '';
            try {
              const scripts = Array.from(document.querySelectorAll('script[src]'));
              for (const s of scripts) {
                if (!s.src || !s.src.startsWith(location.origin)) continue;
                const txt = await fetch(s.src).then((r) => r.text());
                const jwtMatches =
                  txt.match(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g) ||
                  [];
                for (const token of jwtMatches) {
                  try {
                    const payloadPart = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
                    const payload = JSON.parse(atob(payloadPart));
                    if (payload && payload.role === 'anon') {
                      detectedAnonKey = token;
                      if (!projectRef && payload.ref) projectRef = payload.ref;
                      break;
                    }
                  } catch (_) {}
                }
                if (detectedAnonKey) break;
              }
            } catch (_) {}

            return {
              geminiApiKey: byok.geminiApiKey || '',
              projectRef,
              detectedAnonKey,
              authObj,
              tabUrl: location.href,
            };
          },
        });

        const res = results && results[0] && results[0].result;
        if (res && (res.authObj || res.geminiApiKey)) {
          foundData = res;
          if (res.authObj) break;
        }
      } catch (_) {}
    }

    if (!foundData) {
      setSyncMessage(
        'Tangoist のタブが見つかりませんでした。別タブで Tangoist を開いてGoogleログインした状態で再度お試しください。',
        true
      );
      return;
    }

    if (foundData.projectRef) {
      els.supabaseUrlInput.value = `https://${foundData.projectRef}.supabase.co`;
    }
    if (foundData.detectedAnonKey) {
      els.supabaseAnonKeyInput.value = foundData.detectedAnonKey;
    }
    if (foundData.geminiApiKey) {
      els.geminiKeyInput.value = foundData.geminiApiKey;
    }

    if (foundData.authObj) {
      const session = foundData.authObj.access_token
        ? foundData.authObj
        : foundData.authObj.currentSession || {};
      state.accessToken = session.access_token || '';
      state.refreshToken = session.refresh_token || '';
      state.expiresAt = session.expires_at || 0;
      state.user = session.user || null;
      renderAccountBox();
    }

    const missingAnon = !els.supabaseAnonKeyInput.value.trim();
    if (missingAnon) {
      setSyncMessage(
        '認証情報とGeminiキーを取得しました！Supabase Anon Key のみ .env から貼り付けて「設定を保存して同期」を押してください。',
        false
      );
    } else {
      setSyncMessage(
        'すべての認証情報・APIキーを自動取得しました！「設定を保存して同期」を押してください。',
        false
      );
    }
  } catch (err) {
    setSyncMessage(`自動取得エラー: ${err.message || err}`, true);
  } finally {
    els.autoSyncBtn.disabled = false;
  }
}

async function syncSupabaseData() {
  if (!state.user || !state.user.id) {
    const userRes = await supabaseRequest(state, '/auth/v1/user', { method: 'GET' });
    if (userRes.ok) {
      state.user = await userRes.json();
    }
  }

  const decksRes = await supabaseRequest(
    state,
    '/rest/v1/decks?select=id,name,description,created_at&order=created_at.desc',
    { method: 'GET' }
  );
  if (!decksRes.ok) {
    const txt = await decksRes.text();
    throw new Error(`デッキ取得失敗: ${txt}`);
  }
  state.decks = await decksRes.json();

  const PAGE_SIZE = 1000;
  let offset = 0;
  const wordSet = new Set();

  while (true) {
    const cardsRes = await supabaseRequest(
      state,
      `/rest/v1/cards?select=term&order=created_at.asc&limit=${PAGE_SIZE}&offset=${offset}`,
      { method: 'GET' }
    );
    if (!cardsRes.ok) {
      const txt = await cardsRes.text();
      throw new Error(`単語取得失敗: ${txt}`);
    }
    const rows = await cardsRes.json();
    rows.forEach((r) => {
      const norm = normalizeWord(r.term);
      if (norm) wordSet.add(norm);
    });
    if (rows.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  state.knownWords = Array.from(wordSet);
  await saveState();
  renderDecks();
}

function collectRelevantKnownWords(pageText, knownWords) {
  const prefixes = new Set();
  const matches = pageText.toLowerCase().match(/[a-z]{3,}/g) || [];
  for (const w of matches) {
    prefixes.add(w.slice(0, 4));
  }

  const relevant = [];
  for (const kw of knownWords) {
    const p = kw.slice(0, 4);
    if (prefixes.has(p)) {
      relevant.push(kw);
    }
  }
  return relevant.slice(0, 400);
}

function updateScanButtonLabel() {
  if (
    scanProgress.chunks.length > 0 &&
    scanProgress.nextIndex > 0 &&
    scanProgress.nextIndex < scanProgress.chunks.length
  ) {
    els.scanPageBtn.textContent = `▶ 続きから抽出 (${scanProgress.nextIndex + 1}/${scanProgress.chunks.length})`;
  } else {
    els.scanPageBtn.textContent = '✨ 未知語を抽出';
  }
}

async function handleScanPage() {
  setMainError('');

  if (!state.geminiApiKey || !state.supabaseUrl || !state.accessToken) {
    showView('settings');
    setSyncMessage('先に Tangoist タブとの連携設定を完了してください。', true);
    return;
  }

  const sessionId = ++currentScanSessionId;
  isScanCancelled = false;
  els.scanPageBtn.disabled = true;

  try {
    if (state.knownWords.length === 0 || state.decks.length === 0) {
      els.loadingBox.classList.remove('hidden');
      els.loadingText.textContent = 'Tangoistの既習語を同期中...';
      await syncSupabaseData();
    }

    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!activeTab || !activeTab.id || !/^https?:\/\//.test(activeTab.url || '')) {
      throw new Error('このページではテキストを抽出できません。英語のWeb記事を開いて実行してください。');
    }

    const currentUrl = activeTab.url || '';
    const isResume =
      scanProgress.url === currentUrl &&
      scanProgress.chunks.length > 0 &&
      scanProgress.nextIndex > 0 &&
      scanProgress.nextIndex < scanProgress.chunks.length;

    let chunks;
    let pageTitle;
    let startIndex;
    let seenNormSet;

    if (isResume) {
      chunks = scanProgress.chunks;
      pageTitle = scanProgress.title;
      startIndex = scanProgress.nextIndex;
      seenNormSet = new Set(scanProgress.seenNorms);
      els.loadingBox.classList.add('hidden');
      setChunkProgress(true, `再開中: ${startIndex + 1} / ${chunks.length} セクション`);
    } else {
      els.resultsHeader.classList.add('hidden');
      els.resultsList.innerHTML = '';
      setChunkProgress(false);
      els.loadingBox.classList.remove('hidden');
      els.loadingText.textContent = 'ページ本文とTangoistの既習語を照合中...';

      const injected = await chrome.scripting.executeScript({
        target: { tabId: activeTab.id },
        files: ['content.js'],
      });

      const pageData = injected && injected[0] && injected[0].result;
      if (!pageData || !pageData.text || pageData.text.trim().length < 2) {
        throw new Error('ページから英文テキストを取得できませんでした。');
      }

      if (pageData.mode === 'word') {
        els.loadingText.textContent = `選択中の「${pageData.text}」をAI辞書で解析中...`;
        const item = await lookupWordWithGeminiShared(
          state,
          pageData.text,
          pageData.contextSentence || ''
        );
        if (sessionId !== currentScanSessionId) return;
        state.extractedItems = [item];
        activeCefrFilter = 'ALL';
        els.cefrFilterSelect.value = 'ALL';
        scanProgress = { url: '', title: '', chunks: [], nextIndex: 0, seenNorms: [] };
        renderExtractedItems();
        return;
      }

      chunks =
        Array.isArray(pageData.chunks) && pageData.chunks.length > 0
          ? pageData.chunks
          : [pageData.text];
      pageTitle = pageData.title || '';
      startIndex = 0;
      seenNormSet = new Set();

      state.extractedItems = [];
      activeCefrFilter = 'ALL';
      els.cefrFilterSelect.value = 'ALL';

      scanProgress = {
        url: currentUrl,
        title: pageTitle,
        chunks,
        nextIndex: 0,
        seenNorms: [],
      };
    }

    const knownSet = new Set(state.knownWords || []);

    for (let i = startIndex; i < chunks.length; i++) {
      if (isScanCancelled || sessionId !== currentScanSessionId) {
        setChunkProgress(true, `停止済み: ${i} / ${chunks.length} セクション完了`);
        break;
      }

      // 連続アクセスによる429/503を避けるため少し間隔を空ける
      if (i > startIndex) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }

      const chunkText = chunks[i];
      const relevantKnown = collectRelevantKnownWords(chunkText, state.knownWords);

      if (i === 0) {
        els.loadingText.textContent = `セクション 1 / ${chunks.length} を解析中...`;
      } else {
        setChunkProgress(true, `裏で解析中: ${i + 1} / ${chunks.length} セクション`);
      }

      const systemPrompt = `あなたは英語語彙習得の専門家です。
与えられた英語記事の一部（セクション）から、学習価値のある未知語・重要語彙・熟語（CEFR B1〜C2）を上限なしで漏れなくすべて抽出し、Tangoist単語帳用のJSONデータを生成してください。

【厳守ルール】
1. 簡単すぎる基礎語（A1〜A2レベル）や固有名詞は除外し、B1〜C2の重要語・学術語・熟語を選んでください。
2. "displayWord" は必ず辞書の見出し語（動詞・名詞・形容詞などの原形）にしてください。
3. 以下の既習語リストおよび既に抽出済みの語（およびその活用形）は絶対に除外してください。
4. "cefr" は "B1", "B2", "C1", "C2" のいずれかを正確に判定して入れてください。
5. "meaningJa" は日本の学習者が暗記しやすい簡潔な日本語訳（2〜3個まで・カンマ区切り、最重要義を先頭）にしてください。
6. "nuanceJa" は語法・ニュアンス・類義語との違いの超簡潔な解説（40文字以内目安）にしてください。
7. "coreImage" は多義語でも丸暗記せず理解できる「コアイメージ（中核となる1つのイメージ）」を短く書いてください。
8. "examples" はその単語を使った自然で短い例文を必ず2種類（異なる文脈・用法）配列で出力してください。各要素は { "en": "英文", "ja": "和訳" } です。
9. "contextSnippet" には記事内でその単語が実際に使われている短いフレーズ（8〜16語程度）を抜粋してください。
10. 出力は以下のJSONスキーマのみとしてください:
{
  "items": [
    {
      "displayWord": "conjecture",
      "partOfSpeech": "名詞",
      "cefr": "C1",
      "meaningJa": "推測, 予想, 仮説",
      "nuanceJa": "確証はないが正しいと推測される命題",
      "coreImage": "証拠の断片をつなぎ合わせて投げかけるイメージ",
      "examples": [
        {
          "en": "That is purely a matter of conjecture.",
          "ja": "それはまったくの推測にすぎない。"
        },
        {
          "en": "Scientists made several conjectures about the planet.",
          "ja": "科学者たちはその惑星についていくつかの仮説を立てた。"
        }
      ],
      "contextSnippet": "Most of them are expressed as conjectures..."
    }
  ]
}`;

      const alreadyExtractedList = Array.from(seenNormSet).slice(-120).join(', ');
      const exclusionText =
        relevantKnown.length > 0 ? `\n既習語（除外）: ${relevantKnown.join(', ')}` : '';
      const alreadyText = alreadyExtractedList
        ? `\n抽出済み（除外）: ${alreadyExtractedList}`
        : '';

      const userPrompt = `記事タイトル: ${pageTitle}
セクション: ${i + 1} / ${chunks.length}${exclusionText}${alreadyText}

本文:
${chunkText}`;

      const parsed = await callGeminiJson(state, systemPrompt, userPrompt);
      if (isScanCancelled || sessionId !== currentScanSessionId) {
        setChunkProgress(true, `停止済み: ${i} / ${chunks.length} セクション完了`);
        break;
      }

      const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
      let addedInChunk = 0;

      for (const raw of rawItems) {
        const displayWord = String(raw?.displayWord || '').trim();
        const norm = normalizeWord(displayWord);
        if (!norm || knownSet.has(norm) || seenNormSet.has(norm)) continue;

        const examples = Array.isArray(raw?.examples)
          ? raw.examples
              .slice(0, 2)
              .map((ex) => ({
                en: String(ex?.en || '').trim(),
                ja: String(ex?.ja || '').trim(),
              }))
              .filter((ex) => ex.en)
          : [];

        seenNormSet.add(norm);
        state.extractedItems.push({
          displayWord,
          partOfSpeech: String(raw?.partOfSpeech || '').trim(),
          cefr: sanitizeCefr(raw?.cefr) || 'B2',
          meaningJa: String(raw?.meaningJa || '').trim(),
          nuanceJa: String(raw?.nuanceJa || '').trim(),
          coreImage: String(raw?.coreImage || '').trim(),
          examples,
          contextSnippet: String(raw?.contextSnippet || '').trim(),
          alreadyKnown: false,
        });
        addedInChunk++;
      }

      // 次回再開位置を保存
      scanProgress.nextIndex = i + 1;
      scanProgress.seenNorms = Array.from(seenNormSet);

      if (i === 0) {
        els.loadingBox.classList.add('hidden');
        els.resultsHeader.classList.remove('hidden');
      }

      if (addedInChunk > 0 || i === 0) {
        renderExtractedItems();
      }

      if (i === chunks.length - 1) {
        setChunkProgress(true, `完了: ${chunks.length} / ${chunks.length} セクション`);
      }
    }
  } catch (err) {
    if (sessionId === currentScanSessionId) {
      setMainError(err.message || '抽出中にエラーが発生しました。');
      if (scanProgress.nextIndex > 0 && scanProgress.nextIndex < scanProgress.chunks.length) {
        setChunkProgress(
          true,
          `一時停止: ${scanProgress.nextIndex} / ${scanProgress.chunks.length} 完了（抽出済み ${state.extractedItems.length}語）`
        );
      } else {
        setChunkProgress(false);
      }
    }
  } finally {
    if (sessionId === currentScanSessionId) {
      els.loadingBox.classList.add('hidden');
      els.scanPageBtn.disabled = false;
      updateScanButtonLabel();
    }
  }
}

async function ensureTargetDeckId() {
  const selected = els.deckSelect.value;
  if (
    selected &&
    selected !== '__auto_create__' &&
    selected !== NEW_DECK_OPTION_VALUE &&
    state.decks.some((d) => d.id === selected)
  ) {
    state.selectedDeckId = selected;
    await saveState();
    return selected;
  }
  return await createNewDeck('Web多読 (Clipper)', 'Chrome拡張機能から追加した英単語');
}

async function createNewDeck(name, description = '') {
  if (!state.user || !state.user.id) {
    await syncSupabaseData();
  }
  const nowIso = new Date().toISOString();
  const newDeck = {
    id: `deck-${Date.now()}`,
    user_id: state.user.id,
    name,
    description,
    color: '#2563eb',
    icon: 'BookOpen',
    created_at: nowIso,
  };

  const res = await supabaseRequest(state, '/rest/v1/decks', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify(newDeck),
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`デッキ作成失敗: ${txt}`);
  }

  state.decks = [newDeck, ...state.decks];
  state.selectedDeckId = newDeck.id;
  await saveState();
  renderDecks();
  return newDeck.id;
}

async function addWordsToTangoist(itemsToAdd) {
  if (!itemsToAdd || itemsToAdd.length === 0) return;
  const deckId = await ensureTargetDeckId();
  await saveWordsToSupabase(state, itemsToAdd, deckId);
}

function getFilteredItems() {
  const all = state.extractedItems || [];
  if (activeCefrFilter === 'ALL') return all;
  return all.filter((item) => (item.cefr || '').toUpperCase().startsWith(activeCefrFilter));
}

function renderExtractedItems() {
  els.resultsList.innerHTML = '';
  const allItems = state.extractedItems || [];

  if (allItems.length === 0) {
    els.resultsHeader.classList.add('hidden');
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'loading-box';
    emptyDiv.textContent = '新しい未知の重要語は見つかりませんでした！';
    els.resultsList.appendChild(emptyDiv);
    return;
  }

  const visibleItems = getFilteredItems();
  els.resultsHeader.classList.remove('hidden');

  const remainingCount = visibleItems.filter((i) => !i.alreadyKnown).length;
  els.resultsCountText.textContent = `${visibleItems.length}語`;
  els.addAllBtn.disabled = remainingCount === 0;
  els.addAllBtn.textContent =
    remainingCount === 0 ? '追加済み ✓' : `${remainingCount}語を一括追加`;

  if (visibleItems.length === 0) {
    const emptyDiv = document.createElement('div');
    emptyDiv.className = 'loading-box';
    emptyDiv.textContent = `${activeCefrFilter} に該当する単語はありません`;
    els.resultsList.appendChild(emptyDiv);
    return;
  }

  visibleItems.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'word-card';

    const top = document.createElement('div');
    top.className = 'word-top';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'word-title-wrap';

    const termSpan = document.createElement('span');
    termSpan.className = 'word-term';
    termSpan.textContent = item.displayWord;
    titleWrap.appendChild(termSpan);

    if (item.partOfSpeech) {
      const posSpan = document.createElement('span');
      posSpan.className = 'badge-pos';
      posSpan.textContent = item.partOfSpeech;
      titleWrap.appendChild(posSpan);
    }

    if (item.cefr) {
      const cefrSpan = document.createElement('span');
      cefrSpan.className = 'badge-cefr';
      cefrSpan.textContent = item.cefr;
      titleWrap.appendChild(cefrSpan);
    }

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = `add-word-btn ${item.alreadyKnown ? 'added' : ''}`;
    addBtn.disabled = Boolean(item.alreadyKnown);
    addBtn.textContent = item.alreadyKnown ? '✓ 登録済み' : '＋ 追加';

    addBtn.addEventListener('click', async () => {
      if (item.alreadyKnown) return;
      addBtn.disabled = true;
      addBtn.textContent = '保存中...';
      try {
        await addWordsToTangoist([item]);
        renderExtractedItems();
      } catch (err) {
        addBtn.disabled = false;
        addBtn.textContent = '＋ 追加';
        setMainError(err.message || '保存に失敗しました。');
      }
    });

    top.appendChild(titleWrap);
    top.appendChild(addBtn);
    card.appendChild(top);

    const meaningP = document.createElement('div');
    meaningP.className = 'word-meaning';
    meaningP.textContent = item.meaningJa;
    card.appendChild(meaningP);

    if (item.nuanceJa) {
      const nuanceP = document.createElement('div');
      nuanceP.className = 'word-nuance';
      nuanceP.textContent = item.nuanceJa;
      card.appendChild(nuanceP);
    }

    if (item.coreImage) {
      const coreP = document.createElement('div');
      coreP.className = 'word-core-image';
      coreP.textContent = `コアイメージ: ${item.coreImage}`;
      card.appendChild(coreP);
    }

    if (Array.isArray(item.examples) && item.examples.length > 0) {
      const exWrap = document.createElement('div');
      exWrap.className = 'word-examples';
      item.examples.slice(0, 2).forEach((ex) => {
        if (!ex?.en) return;
        const exItem = document.createElement('div');
        exItem.className = 'word-example-item';

        const enDiv = document.createElement('div');
        enDiv.className = 'word-example-en';
        enDiv.textContent = ex.en;
        exItem.appendChild(enDiv);

        if (ex.ja) {
          const jaDiv = document.createElement('div');
          jaDiv.className = 'word-example-ja';
          jaDiv.textContent = ex.ja;
          exItem.appendChild(jaDiv);
        }

        exWrap.appendChild(exItem);
      });
      card.appendChild(exWrap);
    }

    if (item.contextSnippet) {
      const snippetP = document.createElement('div');
      snippetP.className = 'word-snippet';
      snippetP.textContent = `"${item.contextSnippet}"`;
      card.appendChild(snippetP);
    }

    els.resultsList.appendChild(card);
  });
}

async function updateActiveTabDisplay() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) {
      els.activeTabTitle.textContent = 'タブが見つかりません';
      els.activeTabUrl.textContent = '-';
      return;
    }
    const url = tab.url || '';
    els.activeTabTitle.textContent = tab.title || '（タイトルなし）';
    els.activeTabUrl.textContent = url || '-';
    els.activeTabUrl.title = url;
  } catch {
    els.activeTabTitle.textContent = '取得エラー';
    els.activeTabUrl.textContent = '-';
  }
}

chrome.tabs.onActivated.addListener(() => {
  updateActiveTabDisplay();
});

chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
  if (tab?.active && (changeInfo.url || changeInfo.title || changeInfo.status === 'complete')) {
    updateActiveTabDisplay();
  }
});

// フィルタードロップダウン変更
els.cefrFilterSelect.addEventListener('change', () => {
  activeCefrFilter = els.cefrFilterSelect.value || 'ALL';
  renderExtractedItems();
});

els.toggleSettingsBtn.addEventListener('click', () => {
  const isHidden = els.settingsView.classList.contains('hidden');
  showView(isHidden ? 'settings' : 'main');
});

els.closeSettingsBtn.addEventListener('click', () => showView('main'));
els.autoSyncBtn.addEventListener('click', autoSyncFromTangoistTab);

els.saveSettingsBtn.addEventListener('click', async () => {
  state.supabaseUrl = els.supabaseUrlInput.value.trim();
  state.supabaseAnonKey = els.supabaseAnonKeyInput.value.trim();
  state.geminiApiKey = els.geminiKeyInput.value.trim();
  state.geminiModel = els.geminiModelSelect.value;
  await saveState();

  els.saveSettingsBtn.disabled = true;
  setSyncMessage('Supabaseと同期しています...', false);
  try {
    await syncSupabaseData();
    setSyncMessage(
      `同期完了！既習 ${state.knownWords.length}語・デッキ ${state.decks.length}件を読み込みました。`,
      false
    );
    setTimeout(() => showView('main'), 700);
  } catch (err) {
    setSyncMessage(err.message || '同期に失敗しました。', true);
  } finally {
    els.saveSettingsBtn.disabled = false;
  }
});

els.deckSelect.addEventListener('change', async () => {
  if (els.deckSelect.value === NEW_DECK_OPTION_VALUE) {
    const name = prompt('新しく作成するデッキ名を入力してください:', 'OpenStax / Web多読');
    if (name && name.trim()) {
      try {
        await createNewDeck(name.trim(), 'Chrome拡張機能から追加');
      } catch (err) {
        setMainError(err.message);
        renderDecks();
      }
    } else {
      renderDecks();
    }
    return;
  }
  state.selectedDeckId = els.deckSelect.value;
  await saveState();
});

els.scanPageBtn.addEventListener('click', handleScanPage);

if (els.stopScanBtn) {
  els.stopScanBtn.addEventListener('click', () => {
    isScanCancelled = true;
    els.stopScanBtn.disabled = true;
    els.chunkProgressText.textContent = '停止しています...';
    setTimeout(() => {
      els.stopScanBtn.disabled = false;
    }, 800);
  });
}

els.addAllBtn.addEventListener('click', async () => {
  const targets = getFilteredItems().filter((i) => !i.alreadyKnown);
  if (targets.length === 0) return;
  els.addAllBtn.disabled = true;
  els.addAllBtn.textContent = '一括保存中...';
  try {
    await addWordsToTangoist(targets);
    renderExtractedItems();
  } catch (err) {
    setMainError(err.message || '一括保存に失敗しました。');
    renderExtractedItems();
  }
});

(async () => {
  await loadState();
  renderDecks();
  updateActiveTabDisplay();

  if (!state.supabaseUrl || !state.supabaseAnonKey || !state.geminiApiKey || !state.accessToken) {
    showView('settings');
  } else {
    showView('main');
    syncSupabaseData().catch(() => {});
  }
})();

// =====================================================
// ページ上の単語クリック（ダブルクリック / Alt+クリック）受信
// =====================================================
let isLookingUpSingleWord = false;

async function lookupSingleWord(rawWord, contextSentence = '') {
  if (isLookingUpSingleWord) return;
  setMainError('');

  if (!state.geminiApiKey || !state.supabaseUrl || !state.accessToken) {
    showView('settings');
    setSyncMessage('先に Tangoist タブとの連携設定を完了してください。', true);
    return;
  }

  isLookingUpSingleWord = true;
  els.loadingBox.classList.remove('hidden');
  els.loadingText.textContent = `「${rawWord}」をAI辞書で解析中...`;

  try {
    if (state.knownWords.length === 0 || state.decks.length === 0) {
      await syncSupabaseData();
    }

    const newEntry = await lookupWordWithGeminiShared(state, rawWord, contextSentence);
    const norm = normalizeWord(newEntry.displayWord || rawWord);

    const filteredExisting = (state.extractedItems || []).filter(
      (existing) => normalizeWord(existing.displayWord) !== norm
    );
    state.extractedItems = [newEntry, ...filteredExisting];

    activeCefrFilter = 'ALL';
    els.cefrFilterSelect.value = 'ALL';
    renderExtractedItems();
  } catch (err) {
    setMainError(err.message || '単語の解析に失敗しました。');
  } finally {
    els.loadingBox.classList.add('hidden');
    isLookingUpSingleWord = false;
  }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'LOOKUP_WORD' && message.word) {
    lookupSingleWord(message.word, message.contextSentence || '');
  }
});
