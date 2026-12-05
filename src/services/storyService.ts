import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryLengthType,
  StoryModelType,
  StoryTTSProviderType,
} from '../types';

export async function generateStoryFromCards(
  cards: Flashcard[],
  model: StoryModelType,
  length: StoryLengthType,
  wordCount: number,
  ttsProvider: StoryTTSProviderType,
  settings: AppSettings
): Promise<GeneratedStory> {
  if (cards.length === 0) {
    throw new Error('単語が登録されていません。先に単語を追加してください。');
  }

  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }

  const targetWords = Math.max(
    30,
    Math.min(2000, Math.round(Number(length) || 150))
  );
  const targetPickCount = Math.max(
    1,
    Math.min(cards.length, Math.round(Number(wordCount) || 5))
  );

  // シャッフルして指定個数の単語をピックアップ
  const shuffled = [...cards].sort(() => Math.random() - 0.5);
  const pickedCards = shuffled.slice(0, targetPickCount);
  const wordListStr = pickedCards
    .map((c) => `- ${c.term} (${c.definition})`)
    .join('\n');

  const systemPrompt = `あなたは英語学習者向けの優れた短編小説・エッセイ作家です。
与えられた英単語リストを自然な形で織り込み、読み手が先を知りたくなるような魅力的で一貫性のある英語のストーリーを作成してください。

【作成ルール】
1. 長さの目安: 約${targetWords}語前後の英文にすること。
2. ストーリー性最優先: 導入・展開・余韻（または小さな発見やオチ）のある自然な物語構成にすること。単語を無理やり詰め込んで不自然な文脈にするくらいなら、リストの8割程度の単語を使うだけでも構わない。
3. 自然な反復: リスト内の特に重要な1〜2語は、物語の中で異なる文脈・場面で2回自然に登場させるとより良い。
4. シャドーイングとリーディングに適した、リズムが良く生き生きとした現代英語にすること。
5. 1文ごとに正確な英文（en）と自然な日本語訳（ja）のペアに分割して出力すること。
6. 必ず以下のJSONフォーマットのみで出力すること。

【出力JSONスキーマ】
{
  "titleEn": "英語タイトル",
  "titleJa": "日本語タイトル",
  "usedTerms": ["実際に使用したリスト内の単語（原形）"],
  "sentences": [
    {
      "en": "1文目の英語。",
      "ja": "1文目の自然な日本語訳。"
    }
  ]
}`;

  const userPrompt = `以下の登録単語を活かして、魅力的なストーリーを作成してください:\n${wordListStr}`;

  const thinkingLevel =
    model === 'gemini-3.5-flash-lite'
      ? 'minimal'
      : model === 'gemini-4-carbon'
      ? 'medium'
      : 'low';

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel },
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
  const rawJsonText =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';

  const parsed = JSON.parse(rawJsonText);
  const sentences = Array.isArray(parsed.sentences)
    ? parsed.sentences
        .filter((s: any) => s?.en && s?.ja)
        .map((s: any) => ({
          en: String(s.en).trim(),
          ja: String(s.ja).trim(),
        }))
    : [];

  if (sentences.length === 0) {
    throw new Error('ストーリーの生成結果が空でした。もう一度お試しください。');
  }

  return {
    id: `story-${Date.now()}`,
    titleEn: String(parsed.titleEn || 'Untitled Story').trim(),
    titleJa: String(parsed.titleJa || '無題のストーリー').trim(),
    sentences,
    usedTerms: Array.isArray(parsed.usedTerms)
      ? parsed.usedTerms.map((t: any) => String(t))
      : pickedCards.map((c) => c.term),
    model,
    length: targetWords,
    ttsProvider,
    createdAt: new Date().toISOString(),
  };
}
