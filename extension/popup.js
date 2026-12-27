// Tangoist Clipper - Side Panel Script (Manifest V3 / Vanilla JS)

const STORAGE_KEY = 'tangoist_clipper_config_v1';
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

function normalizeWord(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '')
    .toLowerCase();
}

function sanitizeCefr(raw) {
  if (typeof raw !== 'string') return null;
  const match = raw.toUpperCase().match(/\b(A1|A2|B1|B2|C1|C2)\b/);
  return match ? match[1] : null;
}

function createInitialFSRS(nowIso) {
  return {
    due: nowIso,
    stability: 0,
    difficulty: 0,
    elapsed_days: 0,
    scheduled_days: 0,
    learning_steps: 0,
    reps: 0,
    lapses: 0,
    state: 0,
  };
}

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
};

async function loadState() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  if (stored && stored[STORAGE_KEY]) {
    state = { ...state, ...stored[STORAGE_KEY] };
  }
}

async function saveState() {
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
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

async function autoSyncFromTangoistTab() {
  els.autoSyncBtn.disabled = true;
  setSyncMessage('Tangoist のタブを探しています...', false);

  try {
    const tabs = await chrome.tabs.query({});
    const candidateTabs = tabs.filter(
      (t) => t.url && /^https?:\/\//.test(t.url)
    );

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
                const jwtMatches = txt.match(/eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/g) || [];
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

async function ensureValidAccessToken() {
  const cleanUrl = state.supabaseUrl.replace(/\/+$/, '');
  if (!cleanUrl || !state.supabaseAnonKey) {
    throw new Error('設定画面で Supabase URL と Anon Key を設定してください。');
  }
  if (!state.accessToken) {
    throw new Error('Tangoist のログインセッションがありません。設定画面から自動取得してください。');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (state.expiresAt && nowSec > state.expiresAt - 60 && state.refreshToken) {
    const res = await fetch(`${cleanUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: state.supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: state.refreshToken }),
    });

    if (!res.ok) {
      throw new Error('セッションの有効期限が切れました。設定画面で Tangoist タブから再取得してください。');
    }

    const refreshed = await res.json();
    state.accessToken = refreshed.access_token;
    state.refreshToken = refreshed.refresh_token || state.refreshToken;
    state.expiresAt = refreshed.expires_at || nowSec + 3600;
    state.user = refreshed.user || state.user;
    await saveState();
  }

  return state.accessToken;
}

async function supabaseFetch(path, options = {}) {
  const token = await ensureValidAccessToken();
  const cleanUrl = state.supabaseUrl.replace(/\/+$/, '');

  const headers = {
    apikey: state.supabaseAnonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  return fetch(`${cleanUrl}${path}`, {
    ...options,
    headers,
  });
}

async function syncSupabaseData() {
  if (!state.user || !state.user.id) {
    const userRes = await supabaseFetch('/auth/v1/user', { method: 'GET' });
    if (userRes.ok) {
      state.user = await userRes.json();
    }
  }

  const decksRes = await supabaseFetch(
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
    const cardsRes = await supabaseFetch(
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

async function callGeminiJson(systemPrompt, userPrompt) {
  const apiKey = (state.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini API Key を設定してください。');
  }
  const model = state.geminiModel || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const makeBody = (withThinking) => {
    const generationConfig = {
      responseMimeType: 'application/json',
    };
    if (withThinking) {
      generationConfig.thinkingConfig = { thinkingLevel: 'minimal' };
    }
    return JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig,
    });
  };

  let res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: makeBody(true),
  });

  if (!res.ok && res.status === 400) {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: makeBody(false),
    });
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API エラー (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJson =
    parts.find((p) => !p.thought && typeof p.text === 'string')?.text || '{}';
  return JSON.parse(rawJson);
}

async function handleScanPage() {
  setMainError('');
  els.resultsHeader.classList.add('hidden');
  els.resultsList.innerHTML = '';

  if (!state.geminiApiKey || !state.supabaseUrl || !state.accessToken) {
    showView('settings');
    setSyncMessage('先に Tangoist タブとの連携設定を完了してください。', true);
    return;
  }

  els.scanPageBtn.disabled = true;
  els.loadingBox.classList.remove('hidden');
  els.loadingText.textContent = 'ページ本文とTangoistの既習語を照合中...';

  try {
    if (state.knownWords.length === 0 || state.decks.length === 0) {
      await syncSupabaseData();
    }

    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!activeTab || !activeTab.id || !/^https?:\/\//.test(activeTab.url || '')) {
      throw new Error('このページではテキストを抽出できません。英語のWeb記事を開いて実行してください。');
    }

    const injected = await chrome.scripting.executeScript({
      target: { tabId: activeTab.id },
      files: ['content.js'],
    });

    const pageData = injected && injected[0] && injected[0].result;
    if (!pageData || !pageData.text || pageData.text.trim().length < 2) {
      throw new Error('ページから英文テキストを取得できませんでした。');
    }

    const knownSet = new Set(state.knownWords);

    if (pageData.mode === 'word') {
      els.loadingText.textContent = `選択中の「${pageData.text}」をAI辞書で解析中...`;
      const systemPrompt = `あなたは英語学習者向けの優れた英和辞典編集者です。
指定された英単語・熟語について、文脈に即した辞書データをJSON形式で返してください。
出力スキーマ:
{
  "items": [
    {
      "displayWord": "見出し語（原形または標準表記）",
      "partOfSpeech": "品詞（例: 名詞 / 動詞）",
      "cefr": "CEFRレベル（A1/A2/B1/B2/C1/C2）",
      "meaningJa": "最も重要な日本語の意味（2〜3個まで簡潔に・カンマ区切り）",
      "nuanceJa": "コアイメージや使い分けの簡潔な解説（40文字以内目安）",
      "contextSnippet": "文脈フレーズ"
    }
  ]
}`;
      const userPrompt = `対象語: ${pageData.text}\n文脈: ${pageData.contextSentence || ''}`;
      const parsed = await callGeminiJson(systemPrompt, userPrompt);
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      state.extractedItems = items.map((it) => ({
        ...it,
        cefr: sanitizeCefr(it.cefr) || 'B2',
        alreadyKnown: knownSet.has(normalizeWord(it.displayWord)),
      }));
      activeCefrFilter = 'ALL';
      els.cefrFilterSelect.value = 'ALL';
      renderExtractedItems();
      return;
    }

    const relevantKnown = collectRelevantKnownWords(pageData.text, state.knownWords);
    els.loadingText.textContent = '既習語を除外して重要語を抽出中...';

    const systemPrompt = `あなたは英語語彙習得の専門家です。
与えられた英語記事のテキストから、学習価値のある未知語・重要語彙・熟語（CEFR B1〜C2）を最大 ${FIXED_MAX_WORDS} 個まで幅広くピックアップし、Tangoist単語帳用のJSONデータを生成してください。

【厳守ルール】
1. 簡単すぎる基礎語（A1〜A2レベル）や固有名詞は除外し、B1〜C2の重要語・学術語・熟語を漏れなく選んでください。
2. "displayWord" は必ず辞書の見出し語（動詞・名詞・形容詞などの原形）にしてください。
3. 以下の【除外リスト（すでに単語帳に登録済みの単語）】に含まれる単語（およびその活用形）は絶対に選ばないでください。
4. "cefr" は "B1", "B2", "C1", "C2" のいずれかを正確に判定して入れてください。
5. "meaningJa" は日本の学習者が暗記しやすい簡潔な日本語訳（2〜3個まで・カンマ区切り、最重要義を先頭）にしてください。
6. "nuanceJa" はコアイメージや語法・ニュアンスの超簡潔な解説（40文字以内目安）にしてください。
7. "contextSnippet" には記事内でその単語が実際に使われている短いフレーズ（8〜16語程度）を抜粋してください。
8. 出力は以下のJSONスキーマのみとしてください:
{
  "items": [
    {
      "displayWord": "conjecture",
      "partOfSpeech": "名詞",
      "cefr": "C1",
      "meaningJa": "推測, 予想, 仮説",
      "nuanceJa": "確証はないが正しいと推測される命題",
      "contextSnippet": "Most of them are expressed as conjectures..."
    }
  ]
}`;

    const exclusionText =
      relevantKnown.length > 0
        ? `\n\n【除外リスト（すでに単語帳に登録済みの単語）】\n${relevantKnown.join(', ')}`
        : '';

    const userPrompt = `記事タイトル: ${pageData.title}\n\n記事テキスト:\n${pageData.text}${exclusionText}`;

    const parsed = await callGeminiJson(systemPrompt, userPrompt);
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

    const seen = new Set();
    const filtered = [];
    for (const item of rawItems) {
      const norm = normalizeWord(item.displayWord);
      if (!norm || seen.has(norm) || knownSet.has(norm)) continue;
      seen.add(norm);
      filtered.push({
        displayWord: String(item.displayWord || norm).trim(),
        partOfSpeech: String(item.partOfSpeech || '').trim(),
        cefr: sanitizeCefr(item.cefr) || 'B2',
        meaningJa: String(item.meaningJa || '').trim(),
        nuanceJa: String(item.nuanceJa || '').trim(),
        contextSnippet: String(item.contextSnippet || '').trim(),
        alreadyKnown: false,
      });
    }

    state.extractedItems = filtered;
    activeCefrFilter = 'ALL';
    els.cefrFilterSelect.value = 'ALL';
    renderExtractedItems();
  } catch (err) {
    setMainError(err.message || '抽出中にエラーが発生しました。');
  } finally {
    els.loadingBox.classList.add('hidden');
    els.scanPageBtn.disabled = false;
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

  const res = await supabaseFetch('/rest/v1/decks', {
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

  if (!state.user || !state.user.id) {
    const userRes = await supabaseFetch('/auth/v1/user', { method: 'GET' });
    if (userRes.ok) state.user = await userRes.json();
  }

  const baseTime = Date.now();
  const cardsPayload = itemsToAdd.map((item, idx) => {
    const createdIso = new Date(baseTime + idx).toISOString();
    return {
      id: `card-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      user_id: state.user.id,
      deck_id: deckId,
      term: item.displayWord,
      definition: item.meaningJa,
      tts_provider: 'web-speech',
      front_audio_url: null,
      back_audio_url: null,
      fsrs: createInitialFSRS(createdIso),
      created_at: createdIso,
    };
  });

  let cardRes = await supabaseFetch('/rest/v1/cards', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(cardsPayload),
  });

  if (!cardRes.ok) {
    const minimalPayload = cardsPayload.map(
      ({ tts_provider, front_audio_url, back_audio_url, ...rest }) => rest
    );
    cardRes = await supabaseFetch('/rest/v1/cards', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(minimalPayload),
    });
    if (!cardRes.ok) {
      const errTxt = await cardRes.text();
      throw new Error(`カード保存失敗: ${errTxt}`);
    }
  }

  // dictionary_entries にCEFR付きで保存（cefrカラム未作成時は除外してリトライ）
  const dictPayloadWithCefr = itemsToAdd.map((item) => ({
    word: normalizeWord(item.displayWord),
    display_word: item.displayWord,
    part_of_speech: item.partOfSpeech,
    cefr: sanitizeCefr(item.cefr),
    meaning_ja: item.meaningJa,
    nuance_ja: item.nuanceJa,
  }));

  try {
    const dictRes = await supabaseFetch('/rest/v1/dictionary_entries?on_conflict=word', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(dictPayloadWithCefr),
    });

    if (!dictRes.ok) {
      const legacyDictPayload = dictPayloadWithCefr.map(({ cefr, ...rest }) => rest);
      await supabaseFetch('/rest/v1/dictionary_entries?on_conflict=word', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(legacyDictPayload),
      }).catch(() => {});
    }
  } catch (_) {}

  const knownSet = new Set(state.knownWords);
  itemsToAdd.forEach((item) => {
    item.alreadyKnown = true;
    const norm = normalizeWord(item.displayWord);
    if (norm) knownSet.add(norm);
  });
  state.knownWords = Array.from(knownSet);
  await saveState();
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

    const systemPrompt = `あなたは英語学習者向けの優れた英和辞典編集者です。
指定された英単語・熟語について、文脈に即した辞書データをJSON形式で返してください。
出力スキーマ:
{
  "items": [
    {
      "displayWord": "見出し語（原形または標準表記）",
      "partOfSpeech": "品詞（例: 名詞 / 動詞）",
      "cefr": "CEFRレベル（A1/A2/B1/B2/C1/C2）",
      "meaningJa": "最も重要な日本語の意味（2〜3個まで簡潔に・カンマ区切り）",
      "nuanceJa": "コアイメージや使い分けの簡潔な解説（40文字以内目安）",
      "contextSnippet": "文脈フレーズ"
    }
  ]
}`;
    const userPrompt = `対象語: ${rawWord}\n文脈: ${contextSentence}`;
    const parsed = await callGeminiJson(systemPrompt, userPrompt);
    const items = Array.isArray(parsed.items) ? parsed.items : [];
    if (items.length === 0) return;

    const knownSet = new Set(state.knownWords);
    const item = items[0];
    const norm = normalizeWord(item.displayWord || rawWord);

    const newEntry = {
      displayWord: String(item.displayWord || rawWord).trim(),
      partOfSpeech: String(item.partOfSpeech || '').trim(),
      cefr: sanitizeCefr(item.cefr) || 'B2',
      meaningJa: String(item.meaningJa || '').trim(),
      nuanceJa: String(item.nuanceJa || '').trim(),
      contextSnippet: String(item.contextSnippet || '').trim(),
      alreadyKnown: knownSet.has(norm),
    };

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