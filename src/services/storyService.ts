import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryCefrLevelType,
  StoryLengthType,
  StoryModelType,
  StorySentence,
  StorySyntaxType,
  StoryThemeType,
  StoryTTSProviderType,
  SyntaxNode,
  SyntaxRole,
} from '../types';
import { normalizeDictionaryWord } from './dictionaryService';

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

const VALID_ROLES = new Set<SyntaxRole>(['S', 'V', 'O', 'C', 'M']);

function sanitizeSyntaxNodes(rawNodes: any): SyntaxNode[] {
  if (!Array.isArray(rawNodes)) return [];
  const result: SyntaxNode[] = [];

  for (const item of rawNodes) {
    if (!item || typeof item !== 'object') continue;
    const role: SyntaxRole | undefined = VALID_ROLES.has(item.role)
      ? item.role
      : undefined;

    if (Array.isArray(item.children) && item.children.length > 0) {
      const cleanedChildren = sanitizeSyntaxNodes(item.children);
      if (cleanedChildren.length > 0) {
        result.push({ role, children: cleanedChildren });
      }
    } else if (typeof item.text === 'string' && item.text.length > 0) {
      result.push({ role, text: item.text });
    }
  }
  return result;
}

function getThinkingLevel(model: StoryModelType): 'minimal' | 'low' | 'medium' {
  if (model === 'gemini-3.5-flash-lite') return 'minimal';
  if (model === 'gemini-4-carbon') return 'medium';
  return 'low';
}

/**
 * 総語数（延べ語数）を数えるヘルパー
 */
export function countTotalWordsInSentences(sentences: StorySentence[]): number {
  return sentences
    .map((s) => s.en)
    .join(' ')
    .split(/\s+/)
    .filter(Boolean).length;
}

/**
 * ユニーク英単語数（異なり語数）を数えるヘルパー
 */
export function countUniqueWordsInSentences(sentences: StorySentence[]): number {
  const uniqueWords = new Set<string>();
  for (const s of sentences) {
    const tokens = s.en.split(/\s+/);
    for (const token of tokens) {
      const clean = normalizeDictionaryWord(token);
      if (clean) uniqueWords.add(clean);
    }
  }
  return uniqueWords.size;
}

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

  const systemPrompt = `You are an expert English material writer for academic and standardized test preparation.
Write a coherent English passage following these strict constraints:
1. Background vocabulary: Keep 95% or more of the non-target words strictly within CEFR ${cefrLevel} so the reader can read smoothly without stopping.
2. Syntactic complexity: ${syntaxInstruction}.
3. Target vocabulary integration: Naturally embed the given target words. Surround each target word with clear semantic context clues (such as contrast, apposition, cause-and-effect, or examples) so the meaning is inferable from the sentence alone. Skip a word if forcing it harms natural flow.
4. Theme & Register: ${themeInstruction}.
5. Target length: ${Math.round(targetWords * 0.9)}–${Math.round(targetWords * 1.1)} words.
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
  const rawJsonText =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';

  const parsed = JSON.parse(rawJsonText);
  const sentences: StorySentence[] = Array.isArray(parsed.sentences)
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

  const totalWordCount = countTotalWordsInSentences(sentences);
  const uniqueWordCount = countUniqueWordsInSentences(sentences);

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
    lookedUpWords: [],
    totalWordCount,
    uniqueWordCount,
    comprehensionRate: 100,
    createdAt: new Date().toISOString(),
  };
}

/**
 * 2回目のAPIコール：ストーリーと同じモデルで全文章の多重構造（入れ子）SVOC解析を行う
 */
export async function analyzeStorySyntax(
  sentences: StorySentence[],
  model: StoryModelType,
  settings: AppSettings
): Promise<StorySentence[]> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey || sentences.length === 0) {
    return sentences;
  }

  const systemPrompt = `You are an expert English syntax analyzer for Japanese learners.
