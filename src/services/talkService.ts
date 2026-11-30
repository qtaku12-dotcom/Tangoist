// src/services/talkService.ts
import type {
  AppSettings,
  Flashcard,
  StoryModelType,
  TalkChoice,
  TalkQuestion,
} from '../types';

function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export async function generateTalkQuestion(
  card: Flashcard,
  model: StoryModelType,
  settings: AppSettings
): Promise<TalkQuestion> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }

  const systemPrompt = `あなたは英語学習アプリのチャットパートナーです。
指定された英単語（targetWord）を自然な文脈で含んだ、LINEやチャットのような親しみやすい英語メッセージ（1〜2文）を1つ作成してください。
さらに、そのメッセージに対する「自分の返答（英文）」の4択問題を作成してください。

【作成ルール】
1. partnerEn には必ず指定された英単語（活用形への変化は可）を自然な形で含めること。
2. LINEのチャットのように自然でリアルな日常・ビジネス・友人間の口語表現にすること。
3. choices は必ず4つ作成し、そのうち1つだけ（isCorrect: true）を文脈・単語の意味を正しく理解した自然な返答にすること。
4. 残り3つ（isCorrect: false）は、文法的に自然だが文脈や対象単語の意味を取り違えている紛らわしい誤答にすること。
5. 必ず以下のJSONスキーマのみで出力すること。

【出力JSONスキーマ】
{
  "partnerEn": "相手から届くターゲット単語を含んだ英文メッセージ",
  "partnerJa": "partnerEnの自然な日本語訳",
  "choices": [
    {
      "en": "返答の英文（1文）",
      "ja": "その返答の日本語訳",
      "isCorrect": true
    },
    {
      "en": "ダミー返答1の英文",
      "ja": "ダミー返答1の日本語訳",
      "isCorrect": false
    },
    {
      "en": "ダミー返答2の英文",
      "ja": "ダミー返答2の日本語訳",
      "isCorrect": false
    },
    {
      "en": "ダミー返答3の英文",
      "ja": "ダミー返答3の日本語訳",
      "isCorrect": false
    }
  ],
  "explanationJa": "ターゲット単語の意味と正解の返答が自然である理由の簡潔な解説（1〜2文）"
}`;

  const userPrompt = `ターゲット単語: ${card.term}\n意味: ${card.definition}`;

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

  const rawChoices: TalkChoice[] = Array.isArray(parsed.choices)
    ? parsed.choices.slice(0, 4).map((c: any) => ({
        en: String(c?.en || '').trim(),
        ja: String(c?.ja || '').trim(),
        isCorrect: Boolean(c?.isCorrect),
      }))
    : [];

  if (!parsed.partnerEn || rawChoices.length < 4) {
    throw new Error('トーク問題の生成に失敗しました。もう一度お試しください。');
  }

  if (!rawChoices.some((c) => c.isCorrect)) {
    rawChoices[0].isCorrect = true;
  }

  const nowIso = new Date().toISOString();

  return {
    id: `talk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    targetCard: {
      id: card.id,
      deckId: card.deckId,
      term: card.term,
      definition: card.definition,
    },
    partnerEn: String(parsed.partnerEn).trim(),
    partnerJa: String(parsed.partnerJa || '').trim(),
    choices: shuffleArray(rawChoices),
    explanationJa: String(parsed.explanationJa || '').trim(),
    createdAt: nowIso,
  };
}
