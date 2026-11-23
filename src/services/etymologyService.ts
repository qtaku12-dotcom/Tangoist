import { supabase } from './supabase';
import { PREFIX_MASTER, SUFFIX_MASTER, AFFIX_MAP } from '../data/affixMaster';
import type { AppSettings, EtymologyData, Flashcard } from '../types';

const VALID_PREFIX_IDS = new Set(PREFIX_MASTER.map((p) => p.id));
const VALID_SUFFIX_IDS = new Set(SUFFIX_MASTER.map((s) => s.id));

function buildSystemPrompt(): string {
  const prefixListStr = PREFIX_MASTER.map(
    (p) => `- ${p.id}: ${p.forms.join(', ')} (${p.meaning})`
  ).join('\n');

  const suffixListStr = SUFFIX_MASTER.map(
    (s) => `- ${s.id}: ${s.forms.join(', ')} [${s.pos}] (${s.meaning})`
  ).join('\n');

  return `あなたは英語学・形態素解析の専門家です。与えられた英単語（および日本語定義）を語源的に分解し、必ず指定されたJSONフォーマットのみで出力してください。

【解析ルール】
1. isAnalyzable:
   - ラテン語・ギリシャ語由来の複合語や、接頭辞・語根・接尾辞に意味のある分解ができる場合は true。
   - ゲルマン語由来の基礎語（例: water, dog, happy, dwindle）や固有名詞・略語など、無理に分解すると民間語源（こじつけ）になる単語は false にし、prefixes/roots/suffixes は空配列にする。
2. lemma と inflections:
   - lemma には辞書見出し語（原形）を入れる。
   - inflections には、その単語の主要な活用形（複数形、三人称単数現在、過去形、過去分詞、現在分詞、比較級・最上級など）を重複なく配列で入れる（原形自体は含めない）。
3. prefixIds と suffixIds:
   - 以下の許可リストから該当する ID のみを選ぶこと。リストにないものは絶対に出力しないこと。
4. roots（語根）:
   - canonicalKey: 異形態（スペル変化）を統合した代表表記を英小文字・スラッシュ区切りで出力すること（例: "cap / cept / ceiv / cip", "pon / pos", "ten / tin / tain", "vert / vers", "tract", "spect", "struct", "dict", "mort", "morph"）。
   - surfaceForm: その単語の中で実際に使われている語根部分の綴り（例: intercept なら "cept"）。
   - meaning: 日本語で簡潔なコア意味（例: "掴む、取る"）。
   - origin: "Latin" | "Greek" | "Old English" など。
5. nuanceNote:
   - パーツの意味がどう組み合わさって現在の日本語訳につながるかを1文（40文字以内）で簡潔に説明する。

【許可された prefixIds 一覧】
${prefixListStr}

【許可された suffixIds 一覧】
${suffixListStr}

【出力JSONスキーマ】
{
  "isAnalyzable": boolean,
  "lemma": string,
  "inflections": string[],
  "prefixIds": string[],
  "roots": [
    {
      "canonicalKey": string,
      "surfaceForm": string,
      "meaning": string,
      "origin": string
    }
  ],
  "suffixIds": string[],
  "nuanceNote": string
}`;
}

/**
 * LLMを呼び出して単一の英単語を形態素解析する
 */
