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

export type StoryCardStatusFilter = 'all' | 'new' | 'learning' | 'review';

export interface StoryGeneratorPrefs {
  deckId: string;
  statusFilter: StoryCardStatusFilter;
  model: StoryModelType;
  ttsProvider: StoryTTSProviderType;
  length: StoryLengthType;
  cefrLevel: StoryCefrLevelType;
  wpmMode: boolean;
}

export const STORY_GEN_PREFS_KEY = 'tangoist_story_gen_prefs';

const DEFAULT_STORY_PREFS: StoryGeneratorPrefs = {
  deckId: 'all',
  statusFilter: 'all',
  model: 'gemini-4-hydrogen',
  ttsProvider: 'web-speech',
  length: 200,
  cefrLevel: 'B2',
  wpmMode: false,
};

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

// 混雑時に自動で切り替える無料モデルのフォールバック順
const FREE_FALLBACK_MODELS: readonly string[] = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
];

export function loadStoryGenPrefs(): StoryGeneratorPrefs {
  if (typeof window === 'undefined') return DEFAULT_STORY_PREFS;
  try {
    const raw = localStorage.getItem(STORY_GEN_PREFS_KEY);
    if (!raw) return DEFAULT_STORY_PREFS;
    const parsed = JSON.parse(raw);

    const validModels: StoryModelType[] = [
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
    ];

    const validProviders: StoryTTSProviderType[] = [
      'web-speech',
      'gemini-tts',
      'elevenlabs',
    ];
    const validStatuses: StoryCardStatusFilter[] = [
      'all',
      'new',
      'learning',
      'review',
    ];
    const validCefrLevels: StoryCefrLevelType[] = [
      'A1',
      'A2',
      'B1',
      'B2',
      'C1',
      'C2',
    ];

    let resolvedLength = DEFAULT_STORY_PREFS.length;
    if (typeof parsed.length === 'number' && parsed.length > 0) {
      resolvedLength = Math.max(30, Math.min(1000, Math.round(parsed.length)));
    } else if (parsed.length === 'short') {
      resolvedLength = 80;
    } else if (parsed.length === 'medium') {
      resolvedLength = 200;
    } else if (parsed.length === 'long') {
      resolvedLength = 300;
    }

    return {
      deckId: typeof parsed.deckId === 'string' ? parsed.deckId : 'all',
      statusFilter: validStatuses.includes(parsed.statusFilter)
        ? parsed.statusFilter
        : 'all',
      model: validModels.includes(parsed.model)
        ? parsed.model
        : DEFAULT_STORY_PREFS.model,
      ttsProvider: validProviders.includes(parsed.ttsProvider)
        ? parsed.ttsProvider
        : DEFAULT_STORY_PREFS.ttsProvider,
      length: resolvedLength,
      cefrLevel: validCefrLevels.includes(parsed.cefrLevel)
        ? parsed.cefrLevel
        : DEFAULT_STORY_PREFS.cefrLevel,
      wpmMode: Boolean(parsed.wpmMode),
    };
  } catch {
    return DEFAULT_STORY_PREFS;
  }
}

