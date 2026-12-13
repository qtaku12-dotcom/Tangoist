import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryCefrLevelType,
  StoryComprehensionQuestion,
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
  daily: 'Daily life / Realistic slice-of-life short story or personal essay',
  business: 'Business / Workplace communication (announcement, memo, report, or case article)',
  dialogue: 'Realistic two-person conversation or podcast discussion (natural spoken English)',
  mystery: 'Mystery fiction / Detective & suspense short story with clues, investigation, and a clever twist',
  technology: 'Technology / AI / Digital innovation (tech news or analytical article)',
  medicine: 'Medicine / Public health / Neuroscience (science report or health article)',
  biology: 'Biology / Ecology / Evolution (academic passage)',
  earth_space: 'Geology / Astronomy / Environmental science (academic passage)',
  social_science: 'Psychology / Sociology / Economics (academic passage)',
  humanities: 'History / Archaeology / Art & Architecture (academic passage)',
  law_politics: 'Law / Public policy / International relations (editorial or analytical report)',
  news_opinion: 'Current affairs / Newspaper op-ed or investigative journalism article',
  culture_media: 'Film / Music / Literature & Pop culture (critical review or feature essay)',
  urban_design: 'Urban planning / Architecture / Modern lifestyle (design magazine article)',
};

const VALID_THEMES = new Set<StoryThemeType>(
  Object.keys(THEME_LABEL_MAP) as StoryThemeType[]
);