export async function analyzeWordEtymology(
  term: string,
  definition: string,
  settings: AppSettings
): Promise<EtymologyData> {
  const provider =
    settings.llmProvider || (settings.geminiApiKey ? 'gemini' : 'openai');
  const systemPrompt = buildSystemPrompt();
  const userPrompt = `単語: "${term}"\n日本語定義: "${definition}"`;

  let rawJsonText = '';

  if (provider === 'gemini') {
    const apiKey = settings.geminiApiKey?.trim();
    if (!apiKey) throw new Error('Gemini APIキーが設定されていません');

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
            temperature: 0.1,
          },
        }),
      }
    );

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Gemini API エラー: ${err}`);
    }

    const data = await res.json();
    rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  } else {
    const apiKey = settings.openaiApiKey?.trim();
    if (!apiKey) throw new Error('OpenAI APIキーが設定されていません');

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`OpenAI API エラー: ${err}`);
    }

    const data = await res.json();
    rawJsonText = data.choices?.[0]?.message?.content || '{}';
  }

  const parsed = JSON.parse(rawJsonText);

  // マスター辞書に存在しない不正なIDをサニタイズして排除
  const sanitizedPrefixIds = Array.isArray(parsed.prefixIds)
    ? parsed.prefixIds.filter((id: string) => VALID_PREFIX_IDS.has(id))
    : [];

  const sanitizedSuffixIds = Array.isArray(parsed.suffixIds)
    ? parsed.suffixIds.filter((id: string) => VALID_SUFFIX_IDS.has(id))
    : [];

  const sanitizedRoots = Array.isArray(parsed.roots)
    ? parsed.roots.map((r: any) => ({
        canonicalKey: String(r.canonicalKey || '').toLowerCase().trim(),
        surfaceForm: String(r.surfaceForm || '').toLowerCase().trim(),
        meaning: String(r.meaning || '').trim(),
        origin: r.origin ? String(r.origin).trim() : undefined,
      }))
    : [];

  return {
    isAnalyzable: Boolean(parsed.isAnalyzable),
    lemma: String(parsed.lemma || term).toLowerCase().trim(),
    inflections: Array.isArray(parsed.inflections)
      ? parsed.inflections.map((w: string) => String(w).toLowerCase().trim())
      : [],
    prefixIds: sanitizedPrefixIds,
    roots: sanitizedRoots,
    suffixIds: sanitizedSuffixIds,
    nuanceNote: parsed.nuanceNote ? String(parsed.nuanceNote).trim() : undefined,
  };
}

/**
 * 語根マスターテーブル（morphemes）へ初回のみ登録し、既存マスターがあればその説明を正として返す
 */
async function syncRootMasterAndNormalize(
  etymology: EtymologyData,
  userId: string
): Promise<EtymologyData> {
  if (!etymology.isAnalyzable || etymology.roots.length === 0) {
    return etymology;
  }

  const normalizedRoots = [];

  for (const root of etymology.roots) {
    if (!root.canonicalKey) continue;

    // すでに同じ canonicalKey が登録されているか検索
    const { data: existing } = await supabase
      .from('morphemes')
      .select('meaning, origin')
      .eq('user_id', userId)
      .eq('type', 'root')
      .eq('canonical_key', root.canonicalKey)
      .maybeSingle();

    if (existing) {
      // 既存のマスター説明文を採用して統一
      normalizedRoots.push({
        ...root,
        meaning: existing.meaning,
        origin: existing.origin || root.origin,
      });
    } else {
      // 初回登場時のみマスターへINSERT
      await supabase.from('morphemes').insert({
        user_id: userId,
        canonical_key: root.canonicalKey,
        type: 'root',
        meaning: root.meaning,
        origin: root.origin,
      });
      normalizedRoots.push(root);
    }
  }

  return {
    ...etymology,
    roots: normalizedRoots,
  };
}

/**
 * 単一カードの語源解析を実行し、Supabase と更新済みカードオブジェクトを返す
 */
export async function enrichCardWithEtymology(
  card: Flashcard,
  settings: AppSettings
): Promise<Flashcard> {
  const rawEtymology = await analyzeWordEtymology(
    card.term,
    card.definition,
    settings
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const finalEtymology = user
    ? await syncRootMasterAndNormalize(rawEtymology, user.id)
    : rawEtymology;

  if (user) {
    await supabase
      .from('cards')
      .update({ etymology: finalEtymology })
      .eq('id', card.id)
      .eq('user_id', user.id);
  }

  return {
    ...card,
    etymology: finalEtymology,
  };
}

/**
 * UI表示用のラベル変換ヘルパー
 */
export function getAffixLabel(id: string): string {
  const def = AFFIX_MAP.get(id);
  return def ? `${def.label} (${def.meaning})` : id;
}
