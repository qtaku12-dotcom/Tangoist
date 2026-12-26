import type {
  AppSettings,
  Flashcard,
  StoryModelType,
  WritingFeedback,
  WritingPrompt,
  WritingTargetWord,
  WritingWordLimitType,
} from '../types';

export const WORD_LIMIT_LABELS: Record<
  WritingWordLimitType,
  { label: string; min?: number; max?: number; promptInstruction: string }
> = {
  none: {
    label: '語数指定なし',
    promptInstruction: 'No strict word count limit (aim for 2-4 clear sentences).',
  },
  '30-50': {
    label: '30〜50語',
    min: 30,
    max: 50,
    promptInstruction: 'Target word count: 30 to 50 words.',
  },
  '80-120': {
    label: '80〜120語',
    min: 80,
    max: 120,
    promptInstruction: 'Target word count: 80 to 120 words.',
  },
  '150-200': {
    label: '150〜200語',
    min: 150,
    max: 200,
    promptInstruction: 'Target word count: 150 to 200 words.',
  },
};

function getThinkingLevel(model: StoryModelType): 'minimal' | 'low' | 'medium' {
  if (model === 'gemini-3.5-flash-lite') return 'minimal';
  if (model === 'gemini-3.8-flash') return 'medium';
  return 'low';
}

/**
 * ターゲット単語（1〜2語）をユーザー自身が回答内で自然に使いたくなる英語のQuestionを生成
 */
