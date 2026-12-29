// Tangoist Clipper - 共通ユーティリティ・認証・Gemini・Supabaseヘルパー

const STORAGE_KEY = 'tangoist_clipper_config_v1';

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

async function loadClipperConfig() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return stored?.[STORAGE_KEY] || {};
}

async function saveClipperConfig(config) {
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
    await saveClipperConfig(config);
  }
  return config.accessToken;
}

async function supabaseRequest(config, path, options = {}) {
  const token = await ensureValidToken(config);
  const cleanUrl = (config.supabaseUrl || '').replace(/\/+$/, '');
  const headers = {
    apikey: config.supabaseAnonKey,
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  return fetch(`${cleanUrl}${path}`, { ...options, headers });
}

async function callGeminiJson(config, systemPrompt, userPrompt) {
  const apiKey = (config.geminiApiKey || '').trim();
  if (!apiKey) {
    throw new Error('Gemini API Key が未設定です。サイドパネルで設定してください。');
  }
  const model = config.geminiModel || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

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
    const errText = await res.text();
    throw new Error(`Gemini API エラー (${res.status}): ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJson = parts.find((p) => !p.thought && typeof p.text === 'string')?.text || '{}';
  return JSON.parse(rawJson);
}

const SINGLE_WORD_SYSTEM_PROMPT = `あなたは英語学習者向けの優れた英和辞典編集者です。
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

async function lookupWordWithGeminiShared(config, word, contextSentence = '') {
  const userPrompt = `対象語: ${word}\n文脈: ${contextSentence}`;
  const parsed = await callGeminiJson(config, SINGLE_WORD_SYSTEM_PROMPT, userPrompt);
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
    contextSnippet: String(item.contextSnippet || '').trim(),
    alreadyKnown: knownSet.has(norm),
  };
}

/**
 * 1単語・複数単語をまとめて Supabase (cards + dictionary_entries) へ保存
 */
async function saveWordsToSupabase(config, itemsToAdd, targetDeckId) {
  if (!itemsToAdd || itemsToAdd.length === 0) return { ok: true };

  await ensureValidToken(config);

  if (!config.user || !config.user.id) {
    const userRes = await supabaseRequest(config, '/auth/v1/user', { method: 'GET' });
    if (userRes.ok) {
      config.user = await userRes.json();
    }
  }

  const deckId = targetDeckId || config.selectedDeckId;
  if (!deckId || deckId === '__auto_create__' || deckId === '__new_deck__') {
    throw new Error('保存先のデッキが見つかりません。サイドパネルを開いて同期してください。');
  }

  const baseTime = Date.now();
  const cardsPayload = itemsToAdd.map((item, idx) => {
    const createdIso = new Date(baseTime + idx).toISOString();
    return {
      id: `card-${baseTime}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      user_id: config.user.id,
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

  let cardRes = await supabaseRequest(config, '/rest/v1/cards', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(cardsPayload),
  });

  if (!cardRes.ok) {
    const minimalPayload = cardsPayload.map(
      ({ tts_provider, front_audio_url, back_audio_url, ...rest }) => rest
    );
    cardRes = await supabaseRequest(config, '/rest/v1/cards', {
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
    part_of_speech: item.partOfSpeech || '',
    cefr: sanitizeCefr(item.cefr),
    meaning_ja: item.meaningJa || '',
    nuance_ja: item.nuanceJa || '',
  }));

  try {
    const dictRes = await supabaseRequest(
      config,
      '/rest/v1/dictionary_entries?on_conflict=word',
      {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(dictPayloadWithCefr),
      }
    );

    if (!dictRes.ok) {
      const legacyDictPayload = dictPayloadWithCefr.map(({ cefr, ...rest }) => rest);
      await supabaseRequest(config, '/rest/v1/dictionary_entries?on_conflict=word', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(legacyDictPayload),
      }).catch(() => {});
    }
  } catch (_) {}

  // ローカルの既習語リストにも反映
  const knownSet = new Set(config.knownWords || []);
  itemsToAdd.forEach((item) => {
    item.alreadyKnown = true;
    const norm = normalizeWord(item.displayWord);
    if (norm) knownSet.add(norm);
  });
  config.knownWords = Array.from(knownSet);
  await saveClipperConfig(config);

  return { ok: true };
}
