import type { AppSettings, Flashcard } from '../types';
import { callGeminiJson, requireGeminiApiKey } from './geminiClient';

export interface ClozeCardData {
  cardId: string;
  clozeSentence: string;     // ターゲット単語が ( _____ ) になっている例文
  paraphraseEn: string;      // ターゲット単語の短い英英定義（A2-B1語彙）
  completedSentence: string; // 正解の単語が入った完全な例文（裏面用）
  targetForm: string;        // 例文中で使われた実際の活用形
}

/**
 * ターゲット単語の穴埋め例文と、簡単な英英定義を生成する（1枚分）
 * 高速化のため gemini-3.5-flash-lite / minimal thinking を使用
 */
export async function generateClozeCard(
  card: Flashcard,
  settings: AppSettings
): Promise<ClozeCardData> {
  const apiKey = requireGeminiApiKey(settings);

  const systemPrompt = `You are an expert English teacher designing cloze flashcards for Japanese learners.
Given a target English word/phrase and its Japanese meaning, create a concise, natural example sentence and a short learner's-dictionary-style English definition.

【Strict Rules】
1. "completedSentence": A natural, clear English sentence (10-15 words) that uses the target word naturally in its primary meaning. Avoid clichés.
2. "clozeSentence": The exact same sentence as "completedSentence", with ONLY the target word/phrase (or its inflected form) replaced by "( _____ )".
3. "paraphraseEn": A very short, simple English definition (CEFR A2-B1 vocabulary, 5-10 words, no full sentence needed) of the TARGET WORD as used in this context (like a learner's dictionary definition, e.g., "a place that protects you from bad weather or danger"). Never include the target word or its root.
4. "targetForm": The exact word/phrase form that fills the blank (e.g., "abandoned" or "abandon").
5. Make sure the blank strongly calls for the exact target word (via collocation, preposition, or specific nuance) so that overly generic words like "place", "thing", "good", or "make" cannot easily replace it.
6. Output strictly valid JSON matching this schema:
{
  "completedSentence": "The hikers found a safe shelter from the sudden heavy rain.",
  "clozeSentence": "The hikers found a safe ( _____ ) from the sudden heavy rain.",
  "paraphraseEn": "a place that protects you from bad weather or danger",
  "targetForm": "shelter"
}`;

  const userPrompt = `Target word: ${card.term}\nMeaning (reference): ${card.definition}`;

  const parsed = await callGeminiJson<any>({
    apiKey,
    model: 'gemini-3.5-flash-lite',
    systemPrompt,
    userPrompt,
    thinkingLevel: 'minimal',
  });

  return {
    cardId: card.id,
    clozeSentence: String(parsed.clozeSentence || '').trim(),
    paraphraseEn: String(parsed.paraphraseEn || '').trim(),
    completedSentence: String(parsed.completedSentence || '').trim(),
    targetForm: String(parsed.targetForm || card.term).trim(),
  };
}