Analyze the clause-level syntactic structure (S, V, O, C, M) of each given English sentence, supporting nested (embedded) clauses such as relative clauses, noun clauses, adverbial clauses, and participial phrases.

【Rules】
1. Preserve the EXACT original text, spacing, and punctuation of every sentence. Concatenating all leaf "text" values in "nodes" must reproduce the exact input sentence.
2. "role" must be one of "S" (Subject), "V" (Verb), "O" (Object), "C" (Complement), or "M" (Modifier / Conjunction / Prepositional phrase / Adverbial clause).
3. Support nesting up to 2 levels: if a Subject ("S"), Object ("O"), Complement ("C"), or Modifier ("M") contains an embedded clause, nest its inner "S", "V", "O", "C", "M" inside "children".
4. Keep plain connectors/punctuation without a syntactic role as leaf nodes \`{ "text": "..." }\` (omit "role").
5. Output strictly valid JSON matching this schema:
{
  "results": [
    {
      "sentenceIdx": 0,
      "nodes": [
        {
          "role": "S",
          "children": [
            { "text": "The book " },
            {
              "role": "M",
              "children": [
                { "text": "that " },
                { "role": "S", "text": "they " },
                { "role": "V", "text": "found " },
                { "role": "M", "text": "yesterday" }
              ]
            }
          ]
        },
        { "text": " " },
        { "role": "V", "text": "was" },
        { "text": " " },
        { "role": "C", "text": "very interesting." }
      ]
    }
  ]
}`;

  const numberedSentences = sentences
    .map((s, idx) => `[${idx}] ${s.en}`)
    .join('\n');

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [
          {
            role: 'user',
            parts: [{ text: `Sentences:\n${numberedSentences}` }],
          },
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: getThinkingLevel(model) },
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`SVOC解析 API エラー: ${errText}`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJsonText =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';

  const parsed = JSON.parse(rawJsonText);
  const resultsList: any[] = Array.isArray(parsed.results)
    ? parsed.results
    : [];

  const nodesByIdx = new Map<number, SyntaxNode[]>();
  resultsList.forEach((item, fallbackIdx) => {
    const idx =
      typeof item?.sentenceIdx === 'number' ? item.sentenceIdx : fallbackIdx;
    const cleaned = sanitizeSyntaxNodes(item?.nodes);
    if (cleaned.length > 0) {
      nodesByIdx.set(idx, cleaned);
    }
  });

  return sentences.map((s, idx) => ({
    ...s,
    syntaxNodes: nodesByIdx.get(idx) ?? s.syntaxNodes,
  }));
}

/**
 * ストーリー内のユニーク英単語数と、一度でも辞書を引いたユニーク単語数から理解率(%)を算出
 */
export function calculateStoryComprehensionRate(story: GeneratedStory): {
  rate: number;
  unknownCount: number;
  totalUnique: number;
} {
  const uniqueWordsInStory = new Set<string>();
  for (const s of story.sentences) {
    const tokens = s.en.split(/\s+/);
    for (const token of tokens) {
      const clean = normalizeDictionaryWord(token);
      if (clean) uniqueWordsInStory.add(clean);
    }
  }

  const totalUnique =
    uniqueWordsInStory.size > 0
      ? uniqueWordsInStory.size
      : typeof story.uniqueWordCount === 'number'
      ? story.uniqueWordCount
      : 0;

  if (totalUnique === 0) {
    return { rate: 100, unknownCount: 0, totalUnique: 0 };
  }

  const lookedUpSet = new Set(story.lookedUpWords || []);
  let unknownCount = 0;
  for (const word of lookedUpSet) {
    if (uniqueWordsInStory.size === 0 || uniqueWordsInStory.has(word)) {
      unknownCount++;
    }
  }

  const rawRate = ((totalUnique - unknownCount) / totalUnique) * 100;
  const rate = Math.max(0, Math.round(rawRate * 10) / 10);

  return { rate, unknownCount, totalUnique };
}