export async function generateWritingPrompt(
  selectedCards: Flashcard[],
  wordLimit: WritingWordLimitType,
  model: StoryModelType,
  settings: AppSettings
): Promise<WritingPrompt> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }

  const targetWords: WritingTargetWord[] = selectedCards.map((c) => ({
    id: c.id,
    deckId: c.deckId,
    term: c.term,
    definition: c.definition,
  }));

  const wordListText = targetWords
    .map((w) => `- "${w.term}" (meaning: ${w.definition})`)
    .join('\n');

  const limitInfo = WORD_LIMIT_LABELS[wordLimit];

  const systemPrompt = `You are an expert English writing instructor and exam creator (IELTS / TOEFL / Eiken).
Create a realistic, thought-provoking English opinion question designed so that the student can naturally use ALL of the given required target words in their English response.

【Strict Rules】
1. "promptEn" MUST be written 100% in natural English (2-3 sentences). NEVER include Japanese in "promptEn".
2. DO NOT include the required target words directly inside "promptEn" (avoid giving them away in the question text; instead, set up a clear scenario, debate, or opinion prompt where using those exact concepts is natural and helpful).
3. Make the question clear, relatable, and engaging (e.g., asking whether the student agrees/disagrees or how they view a situation) so the student can write a structured English opinion.
4. Provide a natural Japanese translation of the question in "promptJa" for reference.
5. Output strictly valid JSON matching this schema:
{
  "topicType": "Question",
  "promptEn": "Full English writing question...",
  "promptJa": "問題文の自然な日本語訳"
}`;

  const userPrompt = `Required target words the student must use in their answer:\n${wordListText}\n\nLength guideline for the student's opinion: ${limitInfo.promptInstruction}`;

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
          thinkingConfig: { thinkingLevel: getThinkingLevel(model) },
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
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text || '{}';
  const parsed = JSON.parse(rawJson);

  if (!parsed.promptEn) {
    throw new Error('問題文の生成に失敗しました。もう一度お試しください。');
  }

  return {
    id: `writing-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    topicType: 'Question',
    promptEn: String(parsed.promptEn).trim(),
    promptJa: String(parsed.promptJa || '').trim(),
    targetWords,
    wordLimit,
    createdAt: new Date().toISOString(),
  };
}

/**
 * ユーザーが書いた英文を添削（必須単語の使用有無・語法・コロケーションも厳密にチェック）
 */
export async function evaluateWritingAnswer(
  prompt: WritingPrompt,
  userText: string,
  model: StoryModelType,
  settings: AppSettings
): Promise<WritingFeedback> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }

  const actualWordCount = userText
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const limitInfo = WORD_LIMIT_LABELS[prompt.wordLimit];
  const isWithinWordLimit =
    prompt.wordLimit === 'none'
      ? true
      : actualWordCount >= (limitInfo.min ?? 0) &&
        actualWordCount <= (limitInfo.max ?? 9999);

  const targetWordsList = prompt.targetWords
    .map((w) => `"${w.term}" (${w.definition})`)
    .join(', ');

  const systemPrompt = `You are a meticulous, encouraging native English writing tutor for Japanese learners.
Evaluate and proofread the student's English opinion in response to the given English question, paying special attention to whether they used the required vocabulary accurately.

【Evaluation Criteria】
1. Required Vocabulary Usage: Did the student use ALL required words (${targetWordsList})? Inflections/conjugations are acceptable. Check if the part of speech, collocation, and nuance are natural. If any required word is missing or misused, deduct points and explain how to use it properly in "overallCommentJa" and "corrections".
2. Task achievement & relevance to the English question.
3. Grammar, tense, articles, prepositions, and sentence structure.
4. Word count requirement: ${limitInfo.promptInstruction} (Student wrote ${actualWordCount} words).

【Output Requirements】
- "score": Integer from 0 to 100 reflecting overall quality, accuracy, and proper use of required words.
- "overallCommentJa": Concise, constructive feedback in Japanese (2-3 sentences) commenting on how well the required words were used and summarizing key improvements.
- "correctedFullText": The student's full response rewritten cleanly with all grammatical errors and unnatural phrasing fixed while preserving their original ideas and incorporating all required target words (${targetWordsList}) naturally.
- "corrections": An array of specific sentence/phrase improvements (up to 6 most impactful points). Each item must have:
  - "original": Exact snippet from the student's text
  - "corrected": Improved English expression
  - "category": One of "grammar", "vocabulary", "naturalness", "structure"
  - "explanationJa": Clear explanation in Japanese of why the change makes it more accurate or natural
- "modelAnswerEn": A high-scoring native-level model answer to the question${
    prompt.wordLimit !== 'none' ? ` strictly within ${limitInfo.min}-${limitInfo.max} words` : ''
  }, naturally using ALL required target words (${targetWordsList}).
- "modelAnswerJa": Natural Japanese translation of "modelAnswerEn".

Output strictly valid JSON matching this schema:
{
  "score": 85,
  "overallCommentJa": "...",
  "correctedFullText": "...",
  "corrections": [
    {
      "original": "...",
      "corrected": "...",
      "category": "vocabulary",
      "explanationJa": "..."
    }
  ],
  "modelAnswerEn": "...",
  "modelAnswerJa": "..."
}`;

  const userPrompt = `【Question (English)】
${prompt.promptEn}

【Required Target Words to Use】
${targetWordsList}

【Word Count Requirement】
${limitInfo.label} (Student's word count: ${actualWordCount} words)

【Student's Opinion】
${userText.trim()}`;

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
          thinkingConfig: { thinkingLevel: 'low' },
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`添削APIエラー: ${errText}`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJson =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text || '{}';
  const parsed = JSON.parse(rawJson);

  return {
    score: Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 75))),
    wordCount: actualWordCount,
    isWithinWordLimit,
    overallCommentJa: String(parsed.overallCommentJa || '').trim(),
    correctedFullText: String(parsed.correctedFullText || userText).trim(),
    corrections: Array.isArray(parsed.corrections)
      ? parsed.corrections.map((c: any) => ({
          original: String(c.original || '').trim(),
          corrected: String(c.corrected || '').trim(),
          category: ['grammar', 'vocabulary', 'naturalness', 'structure'].includes(c.category)
            ? c.category
            : 'naturalness',
          explanationJa: String(c.explanationJa || '').trim(),
        }))
      : [],
    modelAnswerEn: String(parsed.modelAnswerEn || '').trim(),
    modelAnswerJa: String(parsed.modelAnswerJa || '').trim(),
  };
}