const THEME_LABEL_MAP: Record<string, string> = {
  auto: 'TOEFL-style academic passage (biology, astronomy, geology, psychology, sociology, economics, archaeology, art history, technology, public health) or authentic university campus/research communication autonomously tailored to fit the target vocabulary',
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

const NARRATIVE_THEMES = new Set<string>(['daily', 'dialogue', 'mystery']);

const VALID_ROLES = new Set<SyntaxRole>(['S', 'V', 'O', 'C', 'M']);

/**
 * CEFRレベル別の文長・構文・文体制御プロファイル
 * TOEFL風のトピックや論理構成を保ちつつ、言語難度だけをCEFRに厳密に合わせるために使用
 */
const CEFR_PROFILES: Record<
  StoryCefrLevelType,
  {
    avgWordsPerSentence: number;
    syntaxRule: string;
    toneRule: string;
  }
> = {
  A1: {
    avgWordsPerSentence: 8,
    syntaxRule:
      'Use only short, simple sentences (SVO/SVC) in present or simple past tense. Avoid relative clauses, passive voice, and participles. Connect ideas with basic words (and, but, because, so).',
    toneRule:
      'Explain the academic topic as if introducing it to a complete beginner using very basic everyday words.',
  },
  A2: {
    avgWordsPerSentence: 10,
    syntaxRule:
      'Use simple and basic compound sentences. Keep clauses short. Limit passive voice and avoid nested relative clauses or participial phrases.',
    toneRule:
      'Explain the academic topic clearly using high-frequency foundational English, avoiding academic jargon outside the target words.',
  },
  B1: {
    avgWordsPerSentence: 13,
    syntaxRule:
      'Use clear sentences with basic subordination (when, if, because, although) and simple relative clauses (who, which, that). Avoid heavy nominalization, nested clauses, or participial modifiers.',
    toneRule:
      'Write an accessible introductory academic article (like a graded reader for intermediate learners) with straightforward cause-and-effect explanations.',
  },
  B2: {
    avgWordsPerSentence: 16,
    syntaxRule:
      'Use varied sentence structures including relative clauses, passive voice, and clear transitions, while keeping each sentence easy to parse on the first read.',
    toneRule:
      'Write a standard university-prep academic passage with clear mechanisms, concrete examples, and contrasting viewpoints.',
  },
  C1: {
    avgWordsPerSentence: 19,
    syntaxRule:
      'Use sophisticated academic syntax including participial phrases, appositives, concessive clauses, and cohesive academic transitions.',
    toneRule:
      'Write at full official TOEFL iBT / university textbook rigor with nuanced analytical reasoning.',
  },
  C2: {
    avgWordsPerSentence: 21,
    syntaxRule:
      'Use nuanced, publication-grade academic syntax with layered subordination, precise hedging, and varied rhetorical pacing.',
    toneRule:
      'Write at graduate-level / Scientific American or The Economist analytical depth.',
  },
};

/**
 * TOEFL本番準拠の具体ドメイン（B2〜C2用）
 */
const TOEFL_ACADEMIC_DOMAINS = [
  'Paleontology: fossil formation, extinction events, or evolutionary transitions',
  'Geology & Glaciology: plate tectonics, volcanic soil, river deltas, or ice-age landforms',
  'Astronomy: planetary formation, meteorites, lunar craters, or early telescopes',
  'Animal Behavior & Ecology: bird migration, symbiotic relationships, camouflage, or extreme-environment adaptation',
  'Botany: seed dispersal mechanisms, forest succession, or plant chemical defenses',
  'Marine Biology: coral reef ecosystems, hydrothermal vents, or ocean current nutrients',
  'Archaeology & Anthropology: early agriculture, ancient trade routes, pottery analysis, or early writing systems',
  'Economic History: medieval guilds, canal/railroad expansion, early banking, or spice/silk trade',
  'Cognitive & Developmental Psychology: infant perception, visual illusions, memory biases, or language acquisition',
  'Urban & Environmental History: ancient aqueducts, historical city planning, or desert irrigation systems',
  'Art History: Renaissance perspective, pigment chemistry, cave paintings, or the impact of photography on painting',
  'Architecture: Gothic arches, Roman/Islamic domes, acoustic theater design, or early steel skyscrapers',
  'History of Science & Technology: early timekeeping, navigation instruments, printing press, or ancient metallurgy',
] as const;

/**
 * TOEFL本番準拠の論理展開パターン（B2〜C2用）
 */
const TOEFL_RHETORICAL_PATTERNS = [
  'Theory and Refutation: Present an older, widely accepted scientific or historical theory, introduce specific new evidence that contradicted it, and explain the revised model.',
  'Causal Chain: Explain how a single environmental shift, geographical feature, or technical innovation triggered a multi-step chain reaction of biological or social changes.',
  'Comparison and Contrast: Compare two specific species, historical regions, or competing hypotheses to highlight why one succeeded or developed differently from the other.',
  'Problem and Adaptation: Describe a severe physical constraint or environmental challenge, and analyze the specific biological or engineering mechanisms developed to overcome it.',
  'Multiple Factors: Analyze a well-defined phenomenon by breaking down two or three distinct contributing factors and clarifying which factor researchers consider most decisive.',
] as const;

/**
 * CEFRレベルに応じて、言語難度と衝突しないドメインと論理展開のプールを返す
 */
function getToeflSeedsByCefr(cefr: StoryCefrLevelType): {
  domains: readonly string[];
  patterns: readonly string[];
  hedgingRule: string;
} {
  if (cefr === 'A1' || cefr === 'A2') {
    return {
      domains: [
        'how animals survive in very hot deserts or freezing cold places',
        'how birds, whales, or fish travel long distances every year',
        'how people in the past built houses, kept food fresh, or traveled by sea',
        'interesting facts about trees, seeds, volcanoes, or rivers',
        'simple facts about the moon, stars, seasons, or weather',
        'how early people made tools, clothes, or simple maps',
      ],
      patterns: [
        'Simple Cause and Effect: Explain one clear reason why something in nature or history happens, using basic words like "because" and "so".',
        'Simple Comparison: Compare two familiar animals, places, or past-vs-present ways of life.',
        'Step-by-Step Process: Explain how something works or happens from start to finish in simple chronological order.',
      ],
      hedgingRule: '',
    };
  }

  if (cefr === 'B1') {
    return {
      domains: [
        'Animal adaptation: migration, camouflage, or desert/arctic survival',
        'Botany & Ecology: seed dispersal, coral reefs, or how forests recover after fires',
        'Ancient history: early farming, silk/spice trade routes, or ancient aqueducts',
        'Psychology & Perception: optical illusions, memory tricks, or how babies learn language',
        'History of technology: early clocks, printing press, paper making, or sea navigation',
        'Economic history: how early coins, postal systems, or railroads changed trade',
        'Architecture & Cities: how ancient domes, bridges, or desert houses stayed cool',
        'Earth & Space: volcanic soil, river deltas, meteorites, or how tides work',
      ],
      patterns: [
        'Problem and Adaptation: Describe a real-world physical or historical challenge and how a species or society solved it.',
        'Causal Chain: Explain how one real change in nature or history led to a clear series of results.',
        'Comparison and Contrast: Compare two real species, historical regions, or methods to show why they developed differently.',
      ],
      hedgingRule: '',
    };
  }

  // B2, C1, C2
  return {
    domains: TOEFL_ACADEMIC_DOMAINS,
    patterns: TOEFL_RHETORICAL_PATTERNS,
    hedgingRule:
      'Use authentic academic framing and hedging where appropriate (e.g., "Researchers initially assumed...", "Evidence suggests...", "One limitation of this view is...").',
  };
}

/**
 * 偏りのないランダムシャッフル（Fisher-Yates）
 */
function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Gemini API レスポンスから thought パートを除外し、分割されたすべてのテキストパートを結合して取得する
 */
function extractNonThoughtText(data: any): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p: any) => !p?.thought && typeof p?.text === 'string')
    .map((p: any) => p.text)
    .join('');
}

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

