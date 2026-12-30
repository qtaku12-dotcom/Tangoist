import { supabase, fetchAllPages } from './supabase';
import type { Flashcard, GeneratedStory } from '../types';
import {
  calculateStoryComprehensionRate,
  countTotalWordsInSentences,
} from './storyService';

export async function fetchAllCards() {
  return fetchAllPages('cards', {
    orderBy: [
      { column: 'created_at', ascending: true },
      { column: 'id', ascending: true },
    ],
  });
}

export async function fetchAllReviewLogs() {
  return fetchAllPages('review_logs', {
    orderBy: [
      { column: 'reviewed_at', ascending: true },
      { column: 'id', ascending: true },
    ],
  });
}

/**
 * カードのクラウド保存（カラム未作成環境でも400エラーで落ちないフォールバック付き）
 */
export async function upsertCardsToSupabase(
  userId: string,
  cardList: Flashcard[]
) {
  if (cardList.length === 0) return;

  const fullPayload = cardList.map((c) => ({
    id: c.id,
    user_id: userId,
    deck_id: c.deckId ?? null,
    notebook_id: c.notebookId ?? null,
    term: c.term,
    definition: c.definition,
    tts_provider: c.ttsProvider,
    front_audio_url: c.frontAudioUrl ?? null,
    back_audio_url: c.backAudioUrl ?? null,
    fsrs: c.fsrs,
    created_at: c.createdAt,
  }));

  const { error } = await supabase.from('cards').upsert(fullPayload);
  if (!error) return;

  console.warn('cards初回保存リトライ（拡張カラム除外）:', error.message);

  const minimalPayload = fullPayload.map(
    ({ tts_provider, front_audio_url, back_audio_url, ...rest }) => rest
  );

  const { error: retryErr } = await supabase.from('cards').upsert(minimalPayload);
  if (!retryErr) return;

  console.warn('cards第2リトライ（notebook_id除外）:', retryErr.message);

  const legacyPayload = minimalPayload.map(({ notebook_id, ...rest }) => rest);
  const { error: retryErr2 } = await supabase.from('cards').upsert(legacyPayload);
  if (retryErr2) {
    console.error('カード保存エラー:', retryErr2);
  }
}

/**
 * ストーリーのクラウド保存（旧スキーマ互換フォールバック付き）
 */
export async function upsertStoriesToSupabase(
  userId: string,
  storyList: GeneratedStory[]
) {
  if (storyList.length === 0) return;

  const fullPayload = storyList.map((s) => {
    const comp = calculateStoryComprehensionRate(s);
    const totalWords =
      typeof s.totalWordCount === 'number' && s.totalWordCount > 0
        ? s.totalWordCount
        : countTotalWordsInSentences(s.sentences);

    return {
      id: s.id,
      user_id: userId,
      notebook_id: s.notebookId ?? null, // ★追加
      title_en: s.titleEn,
      title_ja: s.titleJa,
      sentences: s.sentences,
      used_terms: s.usedTerms,
      model: s.model,
      length: s.length,
      cefr_level: s.cefrLevel ?? null,
      tts_provider: s.ttsProvider,
      audio_url: s.audioUrl ?? null,
      word_timings: s.wordTimings ?? null,
      looked_up_words: s.lookedUpWords ?? [],
      total_word_count: totalWords,
      unique_word_count: comp.totalUnique,
      comprehension_rate: comp.rate,
      wpm_mode: Boolean(s.wpmMode),
      measured_wpm: s.measuredWpm ?? null,
      reading_seconds: s.readingSeconds ?? null,
      comprehension_questions: s.comprehensionQuestions ?? null,
      read_at: s.readAt ?? null,
      created_at: s.createdAt,
    };
  });

  const { error } = await supabase.from('stories').upsert(fullPayload);
  if (!error) return;

  console.warn('stories初回保存リトライ（拡張カラム除外）:', error.message);

  const withoutOptional = fullPayload.map(
    ({
      notebook_id,
      cefr_level,
      word_timings,
      looked_up_words,
      total_word_count,
      unique_word_count,
      comprehension_rate,
      wpm_mode,
      measured_wpm,
      reading_seconds,
      comprehension_questions,
      read_at,
      ...rest
    }) => rest
  );
  const { error: retryErr1 } = await supabase
    .from('stories')
    .upsert(withoutOptional);
  if (!retryErr1) return;

  console.warn('stories第2リトライ（旧スキーマ互換）:', retryErr1.message);

  const minimalPayload = withoutOptional.map(
    ({ audio_url, tts_provider, ...minimal }) => minimal
  );
  const { error: retryErr2 } = await supabase
    .from('stories')
    .upsert(minimalPayload);

  if (retryErr2) {
    console.error('storiesのクラウド保存に完全に失敗:', retryErr2);
  }
}
