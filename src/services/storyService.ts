import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryLengthType,
  StoryModelType,
  StoryStyleType,
  StoryThemeType,
  StoryTTSProviderType,
} from '../types';

const THEME_PROMPT_MAP: Record<StoryThemeType, string> = {
  auto: '自動選定（与えられた単語リストに最も自然に馴染むテーマ・分野を1つ設定して執筆すること）',
  biology:
    '生物学・生態学・進化学・動物行動学（Life Science: biology, ecology, evolution, animal behavior）',
  earth_space:
    '地質学・天文学・気象学・環境科学（Physical Science: geology, astronomy, meteorology, environmental science）',
  social_science:
    '心理学・社会学・人類学・経済学（Social Science: psychology, sociology, anthropology, economics）',
  humanities:
    '歴史学・考古学・美術史・建築学（Humanities & Arts: history, archaeology, art history, architecture）',
};

export async function generateStoryFromCards(
  cards: Flashcard[],
  model: StoryModelType,
  length: StoryLengthType,
  wordCount: number,
  style: StoryStyleType,
  theme: StoryThemeType,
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

  // シャッフルして指定個数の単語をピックアップ
  const shuffled = [...cards].sort(() => Math.random() - 0.5);
  const pickedCards = shuffled.slice(0, targetPickCount);
  const wordListStr = pickedCards
    .map((c) => `- ${c.term} (${c.definition})`)
    .join('\n');

  const themeInstruction = THEME_PROMPT_MAP[theme] || THEME_PROMPT_MAP.auto;

  const systemPrompt =
    style === 'toefl'
      ? `あなたはTOEFL iBTのリーディングおよびアカデミック講義の作問を手掛ける英語教育・学術ライティングの専門家です。
与えられた英単語リストを自然な学術的文脈で織り込み、大学教養レベルの洗練されたアカデミック・パッセージ（解説文・講義録スタイル）を作成してください。

【作成ルール】
1. ジャンル・文体: TOEFL iBTのパッセージ風の客観的・分析的な学術英文にすること。個人的な物語やフィクションのオチは書かないこと。
2. テーマ設定: ${themeInstruction}
3. 長さの目安: 約${targetWords}語前後の英文にすること。
4. 構文と語彙レベル: 1文あたり20〜30語程度の重厚な構文（関係詞節、分詞構文、無生物主語、抽象名詞化、譲歩・因果・対比の論理マーカー）を自然に含め、ターゲット単語以外の一般語彙もCEFR C1 / AWL（Academic Word List）水準に引き上げること。
5. 論理展開: トピックセンテンス（主張・現象の提示）→ 科学的・歴史的根拠や具体例 → 対比・補足または結論、というアカデミックな段落構成にすること。
6. 単語の扱い: 指定テーマの学術文として不自然な単語を無理やりねじ込むくらいなら、テーマに合う単語のみを採用し合わない単語はスキップしてよい。特に重要な1〜2語は異なる文脈で2回自然に登場させるとより良い。
7. 1文ごとに正確な英文（en）と自然な日本語訳（ja）のペアに分割して出力すること。
8. 必ず以下のJSONフォーマットのみで出力すること。

【出力JSONスキーマ】
{
  "titleEn": "学術記事風の英語タイトル",
  "titleJa": "日本語タイトル",
  "usedTerms": ["実際に使用したリスト内の単語（原形）"],
  "sentences": [
    {
      "en": "1文目の英語。",
      "ja": "1文目の自然な日本語訳。"
    }
  ]
}`
      : `あなたは英語学習者向けの優れた短編小説・エッセイ作家です。
与えられた英単語リストを自然な形で織り込み、読み手が先を知りたくなるような魅力的で一貫性のある英語のストーリー（小説・エッセイ）を作成してください。

【作成ルール】
1. テーマ設定: ${themeInstruction}
2. 長さの目安: 約${targetWords}語前後の英文にすること。
3. ストーリー性最優先: 導入・展開・余韻（または小さな発見やオチ）のある自然な物語・エッセイ構成にすること。単語を無理やり詰め込んで不自然な文脈にするくらいなら、リストの8割程度の単語を使うだけでも構わない。
4. 自然な反復: リスト内の特に重要な1〜2語は、文章の中で異なる文脈・場面で2回自然に登場させるとより良い。
5. シャドーイングとリーディングに適した、リズムが良く生き生きとした現代英語にすること。
6. 1文ごとに正確な英文（en）と自然な日本語訳（ja）のペアに分割して出力すること。
7. 必ず以下のJSONフォーマットのみで出力すること。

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

  const userPrompt = `以下の登録単語を活かして英文を作成してください:\n${wordListStr}`;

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
