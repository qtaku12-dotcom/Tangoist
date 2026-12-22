import type { AppSettings, Flashcard } from '../types';

export interface ClozeCardData {
  cardId: string;
  clozeSentence: string;    // ターゲット単語が ( _____ ) になっている例文
  paraphraseEn: string;     // 簡単な英語での言い換え（ヒント）
  completedSentence: string; // 正解の単語が入った完全な例文（裏面用）
  targetForm: string;       // 例文中で使われた実際の活用形（原形と違う場合用）
}

/**
 * ターゲット単語の穴埋め例文と、簡単な英語での言い換えを生成する（1枚分）
 * 高速化のため gemini-3.5-flash-lite / minimal thinking を使用
 */
export async function generateClozeCard(
  card: Flashcard,
  settings: AppSettings
): Promise<ClozeCardData> {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを登録してください。');
  }

  const systemPrompt = `You are an expert English teacher designing cloze flashcards for Japanese learners.
Given a target English word/phrase and its Japanese meaning, create a concise, natural example sentence and a simple English paraphrase.

【Strict Rules】
1. "completedSentence": A natural, clear English sentence (10-15 words) that uses the target word naturally in its primary meaning. Avoid clichés.
2. "clozeSentence": The exact same sentence as "completedSentence", with ONLY the target word/phrase (or its inflected form) replaced by "( _____ )".
3. "paraphraseEn": A very simple English paraphrase of the SAME sentence (CEFR A2-B1 vocabulary, no difficult words, max 12-15 words) so the learner can understand the exact intended meaning WITHOUT Japanese. Never include the target word or its root in "paraphraseEn".
4. "targetForm": The exact word/phrase form that fills the blank (e.g., "abandoned" or "abandon").
5. Output strictly valid JSON matching this schema:
{
  "completedSentence": "The team had to abandon the project due to lack of funding.",
  "clozeSentence": "The team had to ( _____ ) the project due to lack of funding.",
  "paraphraseEn": "The team had to stop the project because they ran out of money.",
  "targetForm": "abandon"
}`;

  const userPrompt = `Target word: ${card.term}\nMeaning (reference): ${card.definition}`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: 'minimal' },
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
    parts.find((p: any) => !p.thought && typeof p.text === 'string')?.text ||
    '{}';
  const parsed = JSON.parse(rawJson);

  return {
    cardId: card.id,
    clozeSentence: String(parsed.clozeSentence || '').trim(),
    paraphraseEn: String(parsed.paraphraseEn || '').trim(),
    completedSentence: String(parsed.completedSentence || '').trim(),
    targetForm: String(parsed.targetForm || card.term).trim(),
  };
}
