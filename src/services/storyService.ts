import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryLengthType,
  StoryModelType,
} from '../types';

const LENGTH_CONFIG: Record<
  StoryLengthType,
  { wordRange: string; wordPickCount: number; label: string }
> = {
  short: { wordRange: '70〜100語程度（4〜6文）', wordPickCount: 6, label: '短め' },
  medium: { wordRange: '140〜180語程度（8〜11文）', wordPickCount: 10, label: '標準' },
  long: { wordRange: '240〜300語程度（13〜18文）', wordPickCount: 15, label: '長め' },
};

export async function generateStoryFromCards(
  cards: Flashcard[],
  model: StoryModelType,
  length: StoryLengthType,
  settings: AppSettings
): Promise<GeneratedStory> {
  if (cards.length === 0) {
    throw new Error('単語が登録されていません。先に単語を追加してください。');
  }

  const config = LENGTH_CONFIG[length];

  // シャッフルして指定個数の単語をピックアップ
  const shuffled = [...cards].sort(() => Math.random() - 0.5);
  const pickedCards = shuffled.slice(0, Math.min(cards.length, config.wordPickCount));
  const wordListStr = pickedCards
    .map((c) => `- ${c.term} (${c.definition})`)
    .join('\n');

  const systemPrompt = `あなたは英語学習者向けのプロのストーリー・エッセイ作家です。
与えられた英単語リストを自然な文脈で組み込み、読みやすく知的好奇心をそそる英語のストーリー（またはコラム）を作成してください。

【作成ルール】
1. 長さの目安: ${config.wordRange}
2. 与えられた単語リストの単語をできるだけ自然な形で文中に含めること（活用形への変化はOK）。
3. シャドーイングとリーディングに適した、自然で明快な現代英語にすること。
4. 1文ごとに正確な英文（en）と自然な日本語訳（ja）のペアに分割して出力すること。
5. 必ず以下のJSONフォーマットのみで出力すること。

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

  const userPrompt = `以下の登録単語を使ってストーリーを作成してください:\n${wordListStr}`;

  let rawJsonText = '';

  if (model === 'gemini-flash') {
    const apiKey = settings.geminiApiKey?.trim();
    if (!apiKey) {
      throw new Error('設定画面で Gemini APIキーを設定してください。');
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.7,
          },
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Gemini API エラー: ${errText}`);
    }

    const data = await res.json();
    rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  } else {
    const apiKey = settings.openaiApiKey?.trim();
    if (!apiKey) {
      throw new Error('設定画面（音声のTTS APIキー欄）に OpenAI APIキー（sk-...）を設定してください。');
    }

    const openaiModel = model === 'gpt-4o' ? 'gpt-4o' : 'gpt-4o-mini';

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: openaiModel,
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI API エラー: ${errText}`);
    }

    const data = await res.json();
    rawJsonText = data.choices?.[0]?.message?.content || '{}';
  }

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
    length,
    createdAt: new Date().toISOString(),
  };
}