/**
 * タスクに応じた思考レベルを返す（ストーリー生成・高難度問題生成時は一段階引き上げ）
 */
function getThinkingLevel(
  model: string,
  forStoryGeneration = false
): 'minimal' | 'low' | 'medium' {
  if (forStoryGeneration) {
    if (model === 'gemini-3.5-flash-lite') return 'low';
    return 'medium';
  }
  if (model === 'gemini-3.5-flash-lite') return 'minimal';
  return 'low';
}

/**
 * 混雑時（429 / 503等）に自動で待機リトライ＆無料3モデルへ順番にフォールバックする Gemini API 呼び出しヘルパー
 */
async function fetchGeminiWithRetry(
  primaryModel: StoryModelType,
  apiKey: string,
  payload: Record<string, any>,
  errorPrefix: string,
  forStoryGeneration = false
): Promise<any> {
  const candidateModels = Array.from(
    new Set<string>([primaryModel, ...FREE_FALLBACK_MODELS])
  );

  let lastStatus = 0;
  let lastErrText = '';

  for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
    const currentModel = candidateModels[mIdx];
    const maxAttempts = mIdx === 0 ? 2 : 2;

    const requestBody = {
      ...payload,
      generationConfig: {
        ...(payload.generationConfig || {}),
        thinkingConfig: {
          thinkingLevel: getThinkingLevel(currentModel, forStoryGeneration),
        },
      },
    };

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${currentModel}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
          }
        );

        if (res.ok) {
          return await res.json();
        }

        lastStatus = res.status;
        lastErrText = await res.text();

        // APIキー不正などのリトライ不可能なエラーは即座に終了
        if (!RETRYABLE_STATUS_CODES.has(res.status)) {
          throw new Error(`${errorPrefix}: ${lastErrText}`);
        }
      } catch (err: any) {
        if (err?.message?.startsWith(errorPrefix)) {
          throw err;
        }
        lastErrText = err?.message || 'ネットワークエラー';
      }

      if (attempt < maxAttempts) {
        const waitMs = 1200 * attempt + Math.floor(Math.random() * 400);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }

    if (mIdx < candidateModels.length - 1) {
      console.warn(
        `[Gemini] ${currentModel} が混雑のため ${candidateModels[mIdx + 1]} へフォールバックします (status: ${lastStatus})`
      );
    }
  }

  if (lastStatus === 429 || lastStatus === 503) {
    throw new Error(
      `${errorPrefix}: 無料モデルにアクセスが集中しています。数秒待ってからもう一度お試しください。`
    );
  }
  throw new Error(`${errorPrefix}: ${lastErrText}`);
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
  candidateCards: Flashcard[],
  fullBodyText: string,
  fallbackCards: Flashcard[]
): string[] {
  const lowerBody = fullBodyText.toLowerCase();
  const used: string[] = [];

  for (const card of candidateCards) {
    const rawTerm = card.term.trim();
    if (!rawTerm) continue;
    const lowerTerm = rawTerm.toLowerCase();

    if (lowerTerm.includes(' ')) {
      if (lowerBody.includes(lowerTerm)) {
        used.push(rawTerm);
      }
    } else {
      const escaped = lowerTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      let stem = escaped;
      if (lowerTerm.endsWith('y') && lowerTerm.length >= 3) {
        stem = escaped.slice(0, -1);
      } else if (lowerTerm.length > 4) {
        stem = escaped.slice(0, -1);
      }
      const regex = new RegExp(`\\b${stem}[a-z'-]*\\b`, 'i');
      if (regex.test(fullBodyText)) {
        used.push(rawTerm);
      }
    }
  }

  return used.length > 0 ? used : fallbackCards.map((c) => c.term);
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
 * 1. プレーンテキストで英文ストーリーのみを生成（TOEFL特化トピック × 手動選択CEFR準拠）
 */
export async function generateStoryFromCards(
  cards: Flashcard[],
  model: StoryModelType,
  length: StoryLengthType,
  wordCount: number,
  theme: StoryThemeType,
  cefrLevel: StoryCefrLevelType,
  _syntax: StorySyntaxType,
  ttsProvider: StoryTTSProviderType,
  settings: AppSettings,
  wpmMode = false,
  existingTitles: string[] = [],
  _existingStories: GeneratedStory[] = [],
  retryCount = 0
): Promise<GeneratedStory> {
  if (cards.length === 0) {
    throw new Error('単語が登録されていません。先に単語を追加してください。');
  }

  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }

  const targetCefr: StoryCefrLevelType = cefrLevel || 'B2';
  const cefrProfile = CEFR_PROFILES[targetCefr];

  const targetWords = Math.max(
    30,
    Math.min(4000, Math.round(Number(length) || 200))
  );
  const minWords = Math.round(targetWords * 0.9);
  const maxWords = Math.round(targetWords * 1.15);

  const targetPickCount = Math.max(
    1,
    Math.min(cards.length, Math.round(Number(wordCount) || 4))
  );

  const candidatePoolSize = Math.min(
    cards.length,
    Math.max(targetPickCount, Math.min(90, Math.round(targetPickCount * 1.8)))
  );

  const shuffled = shuffleArray(cards);
  const candidateCards = shuffled.slice(0, candidatePoolSize);
  const fallbackCards = candidateCards.slice(0, targetPickCount);

  const wordListStr = candidateCards
    .map((c) => `- ${c.term} (${c.definition})`)
    .join('\n');

  const vocabRequirementRule =
    candidatePoolSize > targetPickCount
      ? `From the ${candidatePoolSize} candidate words below, select the ${targetPickCount} words that fit together most naturally within your chosen topic, and weave ALL ${targetPickCount} selected words evenly across the paragraphs with authentic collocations. Never force incompatible words awkwardly.`
      : `Naturally incorporate ALL ${targetPickCount} target words evenly across the paragraphs in authentic contexts with natural collocations.`;

  const avgWordsPerSentence = cefrProfile.avgWordsPerSentence;
  const approxTotalSentences = Math.max(
    3,
    Math.round(targetWords / avgWordsPerSentence)
  );
  const approxParagraphs =
    targetWords < 110
      ? 1
      : targetWords < 260
      ? 2
      : targetWords < 480
      ? 3
      : Math.min(8, Math.round(targetWords / 140));
  const sentencesPerParagraph = Math.max(
    2,
    Math.round(approxTotalSentences / approxParagraphs)
  );

  const resolvedThemeKey = String(theme || 'auto');
  const isAutoToeflTheme =
    resolvedThemeKey === 'auto' || !(resolvedThemeKey in THEME_LABEL_MAP);

  // CEFRレベルに応じたドメイン候補（3つ）と論理展開（1つ）をランダム抽選
  const toeflSeeds = getToeflSeedsByCefr(targetCefr);
  const pickedDomains = shuffleArray(toeflSeeds.domains).slice(0, 3);
  const pickedPattern =
    toeflSeeds.patterns[Math.floor(Math.random() * toeflSeeds.patterns.length)];

  const themeAndCraftRule = isAutoToeflTheme
    ? `Analyze the candidate vocabulary first, then choose ONE narrow, concrete subject that naturally fits the selected words. Strongly prefer one of these domains if it fits: (${pickedDomains.join(' / ')}). If none fit, pick an equally specific, non-generic university textbook subject.
- Nonfiction Only: Write strictly as an objective textbook or encyclopedia article about real-world phenomena, mechanisms, or history. NEVER write a fictional story (no "Long ago, a group of scientists...", no invented characters, and no moral/happy endings where people feel proud, ashamed, or live peacefully).
- Anchor Subject: Focus the entire passage on ONE specific species, historical era, geographical region, or physical mechanism rather than surveying a broad topic generally.
- Mandatory Rhetorical Structure: ${pickedPattern}
- Anti-Cliché Domains: Strictly avoid modern pop-science or tech-blog clichés (e.g., social media attention spans, smartphones, remote work, generic AI taking jobs, honeybee decline, urban heat islands, Roman concrete, generic climate-change activism).
- Academic Tone & CEFR Calibration: Strictly adapt all English language difficulty to CEFR ${targetCefr}. ${cefrProfile.toneRule} ${toeflSeeds.hedgingRule}`
    : NARRATIVE_THEMES.has(resolvedThemeKey)
    ? resolvedThemeKey === 'dialogue'
      ? `Strictly write within: ${THEME_LABEL_MAP[resolvedThemeKey]}. Write natural, dynamic spoken English with realistic back-and-forth exchanges and distinct speaker voices, strictly calibrated to CEFR ${targetCefr}.`
      : `Strictly write within: ${THEME_LABEL_MAP[resolvedThemeKey]}. Start in media res (jump directly into a concrete scene, action, or tension). Use "show, don't tell" with vivid sensory details and believable human behavior. End with a resonant moment—NEVER a preachy moral lesson. Strictly calibrate all language to CEFR ${targetCefr}.`
    : `Strictly write within: ${THEME_LABEL_MAP[resolvedThemeKey]}. Use an objective, TOEFL-style expository structure (grounding ideas in concrete mechanisms, examples, or contrasting perspectives), strictly adapted to CEFR ${targetCefr}. ${cefrProfile.toneRule}`;

  const cefrCalibrationInstruction = `Surrounding Vocabulary Level (Strict CEFR ${targetCefr}): Write ALL surrounding non-target prose strictly within CEFR ${targetCefr} vocabulary so the reader can read comfortably without needing a dictionary for non-target words. Even though the topic is academic (TOEFL-style), do NOT use advanced or obscure words above CEFR ${targetCefr} outside the provided target words—paraphrase complex concepts using simpler CEFR ${targetCefr} words. Frame each target word with clear contextual clues (appositives, contrast, or cause-and-effect).`;

  const cleanExistingTitles = existingTitles
    .map((t) => t.trim())
    .filter(Boolean)
    .slice(0, 25);

  const duplicateTitleRule =
    cleanExistingTitles.length > 0
      ? `\n9. NEVER reuse, modify, or write about the SAME underlying subject matter as any of these already-used passages: ${cleanExistingTitles
          .map((t) => `"${t}"`)
          .join(', ')}.`
      : '';

  const retryLengthEmphasis =
    retryCount > 0
      ? `\nCRITICAL: Your previous attempt was far too short. Fully develop every paragraph with concrete explanations and examples so the body text reaches AT LEAST ${minWords} words (${approxTotalSentences} full sentences).`
      : '';

  const systemPrompt = `You are an expert English graded-reader author specializing in TOEFL-style academic topics.
Your job is to write cohesive, informative, and genuinely engaging TOEFL-themed passages whose TOPIC and LOGIC are academic, while strictly controlling the English language difficulty (vocabulary, sentence length, and syntax) to CEFR ${targetCefr}.
Write in PLAIN TEXT (NO JSON, NO Markdown, NO bolding/asterisks, NO Japanese).

【Strict Constraints】
1. Length & Structure: The English body passage MUST be between ${minWords} and ${maxWords} words (target: ${targetWords} words). Structure it into ${approxParagraphs} well-developed paragraph(s) of roughly ${sentencesPerParagraph} full sentences each (around ${approxTotalSentences} sentences in total). Distribute the target vocabulary evenly from the first paragraph to the last—do NOT wrap up prematurely once you use the target words.${retryLengthEmphasis}
2. ${cefrCalibrationInstruction}
3. Syntactic Complexity (Strict CEFR ${targetCefr}): Aim for an average of ~${avgWordsPerSentence} words per sentence. ${cefrProfile.syntaxRule}
4. Target Vocabulary: ${vocabRequirementRule}
5. Domain & Craft: ${themeAndCraftRule}
6. Anti-Cliché Rule: Ban generic AI throat-clearing openings ("In today's fast-paced world...", "Throughout human history...", "Have you ever wondered...", "In a bustling city...") and ban preachy summary endings ("Ultimately, this reminds us that...", "In conclusion, it is clear that...").
7. NO Preamble / NO Word Lists: Do NOT output your topic analysis, word selection, numbered lists, or any planning notes. Start directly with the passage inside <passage> tags.
8. Metadata Last: AFTER closing the </passage> tag, output a single metadata line at the very end:
   - \`TITLE: <Your Specific English Title reflecting the exact subject or mechanism>\`${duplicateTitleRule}

【Output Format】
<passage>
<Paragraph 1 of English passage>

<Paragraph 2+ of English passage if multi-paragraph>
</passage>

TITLE: <Your Specific English Title>`;

  const userPrompt = `Target word count: ${targetWords} words (${minWords}–${maxWords} words, ~${approxTotalSentences} sentences across ${approxParagraphs} paragraph(s))
Strict language level: CEFR ${targetCefr} (~${avgWordsPerSentence} words/sentence)

Candidate target words:
${wordListStr}

Select the best-fitting TOEFL-style academic topic for these words, write the English passage strictly at CEFR ${targetCefr} inside <passage>...</passage> tags with NO preamble or word lists, and put the "TITLE: ..." line at the very end.`;

  const data = await fetchGeminiWithRetry(
    model,
    apiKey,
    {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig: {
        temperature: 0.8,
        maxOutputTokens: 8192,
      },
    },
    'Gemini API エラー',
    true
  );

  const rawText = extractNonThoughtText(data);

  // <passage>...</passage> タグがある場合は中身だけを確実に抽出する
  const passageMatch = rawText.match(/<passage>([\s\S]*?)<\/passage>/i);
  const targetRawText = passageMatch ? passageMatch[1] : rawText;

  const lines = targetRawText
    .split(/\r?\n/)
    .map((l: string) => l.replace(/^\*\*|\*\*$/g, '').trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error('ストーリーの生成結果が空でした。もう一度お試しください。');
  }

  let titleEn = 'Untitled Story';
  let bodyLines = [...lines];

  // TITLE: 行はタグ外の rawText 全体から探す
  const titleMatch = rawText.match(/^TITLE\s*:\s*(.+)$/im);
  if (titleMatch) {
    titleEn = titleMatch[1].trim() || 'Untitled Story';
  }

  // 万が一 <passage> タグが出なかった場合でも TITLE: 行を本文から除外する
  let titleLineIdx = -1;
  for (let i = bodyLines.length - 1; i >= 0; i--) {
    if (/^TITLE\s*:/i.test(bodyLines[i])) {
      titleLineIdx = i;
      break;
    }
  }

  if (titleLineIdx !== -1) {
    if (!titleMatch) {
      titleEn =
        bodyLines[titleLineIdx].replace(/^TITLE\s*:/i, '').trim() ||
        'Untitled Story';
    }
    bodyLines.splice(titleLineIdx, 1);
  } else if (
    !passageMatch &&
    bodyLines.length > 1 &&
    bodyLines[0].split(/\s+/).length <= 12 &&
    !/[.!?]["']?$/.test(bodyLines[0])
  ) {
    titleEn = bodyLines[0].replace(/^#+\s*/, '').trim() || 'Untitled Story';
    bodyLines = bodyLines.slice(1);
  }

  titleEn =
    titleEn.replace(/^["'#*\s]+|["'*\s]+$/g, '').trim() || 'Untitled Story';

  const fullBodyText = bodyLines.join(' ');
  const enSentences = splitEnglishIntoSentences(fullBodyText);

  if (enSentences.length === 0) {
    throw new Error('ストーリーの本文抽出に失敗しました。もう一度お試しください。');
  }

  const sentences: StorySentence[] = enSentences.map((en) => ({
    en,
    ja: '',
  }));

  const totalWordCount = countTotalWordsInSentences(sentences);

  // 極端に短い出力（目標語数の60%未満）が返ってきた場合、1回だけ自動リトライする
  if (totalWordCount < Math.round(targetWords * 0.6) && retryCount < 1) {
    return generateStoryFromCards(
      cards,
      model,
      length,
      wordCount,
      theme,
      targetCefr,
      _syntax,
      ttsProvider,
      settings,
      wpmMode,
      existingTitles,
      _existingStories,
      retryCount + 1
    );
  }

  const usedTerms = detectUsedTargetTerms(
    candidateCards,
    fullBodyText,
    fallbackCards
  );
  const uniqueWordCount = countUniqueWordsInSentences(sentences);

  return {
    id: `story-${Date.now()}`,
    titleEn,
    titleJa: '',
    sentences,
    usedTerms,
    model,
    length: targetWords,
    cefrLevel: targetCefr,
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
Translate the given English title and numbered English sentences into natural, accurate, readable Japanese that matches the tone and register of the passage.

【Rules】
1. Translate every numbered sentence 1-to-1 while preserving natural context flow and consistent style (e.g., だ・である調 for academic/expository passages, natural spoken style for dialogue) across sentences.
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

  const data = await fetchGeminiWithRetry(
    model,
    apiKey,
    {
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
      },
    },
    '翻訳 API エラー',
    false
  );

  const rawJsonText = extractNonThoughtText(data) || '{}';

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

  const data = await fetchGeminiWithRetry(
    model,
    apiKey,
    {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [
        {
          role: 'user',
          parts: [{ text: `Sentences:\n${numberedSentences}` }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    },
    'SVOC解析 API エラー',
    false
  );

  const rawJsonText = extractNonThoughtText(data) || '{}';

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
 * 4. WPM測定用：読んでいる最中にバックグラウンドで理解度確認問題（英語4択・4問・論理読解特化）を生成する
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

  const systemPrompt = `You are a senior test item writer for TOEFL iBT and GRE Reading Comprehension.
Create EXACTLY 4 challenging multiple-choice questions ENTIRELY IN ENGLISH to rigorously verify that the reader grasped the passage's logical progression, underlying arguments, and implicit connections—not just surface-level vocabulary matching.

【Question Design Requirements (4 Distinct Logical Angles)】
Design 4 questions covering distinct higher-order comprehension skills suited to the passage:
1. Causal / Mechanism Logic: Test how a specific cause, process, or condition leads to an outcome, or what would logically happen if a variable changed.
2. Rhetorical Purpose / Logical Function: Ask WHY the author mentions a particular example, contrast, or detail in relation to the broader argument (e.g., "Why does the author mention X?", "How does the second part relate to the first?").
3. Inference / Implication: Ask what can be logically inferred from the passage, even though it is not stated verbatim.
4. Synthesis / Contrast / Exception (or Main Logical Claim): Test the overarching thesis, a subtle contrast between viewpoints, or an "All of the following EXCEPT" / nuance question.

【Strict Quality Rules】
1. Language: "questionEn" and ALL 4 "options" MUST be written strictly in natural, academic English. Write "explanationJa" in concise Japanese explaining the logical basis for the correct answer and why the distractors are flawed.
2. Anti-Skimming & Paraphrasing: NEVER create questions answerable by simple keyword matching. The correct option MUST paraphrase the passage's logic rather than copying phrases verbatim.
3. High-Quality Distractors: Make all 3 wrong options highly plausible to a superficial reader by using:
   - Reversed cause-and-effect or misattributed relationships
   - Overgeneralization / extreme claims not supported by the text
   - True details from the passage that do NOT actually answer the specific question asked
   - Subtle distortions of the author's tone or logical scope
4. Balanced Options: All 4 options must be similar in length, grammatical structure, and specificity so the correct answer does not stand out visually.
5. "correctIndex" must be an integer from 0 to 3.

【Output Format】
Output strictly valid JSON matching this schema:
{
  "questions": [
    {
      "questionEn": "English question stem...",
      "options": [
        "English option 1",
        "English option 2",
        "English option 3",
        "English option 4"
      ],
      "correctIndex": 0,
      "explanationJa": "正解の論理的根拠と、誤答選択肢がなぜ不適切かの簡潔な解説（日本語）"
    }
  ]
}`;

  const data = await fetchGeminiWithRetry(
    model,
    apiKey,
    {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [
        {
          role: 'user',
          parts: [{ text: `Title: ${titleEn}\n\nPassage:\n${fullText}` }],
        },
      ],
      generationConfig: {
        responseMimeType: 'application/json',
      },
    },
    '確認問題の生成に失敗しました',
    true
  );

  const rawJson = extractNonThoughtText(data) || '{}';
  const parsed = JSON.parse(rawJson);

  if (!Array.isArray(parsed.questions)) return [];

  return parsed.questions.slice(0, 4).map((q: any) => {
    const questionText = String(
      q.questionEn || q.question || q.questionJa || ''
    ).trim();
    const rawOptions: string[] = Array.isArray(q.options)
      ? q.options.slice(0, 4).map((o: any) => String(o).trim())
      : [];
    const origCorrectIdx = Math.max(
      0,
      Math.min(Math.max(0, rawOptions.length - 1), Number(q.correctIndex) || 0)
    );

    if (rawOptions.length === 4) {
      const indexedOptions = rawOptions.map((text, idx) => ({
        text,
        isCorrect: idx === origCorrectIdx,
      }));
      const shuffledOptions = shuffleArray(indexedOptions);
      const newCorrectIdx = shuffledOptions.findIndex((item) => item.isCorrect);

      return {
        questionJa: questionText,
        options: shuffledOptions.map((item) => item.text),
        correctIndex: newCorrectIdx >= 0 ? newCorrectIdx : 0,
        explanationJa: String(q.explanationJa || q.explanation || '').trim(),
      };
    }

    return {
      questionJa: questionText,
      options: rawOptions,
      correctIndex: origCorrectIdx,
      explanationJa: String(q.explanationJa || q.explanation || '').trim(),
    };
  });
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
