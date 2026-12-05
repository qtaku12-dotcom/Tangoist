import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryCefrLevelType,
  StoryLengthType,
  StoryModelType,
  StoryThemeType,
  StoryTTSProviderType,
} from '../types';

const THEME_AND_REGISTER_MAP: Record<StoryThemeType, string> = {
  auto: '自動選定（与えられた単語リストに最も自然に馴染むテーマを1つ設定し、その分野にふさわしい文体で執筆すること）',
  daily:
    '日常・ストーリー（読み手が先を知りたくなるような、導入・展開・余韻や小さな発見のある短編小説・エッセイ調の英文にすること）',
  business:
    'ビジネス・実務（TOEIC Part 6/7 のような社内アナウンス、ビジネス記事、顧客向け案内、業務報告など、明快でプロフェッショナルな実務文書の英文にすること）',
  biology:
    '生物学・生態学・進化学（TOEFL・英検の学術パッセージ風の客観的・分析的な解説文として、生物の適応や生態系などをテーマに執筆すること）',
  earth_space:
    '地質学・天文学・気象学・環境科学（TOEFL・英検の学術パッセージ風の客観的・分析的な解説文として、地球科学や環境問題をテーマに執筆すること）',
  social_science:
    '心理学・社会学・人類学・経済学（TOEFL・英検の学術・論説パッセージ風の客観的・分析的な文章として、人間行動や社会現象をテーマに執筆すること）',
  humanities:
    '歴史学・考古学・美術史・建築学（TOEFL・英検の学術パッセージ風の客観的・分析的な解説文として、歴史的経緯や文化的発見をテーマに執筆すること）',
};

const CEFR_PROMPT_MAP: Record<StoryCefrLevelType, string> = {
  A2: 'CEFR A2（英検準2級 / TOEIC 400点目安）：基本語彙とシンプルな単文・重文（1文10〜14語目安）を中心に構成し、ターゲット単語以外の一般語彙は平易に保つこと。',
  B1: 'CEFR B1（英検2級 / TOEIC 600点目安）：日常〜一般的な社会・実務の標準語彙と基本的な関係詞・複文（1文14〜18語目安）を用い、流れが追いやすい明快な文章にすること。',
  B2: 'CEFR B2（英検準1級 / TOEIC 800点 / TOEFL 70点目安）：ニュースやビジネス・一般教養レベルの語彙、分詞構文・受動態・論理接続詞（1文18〜24語目安）を自然に含めること。',
  C1: 'CEFR C1（英検1級 / TOEIC 900点+ / TOEFL 95点+目安）：AWL（Academic Word List）や高度な実務・学術語彙、無生物主語、抽象名詞化、多重の修飾節（1文22〜30語目安）を用いた密度の高い文章にすること。',
  C2: 'CEFR C2（ネイティブ学術誌・専門記事レベル）：高度に洗練された語彙選択・修辞・精緻な論理構造を用いること。',
};

export async function generateStoryFromCards(
  cards: Flashcard[],
  model: StoryModelType,
  length: StoryLengthType,
  wordCount: number,
  theme: StoryThemeType,
  cefrLevel: StoryCefrLevelType,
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

  const themeInstruction =
    THEME_AND_REGISTER_MAP[theme] || THEME_AND_REGISTER_MAP.auto;
  const cefrInstruction = CEFR_PROMPT_MAP[cefrLevel] || CEFR_PROMPT_MAP.B2;

  const systemPrompt = `あなたは第二言語習得論（SLA）の「理解可能なインプット（i+1）」理論に精通した英語教材作家です。
指定された基準レベルを学習者の現在の実力（i）の土台として文章全体の難易度を厳密にコントロールしつつ、与えられた単語リストを「+1（文脈から意味を推測して習得すべきターゲット語彙）」として自然に織り込んでください。

【作成ルール】
1. テーマと文体（レジスター）: ${themeInstruction}
2. 基準難易度（i の設定）: ${cefrInstruction}
3. i+1 と文脈の手がかり（Scaffolding）: ターゲット単語は、指定レベルの周囲の文脈（言い換え・対比・具体例・因果関係）から学習者が辞書なしで意味を推測できるように配置すること。ターゲット単語以外の箇所で、指定レベルを大きく超える難解なレア語彙を無闇に使わないこと。
4. 長さの目安: 約${targetWords}語前後の英文にすること。
5. 自然性と反復: テーマや文脈に全く合わない単語を無理やりねじ込んで不自然な文章にするくらいなら、合う単語のみを採用し合わない単語はスキップしてよい。特に重要な1〜2語は異なる文脈で2回自然に登場させるとより良い。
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

  const userPrompt = `以下の登録単語を「+1」のターゲット語彙として組み込み、英文を作成してください:\n${wordListStr}`;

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
