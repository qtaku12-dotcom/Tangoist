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

export interface PreviousTalkTurn {
  partnerEn: string;
  userReplyEn: string;
  wasCorrect: boolean;
  prevTargetWord: string;
  prevTargetDefinition: string;
}

export async function generateTalkQuestion(
  card: Flashcard,
  model: StoryModelType,
  settings: AppSettings,
  previousTurn?: PreviousTalkTurn
): Promise<TalkQuestion> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }

  const systemPrompt = `You are a friendly, natural English chat partner on a messaging app.
Your chat messages ("partnerEn") and reply choices ("choices") MUST be in natural, casual English. NEVER include meta-explanations.

【Your Task】
1. If there is a previous message exchange:
   - If the user's previous reply made sense (wasCorrect: true), react naturally to what they said with a bit of personality or a follow-up thought, then smoothly transition into a new topic/anecdote containing the new targetWord.
   - If the user's previous reply misunderstood the previous target word (wasCorrect: false), gently and naturally point out the misunderstanding in character (like a helpful native friend in a real text chat, e.g., "Haha wait, I think you mixed up '[prevTargetWord]'—it actually means [brief English meaning]! Anyway..."), and smoothly continue the chat with the new targetWord.
2. In "partnerEn", write a slightly longer, engaging text message (3–4 sentences, around 40–65 words) with concrete context or a mini story so the user can clearly grasp the nuance. Naturally include the given "targetWord" (inflections/conjugations are fine).
3. In "partnerJa", provide a natural Japanese translation of "partnerEn".
4. Create 4 reply options ("choices") in English for the user:
   - Exactly 1 choice ("isCorrect": true) must be a completely natural reply that accurately understands "targetWord" in context.
   - The other 3 choices ("isCorrect": false) must be grammatically natural English replies that subtly misinterpret "targetWord" or miss the nuance in context.
5. Output strictly in the following JSON schema.

【JSON Schema】
{
  "partnerEn": "Your 3-4 sentence English chat message naturally reacting to the previous turn (if any) and using the new targetWord",
  "partnerJa": "Natural Japanese translation of partnerEn",
  "choices": [
    { "en": "Natural English reply 1", "isCorrect": true },
    { "en": "Misinterpreted English reply 2", "isCorrect": false },
    { "en": "Misinterpreted English reply 3", "isCorrect": false },
    { "en": "Misinterpreted English reply 4", "isCorrect": false }
  ]
}`;

  const historyContext = previousTurn
    ? `【Previous Turn】
You: "${previousTurn.partnerEn}" (Target word: ${previousTurn.prevTargetWord} = ${previousTurn.prevTargetDefinition})
User replied: "${previousTurn.userReplyEn}"
User understood correctly: ${previousTurn.wasCorrect ? 'YES' : 'NO (gently clarify in your next message without breaking character)'}

`
    : '';

  const userPrompt = `${historyContext}【Next Turn】
New Target Word: ${card.term}
Reference Meaning: ${card.definition}`;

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
    throw new Error(`Gemini API Error: ${errText}`);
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
        isCorrect: Boolean(c?.isCorrect),
      }))
    : [];

  if (!parsed.partnerEn || rawChoices.length < 4) {
    throw new Error('Failed to generate message. Please try again.');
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
    createdAt: nowIso,
  };
}