const SYNTAX_RULE_MAP: Record<StorySyntaxType, string> = {
  simple:
    'Use clear, straightforward sentences with simple clause structures.',
  standard:
    'Use natural sentence variety with moderate subordinate clauses.',
  complex:
    'Use sophisticated academic syntax with embedded clauses and complex noun phrases.',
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
 * 英文テキストを1文ずつの配列に自動分割する
 */
function splitEnglishIntoSentences(bodyText: string): string[] {
  const normalized = bodyText.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new (Intl as any).Segmenter('en', {
      granularity: 'sentence',
    });
    const segments = Array.from(segmenter.segment(normalized))
      .map((seg: any) => String(seg.segment).trim())
      .filter(Boolean);
    if (segments.length > 0) {
      return segments;
    }
  }

  return normalized
    .split(/(?<=[.!?]["']?)\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * 渡されたターゲット単語のうち、実際に本文中に使われた単語を自動検出する
 */
function detectUsedTargetTerms(
  pickedCards: Flashcard[],
  fullBodyText: string
): string[] {
  const lowerBody = fullBodyText.toLowerCase();
  const used: string[] = [];

  for (const card of pickedCards) {
    const rawTerm = card.term.trim();
    if (!rawTerm) continue;
    const lowerTerm = rawTerm.toLowerCase();

    if (lowerTerm.includes(' ')) {
      if (lowerBody.includes(lowerTerm)) {
        used.push(rawTerm);
      }
    } else {
      const escaped = lowerTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const stem =
        lowerTerm.length > 4
          ? escaped.slice(0, escaped.length - 1)
          : escaped;
      const regex = new RegExp(`\\b${stem}[a-z'-]*\\b`, 'i');
      if (regex.test(fullBodyText)) {
        used.push(rawTerm);
      }
    }
  }

  return used.length > 0 ? used : pickedCards.map((c) => c.term);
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

/**
 * 1. プレーンテキストで英文ストーリーのみを生成（定義済みテーマのみ許可＆タイトル重複防止）
 */
export async function generateStoryFromCards(
  cards: Flashcard[],
  model: StoryModelType,
  length: StoryLengthType,
  wordCount: number,
  theme: StoryThemeType,
  cefrLevel: StoryCefrLevelType,
  syntax: StorySyntaxType,
  ttsProvider: StoryTTSProviderType,
  settings: AppSettings,
  wpmMode = false,
  existingTitles: string[] = []
): Promise<GeneratedStory> {
  if (cards.length === 0) {
    throw new Error('単語が登録されていません。先に単語を追加してください。');
  }

  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }

  if (!VALID_THEMES.has(theme)) {
    throw new Error('有効なテーマを選択してください。');
  }

  const targetWords = Math.max(
    30,
    Math.min(4000, Math.round(Number(length) || 150))
  );
  const minWords = Math.round(targetWords * 0.9);
  const maxWords = Math.round(targetWords * 1.1);

  const targetPickCount = Math.max(
    1,
    Math.min(cards.length, Math.round(Number(wordCount) || 4))
  );

  const shuffled = [...cards].sort(() => Math.random() - 0.5);
  const pickedCards = shuffled.slice(0, targetPickCount);
  const wordListStr = pickedCards
    .map((c) => `- ${c.term} (${c.definition})`)
    .join('\n');

  const themeInstruction = THEME_LABEL_MAP[theme];
  const syntaxInstruction = SYNTAX_RULE_MAP[syntax] || SYNTAX_RULE_MAP.standard;

  const cleanExistingTitles = existingTitles
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 25);

  const duplicateTitleRule =
    cleanExistingTitles.length > 0
      ? `\n7. NEVER reuse, slightly modify, or closely imitate any of these already-used titles: ${cleanExistingTitles
          .map((t) => `"${t}"`)
          .join(', ')}.`
      : '';

  const systemPrompt = `You are an expert English writer and language material creator.
Write a coherent, engaging English passage in PLAIN TEXT (NO JSON, NO Markdown formatting, NO Japanese).

【Strict Constraints】
1. Word count: The English body passage MUST be between ${minWords} and ${maxWords} words (target: ${targetWords} words).
2. Vocabulary level: Write at a CEFR ${cefrLevel} reading level.
3. Syntactic style: ${syntaxInstruction}.
4. Target vocabulary: Naturally incorporate ALL of the given target words in authentic contexts with natural collocations.
5. Theme & Register: Strictly write within this chosen theme and format ONLY: ${themeInstruction}. Do NOT drift into unrelated genres or generic "journey of discovery" / travelogue clichés.
6. Title: Create a specific, concrete, memorable title directly reflecting the unique topic, event, or plot of this passage. NEVER use generic cliché titles such as "The Journey of Discovery", "A Journey of Discovery", or "The Power of ...".${duplicateTitleRule}

【Output Format】
Line 1: TITLE: <Your Specific English Title>
Line 2: (blank line)
Line 3+: <English passage>`;

  const userPrompt = `Chosen theme: ${themeInstruction}\n\nTarget words to include:\n${wordListStr}\n\nOutput ONLY the TITLE line and the English passage.`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 1.0,
          maxOutputTokens: 8192,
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
  const rawText =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '';

  const lines = rawText
    .split(/\r?\n/)
    .map((l: string) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error('ストーリーの生成結果が空でした。もう一度お試しください。');
  }

  let titleEn = 'Untitled Story';
  let bodyLines = lines;

  if (/^TITLE\s*:/i.test(lines[0])) {
    titleEn = lines[0].replace(/^TITLE\s*:/i, '').trim() || 'Untitled Story';
    bodyLines = lines.slice(1);
  } else if (lines.length > 1 && lines[0].split(/\s+/).length <= 12) {
    titleEn = lines[0].replace(/^#+\s*/, '').trim();
    bodyLines = lines.slice(1);
  }

  const fullBodyText = bodyLines.join(' ');
  const enSentences = splitEnglishIntoSentences(fullBodyText);

  if (enSentences.length === 0) {
    throw new Error('ストーリーの本文抽出に失敗しました。もう一度お試しください。');
  }

  const sentences: StorySentence[] = enSentences.map((en) => ({
    en,
    ja: '',
  }));

  const usedTerms = detectUsedTargetTerms(pickedCards, fullBodyText);
  const totalWordCount = countTotalWordsInSentences(sentences);
  const uniqueWordCount = countUniqueWordsInSentences(sentences);

  return {
    id: `story-${Date.now()}`,
    titleEn,
    titleJa: '',
    sentences,
    usedTerms,
    model,
    length: targetWords,
    ttsProvider,
    lookedUpWords: [],
    totalWordCount,
    uniqueWordCount,
    comprehensionRate: 100,
    wpmMode,
    createdAt: new Date().toISOString(),
  };
}

/**
 * 2. オンデマンド翻訳：ユーザーが「翻訳」ボタンを押したときに1文ずつの日本語訳を生成
 */
export async function translateStorySentences(
  titleEn: string,
  sentences: StorySentence[],
  model: StoryModelType,
  settings: AppSettings
): Promise<{ titleJa: string; sentences: StorySentence[] }> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを登録してください。');
  }
  if (sentences.length === 0) {
    return { titleJa: '', sentences };
  }

  const systemPrompt = `You are a professional English-to-Japanese translator for language learners.
Translate the given English title and numbered English sentences into natural, accurate Japanese.

【Rules】
1. Translate every numbered sentence 1-to-1 while preserving natural context flow across sentences.
2. Output strictly valid JSON matching this schema:
{
  "titleJa": "タイトルの自然な日本語訳",
  "translations": [
    { "idx": 0, "ja": "0番目の文の日本語訳" }
  ]
}`;

  const numberedText = sentences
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
            parts: [
              {
                text: `Title: ${titleEn}\n\nSentences:\n${numberedText}`,
              },
            ],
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
    throw new Error(`翻訳 API エラー: ${errText}`);
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJsonText =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';

  const parsed = JSON.parse(rawJsonText);
  const transList: any[] = Array.isArray(parsed.translations)
    ? parsed.translations
    : [];

  const jaByIdx = new Map<number, string>();
  transList.forEach((item, fallbackIdx) => {
    const idx = typeof item?.idx === 'number' ? item.idx : fallbackIdx;
    if (typeof item?.ja === 'string' && item.ja.trim()) {
      jaByIdx.set(idx, item.ja.trim());
    }
  });

  const updatedSentences = sentences.map((s, idx) => ({
    ...s,
    ja: jaByIdx.get(idx) || s.ja || '',
  }));

  return {
    titleJa: String(parsed.titleJa || '').trim(),
    sentences: updatedSentences,
  };
}

/**
 * 3. オンデマンドSVOC解析：全文章の多重構造（入れ子）SVOC解析を行う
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
 * 4. WPM測定用：読んでいる最中にバックグラウンドで理解度確認問題（4択2問）を生成する
 */
export async function generateStoryComprehensionQuestions(
  titleEn: string,
  sentences: StorySentence[],
  model: StoryModelType,
  settings: AppSettings
): Promise<StoryComprehensionQuestion[]> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey || sentences.length === 0) return [];

  const fullText = sentences.map((s) => s.en).join(' ');

  const systemPrompt = `You are an English reading comprehension test creator.
Create 2 multiple-choice comprehension questions in Japanese to verify that the reader truly understood the main ideas and key details of the given English passage (not just skimming without understanding).

【Rules】
1. Write "questionJa", "options" (4 choices), and "explanationJa" in natural Japanese.
2. Focus on overall meaning, cause-and-effect, or key conclusions rather than trivial word-matching.
3. "correctIndex" must be an integer from 0 to 3.
4. Output strictly valid JSON matching this schema:
{
  "questions": [
    {
      "questionJa": "質問文（日本語）",
      "options": ["選択肢1", "選択肢2", "選択肢3", "選択肢4"],
      "correctIndex": 0,
      "explanationJa": "簡潔な解説（日本語）"
    }
  ]
}`;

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
            parts: [{ text: `Title: ${titleEn}\n\nPassage:\n${fullText}` }],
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
    throw new Error('確認問題の生成に失敗しました');
  }

  const data = await res.json();
  const parts = data.candidates?.[0]?.content?.parts || [];
  const rawJson =
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';
  const parsed = JSON.parse(rawJson);

  if (!Array.isArray(parsed.questions)) return [];

  return parsed.questions.slice(0, 3).map((q: any) => ({
    questionJa: String(q.questionJa || '').trim(),
    options: Array.isArray(q.options)
      ? q.options.slice(0, 4).map((o: any) => String(o).trim())
      : [],
    correctIndex: Math.max(0, Math.min(3, Number(q.correctIndex) || 0)),
    explanationJa: String(q.explanationJa || '').trim(),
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
