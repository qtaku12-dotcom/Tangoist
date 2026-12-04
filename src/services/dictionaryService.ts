import { supabase } from './supabase';
import type { AppSettings, DictionaryEntry } from '../types';

const LOCAL_DICT_KEY = 'tangoist_dictionary_cache';

export function normalizeDictionaryWord(raw: string): string {
  return raw
    .trim()
    .replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '')
    .toLowerCase();
}

function getLocalDictCache(): Record<string, DictionaryEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LOCAL_DICT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalDictEntry(entry: DictionaryEntry): void {
  try {
    const cache = getLocalDictCache();
    cache[entry.word] = entry;
    localStorage.setItem(LOCAL_DICT_KEY, JSON.stringify(cache));
  } catch {
    // 容量超過時は無視
  }
}

function mapDBToEntry(row: any): DictionaryEntry {
  return {
    word: row.word,
    displayWord: row.display_word || row.word,
    partOfSpeech: row.part_of_speech || '',
    meaningJa: row.meaning_ja || '',
    nuanceJa: row.nuance_ja || '',
    createdAt: row.created_at || new Date().toISOString(),
  };
}

export async function lookupWordWithGemini(
  rawWord: string,
  contextSentence: string,
  settings: AppSettings
): Promise<{ entry: DictionaryEntry; fromCache: boolean }> {
  const normalized = normalizeDictionaryWord(rawWord);
  if (!normalized) {
    throw new Error('有効な英単語を選択してください。');
  }

  // 1. ローカルキャッシュ検索
  const localCache = getLocalDictCache();
  if (localCache[normalized]) {
    return { entry: localCache[normalized], fromCache: true };
  }

  // 2. Supabase キャッシュ検索
  const { data: existingRow } = await supabase
    .from('dictionary_entries')
    .select('word, display_word, part_of_speech, meaning_ja, nuance_ja, created_at')
    .eq('word', normalized)
    .maybeSingle();

  if (existingRow) {
    const entry = mapDBToEntry(existingRow);
    saveLocalDictEntry(entry);
    return { entry, fromCache: true };
  }

  // 3. 未登録時のみ Gemini API で生成（見出し語・品詞・意味・一言コアイメージの4項目のみ）
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを登録してください。');
  }

  const systemPrompt = `あなたは英語学習者向けの優れた英和辞典編集者です。
指定された英単語（または熟語）について、日本の学習者が直感的に理解できる簡潔な辞書データをJSON形式で生成してください。
文脈（contextSentence）が与えられた場合は、その文脈での意味を最優先に含めつつ、単語の基本的な意味も簡潔にまとめてください。

【出力JSONスキーマ】
{
  "displayWord": "見出し語（原形または標準表記）",
  "partOfSpeech": "品詞（例: 形容詞 / 名詞）",
  "meaningJa": "最も重要な日本語の意味（2〜3個まで簡潔に・カンマ区切り）",
  "nuanceJa": "コアイメージや使い分けの超簡潔な解説（1文のみ・40文字以内目安）"
}`;

  const userPrompt = `単語: ${normalized}${
    contextSentence ? `\n文脈: ${contextSentence}` : ''
  }`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: 'minimal' },
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API エラー: ${errText}`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJson =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';
  const parsed = JSON.parse(rawJson);

  const entry: DictionaryEntry = {
    word: normalized,
    displayWord: String(parsed.displayWord || normalized).trim(),
    partOfSpeech: String(parsed.partOfSpeech || '').trim(),
    meaningJa: String(parsed.meaningJa || '意味を取得できませんでした').trim(),
    nuanceJa: String(parsed.nuanceJa || '').trim(),
    createdAt: new Date().toISOString(),
  };

  saveLocalDictEntry(entry);

  await supabase
    .from('dictionary_entries')
    .upsert(
      {
        word: entry.word,
        display_word: entry.displayWord,
        part_of_speech: entry.partOfSpeech,
        meaning_ja: entry.meaningJa,
        nuance_ja: entry.nuanceJa,
      },
      { onConflict: 'word' }
    )
    .then(({ error }) => {
      if (error) console.warn('Supabase辞書保存スキップ:', error.message);
    });

  return { entry, fromCache: false };
}
