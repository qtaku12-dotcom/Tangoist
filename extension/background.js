const STORAGE_KEY = 'tangoist_clipper_config_v1';

const enableSidePanel = () => {
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) => console.error('SidePanel error:', error));
};

enableSidePanel();
chrome.runtime.onInstalled.addListener(enableSidePanel);
chrome.runtime.onStartup.addListener(enableSidePanel);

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

async function loadConfig() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return stored?.[STORAGE_KEY] || {};
}

async function saveConfig(config) {
  await chrome.storage.local.set({ [STORAGE_KEY]: config });
}

async function ensureValidToken(config) {
  const cleanUrl = (config.supabaseUrl || '').replace(/\/+$/, '');
  if (!cleanUrl || !config.supabaseAnonKey || !config.accessToken) {
    throw new Error('サイドパネルの設定画面で Tangoist と連携してください。');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (config.expiresAt && nowSec > config.expiresAt - 60 && config.refreshToken) {
    const res = await fetch(`${cleanUrl}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        apikey: config.supabaseAnonKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refresh_token: config.refreshToken }),
    });
    if (!res.ok) {
      throw new Error('セッション期限切れです。サイドパネルから再取得してください。');
    }
    const refreshed = await res.json();
    config.accessToken = refreshed.access_token;
    config.refreshToken = refreshed.refresh_token || config.refreshToken;
    config.expiresAt = refreshed.expires_at || nowSec + 3600;
    config.user = refreshed.user || config.user;
    await saveConfig(config);
  }
  return config.accessToken;
}

// Gemini API で1単語を辞書検索
async function lookupWordWithGemini(word, contextSentence = '') {
  const config = await loadConfig();
  const apiKey = (config.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('Gemini API Key が未設定です。サイドパネルで設定してください。');
  }

  const model = config.geminiModel || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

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
      "nuanceJa": "コアイメージや使い分けの簡潔な解説（40文字以内目安）"
    }
  ]
}`;
  const userPrompt = `対象語: ${word}\n文脈: ${contextSentence}`;

  const makeBody = (withThinking) => {
    const generationConfig = { responseMimeType: 'application/json' };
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
    throw new Error(`Gemini API エラー (${res.status})`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJson = parts.find((p) => !p.thought && typeof p.text === 'string')?.text || '{}';
  const parsed = JSON.parse(rawJson);
  const item = Array.isArray(parsed.items) ? parsed.items[0] : null;
  if (!item) {
    throw new Error('意味が見つかりませんでした。');
  }

  const knownSet = new Set(config.knownWords || []);
  const norm = normalizeWord(item.displayWord || word);

  return {
    displayWord: String(item.displayWord || word).trim(),
    partOfSpeech: String(item.partOfSpeech || '').trim(),
    cefr: sanitizeCefr(item.cefr) || 'B2',
    meaningJa: String(item.meaningJa || '').trim(),
    nuanceJa: String(item.nuanceJa || '').trim(),
    alreadyKnown: knownSet.has(norm),
  };
}

// Supabase（Tangoist）に単語を追加
async function addWordToSupabase(item) {
  const config = await loadConfig();
  const token = await ensureValidToken(config);
  const cleanUrl = config.supabaseUrl.replace(/\/+$/, '');
  const headers = {
    apikey: config.supabaseAnonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  if (!config.user || !config.user.id) {
    const userRes = await fetch(`${cleanUrl}/auth/v1/user`, { headers });
    if (userRes.ok) {
      config.user = await userRes.json();
    }
  }

  let deckId = config.selectedDeckId;
  if (!deckId || deckId === '__auto_create__' || deckId === '__new_deck__') {
    if (config.decks && config.decks.length > 0) {
      deckId = config.decks[0].id;
    } else {
      throw new Error('保存先のデッキが見つかりません。サイドパネルを開いて同期してください。');
    }
  }

  const nowIso = new Date().toISOString();
  const cardPayload = [
    {
      id: `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      user_id: config.user.id,
      deck_id: deckId,
      term: item.displayWord,
      definition: item.meaningJa,
      tts_provider: 'web-speech',
      front_audio_url: null,
      back_audio_url: null,
      fsrs: createInitialFSRS(nowIso),
      created_at: nowIso,
    },
  ];

  let cardRes = await fetch(`${cleanUrl}/rest/v1/cards`, {
    method: 'POST',
    headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(cardPayload),
  });

  if (!cardRes.ok) {
    const minimalPayload = cardPayload.map(
      ({ tts_provider, front_audio_url, back_audio_url, ...rest }) => rest
    );
    cardRes = await fetch(`${cleanUrl}/rest/v1/cards`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(minimalPayload),
    });
    if (!cardRes.ok) {
      const errTxt = await cardRes.text();
      throw new Error(`保存失敗: ${errTxt}`);
    }
  }

  // dictionary_entries にも保存（cefrカラム未作成時は除外してリトライ）
  const baseDictEntry = {
    word: normalizeWord(item.displayWord),
    display_word: item.displayWord,
    part_of_speech: item.partOfSpeech || '',
    meaning_ja: item.meaningJa || '',
    nuance_ja: item.nuanceJa || '',
  };

  try {
    const dictRes = await fetch(`${cleanUrl}/rest/v1/dictionary_entries?on_conflict=word`, {
      method: 'POST',
      headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([{ ...baseDictEntry, cefr: sanitizeCefr(item.cefr) }]),
    });

    if (!dictRes.ok) {
      await fetch(`${cleanUrl}/rest/v1/dictionary_entries?on_conflict=word`, {
        method: 'POST',
        headers: { ...headers, Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([baseDictEntry]),
      }).catch(() => {});
    }
  } catch (_) {}

  // ローカルの既習語リストにも反映
  const knownSet = new Set(config.knownWords || []);
  const norm = normalizeWord(item.displayWord);
  if (norm) knownSet.add(norm);
  config.knownWords = Array.from(knownSet);
  await saveConfig(config);

  return { ok: true };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.action === 'lookupWord' && message.word) {
    lookupWordWithGemini(message.word, message.contextSentence || '')
      .then((item) => sendResponse({ ok: true, item }))
      .catch((err) => sendResponse({ ok: false, error: err.message || '検索エラー' }));
    return true;
  }

  if (message?.action === 'addWord' && message.item) {
    addWordToSupabase(message.item)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err.message || '保存エラー' }));
    return true;
  }
});
