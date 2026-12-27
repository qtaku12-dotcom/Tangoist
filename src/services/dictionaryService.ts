import { supabase } from './supabase';
import type { AppSettings, DictionaryEntry, StoryCefrLevelType } from '../types';

const CEFR_CACHE_TTL_MS = 30_000;
const cefrListeners = new Set<() => void>();
let cachedCefrMap: Record<string, StoryCefrLevelType> | null = null;
let lastCefrFetchAt = 0;
let inFlightCefrPromise: Promise<Record<string, StoryCefrLevelType>> | null = null;

export function normalizeDictionaryWord(raw: string): string {
  return raw
    .trim()
    .replace(/^[^A-Za-z'-]+|[^A-Za-z'-]+$/g, '')
    .toLowerCase();
}

export function sanitizeCefrLevel(raw: unknown): StoryCefrLevelType | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = raw.toUpperCase().match(/\b(A1|A2|B1|B2|C1|C2)\b/);
  return match ? (match[1] as StoryCefrLevelType) : undefined;
}

function notifyCefrListeners(): void {
  cefrListeners.forEach((listener) => listener());
}

function updateCefrCacheEntry(word: string, cefr: StoryCefrLevelType): void {
  const normalized = normalizeDictionaryWord(word);
  if (!normalized) return;
  if (!cachedCefrMap) {
    cachedCefrMap = {};
  }
  if (cachedCefrMap[normalized] === cefr) return;
  cachedCefrMap = { ...cachedCefrMap, [normalized]: cefr };
  notifyCefrListeners();
}

export function getCachedDictionaryCefrMap(): Record<string, StoryCefrLevelType> {
  return cachedCefrMap ?? {};
}

export function subscribeDictionaryCefrMap(listener: () => void): () => void {
  cefrListeners.add(listener);
  return () => {
    cefrListeners.delete(listener);
  };
}

export function getCardCefr(
  term: string,
  cefrMap: Record<string, StoryCefrLevelType>
): StoryCefrLevelType | undefined {
  const normalized = normalizeDictionaryWord(term);
  if (!normalized) return undefined;
  return cefrMap[normalized];
}

export async function loadDictionaryCefrMap(
  forceRefresh = false
): Promise<Record<string, StoryCefrLevelType>> {
  if (
    !forceRefresh &&
    cachedCefrMap &&
    Date.now() - lastCefrFetchAt < CEFR_CACHE_TTL_MS
  ) {
    return cachedCefrMap;
  }

  if (inFlightCefrPromise) {
    return inFlightCefrPromise;
  }

  inFlightCefrPromise = (async () => {
    const PAGE_SIZE = 1000;
    let from = 0;
    const nextMap: Record<string, StoryCefrLevelType> = {};

    try {
      while (true) {
        const { data, error } = await supabase
          .from('dictionary_entries')
          .select('word, cefr')
          .order('word', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error) {
          console.warn('dictionary_entries CEFR取得スキップ:', error.message);
          return cachedCefrMap ?? {};
        }

        if (!data || data.length === 0) break;

        for (const row of data) {
          const level = sanitizeCefrLevel(row.cefr);
          const norm = normalizeDictionaryWord(String(row.word || ''));
          if (norm && level) {
            nextMap[norm] = level;
          }
        }

        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      cachedCefrMap = nextMap;
      lastCefrFetchAt = Date.now();
      notifyCefrListeners();
      return cachedCefrMap;
    } finally {
      inFlightCefrPromise = null;
    }
  })();

  return inFlightCefrPromise;
}

function mapDBToEntry(row: any): DictionaryEntry {
  return {
    word: row.word,
    displayWord: row.display_word || row.word,
    partOfSpeech: row.part_of_speech || '',
    cefr: sanitizeCefrLevel(row.cefr),
    meaningJa: row.meaning_ja || '',
    nuanceJa: row.nuance_ja || '',
    createdAt: row.created_at || new Date().toISOString(),
  };
}

async function estimateCefrWithGemini(
  normalizedWord: string,
  contextSentence: string,
  apiKey: string
): Promise<StoryCefrLevelType | undefined> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: {
          parts: [
            {
              text: 'あなたは英語語彙レベル判定の専門家です。与えられた英単語・熟語のCEFRレベルを判定し、{"cefr":"B2"} のJSON形式のみで返してください。値は A1, A2, B1, B2, C1, C2 のいずれか1つにしてください。',
            },
          ],
        },
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `単語: ${normalizedWord}${
                  contextSentence ? `\n文脈: ${contextSentence}` : ''
                }`,
              },
            ],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: 'minimal' },
        },
      }),
    }
  );

  if (!res.ok) return undefined;
  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJson =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';
  const parsed = JSON.parse(rawJson);
  return sanitizeCefrLevel(parsed.cefr);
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

  // 1. Supabase キャッシュ検索（cefrカラム未作成環境でも動作するようフォールバック）
  let existingRow: any = null;
  const { data: rowWithCefr, error: selectErr } = await supabase
    .from('dictionary_entries')
    .select(
      'word, display_word, part_of_speech, cefr, meaning_ja, nuance_ja, created_at'
    )
    .eq('word', normalized)
    .maybeSingle();

  if (selectErr) {
    const { data: legacyRow } = await supabase
      .from('dictionary_entries')
      .select(
        'word, display_word, part_of_speech, meaning_ja, nuance_ja, created_at'
      )
      .eq('word', normalized)
      .maybeSingle();
    existingRow = legacyRow;
  } else {
    existingRow = rowWithCefr;
  }

  if (existingRow) {
    const mapped = mapDBToEntry(existingRow);

    // 既存辞書データにCEFRが未設定の場合のみ、APIキーがあればCEFRを自動補完して保存
    const apiKey = settings.geminiApiKey?.trim();
    if (!mapped.cefr && !selectErr && apiKey) {
      try {
        const estimated = await estimateCefrWithGemini(
          normalized,
          contextSentence,
          apiKey
        );
        if (estimated) {
          mapped.cefr = estimated;
          await supabase
            .from('dictionary_entries')
            .update({ cefr: estimated })
            .eq('word', normalized);
        }
      } catch (err) {
        console.warn('CEFR補完スキップ:', err);
      }
    }

    if (mapped.cefr) {
      updateCefrCacheEntry(mapped.word, mapped.cefr);
    }

    return { entry: mapped, fromCache: true };
  }

  // 2. 未登録時のみ Gemini API で生成（見出し語・品詞・CEFR・意味・一言コアイメージ）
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
  "cefr": "CEFRレベル（A1/A2/B1/B2/C1/C2のいずれか1つ）",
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
    cefr: sanitizeCefrLevel(parsed.cefr),
    meaningJa: String(parsed.meaningJa || '意味を取得できませんでした').trim(),
    nuanceJa: String(parsed.nuanceJa || '').trim(),
    createdAt: new Date().toISOString(),
  };

  if (entry.cefr) {
    updateCefrCacheEntry(entry.word, entry.cefr);
  }

  const { error: upsertErr } = await supabase
    .from('dictionary_entries')
    .upsert(
      {
        word: entry.word,
        display_word: entry.displayWord,
        part_of_speech: entry.partOfSpeech,
        cefr: entry.cefr ?? null,
        meaning_ja: entry.meaningJa,
        nuance_ja: entry.nuanceJa,
      },
      { onConflict: 'word' }
    );

  if (upsertErr) {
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
  }

  return { entry, fromCache: false };
}
