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
  if (model === 'gemini-4-carbon') return 'medium';
  return 'low';
}

/**
 * 学習済み単語から1〜3個を自然に含む英語のライティング問題文を生成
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
Create a realistic, thought-provoking English writing prompt (question/task) that naturally incorporates ALL of the given target words inside the prompt text itself.

【Strict Rules】
1. "promptEn" MUST be written 100% in natural English (2-3 sentences). NEVER include Japanese in "promptEn".
2. You MUST naturally embed EVERY single target word listed below into "promptEn" (inflections/conjugations are allowed, e.g., plural or past tense, so they fit grammatically).
3. Make the prompt clear and engaging (e.g., an opinion question, a workplace/daily scenario requiring a response, or a short discussion topic) so the student can write a structured English response.
4. Provide a natural Japanese translation of the prompt in "promptJa" for reference.
5. Output strictly valid JSON matching this schema:
{
  "topicType": "Opinion / Scenario / Discussion (short English label)",
  "promptEn": "Full English writing prompt containing all target words...",
  "promptJa": "問題文の自然な日本語訳"
}`;

  const userPrompt = `Target words to include in the English prompt:\n${wordListText}\n\nLength guideline for the student's response: ${limitInfo.promptInstruction}`;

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
    topicType: String(parsed.topicType || 'Writing Task').trim(),
    promptEn: String(parsed.promptEn).trim(),
    promptJa: String(parsed.promptJa || '').trim(),
    targetWords,
    wordLimit,
    createdAt: new Date().toISOString(),
  };
}

/**
 * ユーザーが書いた英文を添削し、スコア・修正箇所・模範解答を返す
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
    .map((w) => `${w.term} (${w.definition})`)
    .join(', ');

  const systemPrompt = `You are a meticulous, encouraging native English writing tutor for Japanese learners.
Evaluate and proofread the student's English response to the given English prompt.

【Evaluation Criteria】
1. Task achievement & relevance to the English prompt.
2. Grammar, tense, articles, prepositions, and sentence structure.
3. Naturalness of phrasing, collocations, and word choice.
4. Word count requirement: ${limitInfo.promptInstruction} (Student wrote ${actualWordCount} words).

【Output Requirements】
- "score": Integer from 0 to 100 reflecting overall quality, accuracy, and task fulfillment.
- "overallCommentJa": Concise, constructive feedback in Japanese (2-3 sentences) praising strengths and summarizing key improvements.
- "correctedFullText": The student's full response rewritten cleanly with all grammatical errors and unnatural phrasing fixed while preserving their original ideas.
- "corrections": An array of specific sentence/phrase improvements (up to 6 most impactful points). Each item must have:
  - "original": Exact snippet from the student's text
  - "corrected": Improved English expression
  - "category": One of "grammar", "vocabulary", "naturalness", "structure"
  - "explanationJa": Clear explanation in Japanese of why the change makes it more accurate or natural
- "modelAnswerEn": A high-scoring native-level model answer to the prompt${
    prompt.wordLimit !== 'none' ? ` strictly within ${limitInfo.min}-${limitInfo.max} words` : ''
  }, naturally using at least one of the prompt's target words (${targetWordsList}) where appropriate.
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
      "category": "grammar",
      "explanationJa": "..."
    }
  ],
  "modelAnswerEn": "...",
  "modelAnswerJa": "..."
}`;

  const userPrompt = `【Prompt (English)】
${prompt.promptEn}

【Target Vocabulary in Prompt】
${targetWordsList}

【Word Count Requirement】
${limitInfo.label} (Student's word count: ${actualWordCount} words)

【Student's Response】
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
