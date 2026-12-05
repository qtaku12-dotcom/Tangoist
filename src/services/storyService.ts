import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryCefrLevelType,
  StoryLengthType,
  StoryModelType,
  StorySyntaxType,
  StoryThemeType,
  StoryTTSProviderType,
} from '../types';

const THEME_LABEL_MAP: Record<StoryThemeType, string> = {
  auto: 'Auto (choose the best-fitting theme and register for the given words)',
  daily: 'Daily life / Short story or essay',
  business: 'Business / Workplace communication (announcement, report, or article)',
  biology: 'Biology / Ecology / Evolution (academic passage)',
  earth_space: 'Geology / Astronomy / Environmental science (academic passage)',
  social_science: 'Psychology / Sociology / Economics (academic passage)',
  humanities: 'History / Archaeology / Art & Architecture (academic passage)',
};

const SYNTAX_RULE_MAP: Record<StorySyntaxType, string> = {
  simple:
    'Simple syntax (10-15 words/sentence, clear SVO, minimal nested clauses or heavy noun phrases)',
  standard:
    'Standard syntax (15-22 words/sentence, moderate subordination with relative and adverbial clauses)',
  complex:
    'Complex syntax (25-35 words/sentence, embedded subordinate clauses, nominalization, inanimate subjects, and compressed complex noun phrases)',
};

export async function generateStoryFromCards(
  cards: Flashcard[],
  model: StoryModelType,
  length: StoryLengthType,
  wordCount: number,
  theme: StoryThemeType,
  cefrLevel: StoryCefrLevelType,
  syntax: StorySyntaxType,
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
    Math.min(cards.length, Math.round(Number(wordCount) || 4))
  );

  const shuffled = [...cards].sort(() => Math.random() - 0.5);
  const pickedCards = shuffled.slice(0, targetPickCount);
  const wordListStr = pickedCards
    .map((c) => `- ${c.term} (${c.definition})`)
    .join('\n');

  const themeInstruction = THEME_LABEL_MAP[theme] || THEME_LABEL_MAP.auto;
  const syntaxInstruction = SYNTAX_RULE_MAP[syntax] || SYNTAX_RULE_MAP.standard;

  const systemPrompt = `You are an expert English material writer applying SLA "i+1" (comprehensible input).
Write a coherent English passage following these rules:
1. Base vocabulary level (i): CEFR ${cefrLevel}.
2. Syntactic complexity: ${syntaxInstruction}.
3. Target words (+1): Naturally weave in the given vocabulary list with clear context clues so learners can infer meanings. Skip a word if forcing it harms coherence. Repeat 1-2 key words naturally if appropriate.
4. Theme & Register: ${themeInstruction}.
5. Target length: ~${targetWords} words.
6. Output strictly valid JSON matching this schema, splitting sentence by sentence into English (en) and natural Japanese translation (ja):
{
  "titleEn": "English Title",
  "titleJa": "日本語タイトル",
  "usedTerms": ["base forms of target words actually used"],
  "sentences": [
    { "en": "First English sentence.", "ja": "1文目の自然な日本語訳。" }
  ]
}`;

  const userPrompt = `Target words:\n${wordListStr}`;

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
