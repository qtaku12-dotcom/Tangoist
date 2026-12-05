import { supabase } from './supabase';
import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  TTSProvider,
  WordTiming,
} from '../types';

export interface TTSPlayResult {
  success: boolean;
  usedFallback?: boolean;
  errorMessage?: string;
}

// ストーリー用のボイス・モデル固定値（Sarah / Eleven Flash v2.5）
const FIXED_ELEVENLABS_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL'; // Sarah - Mature, Reassuring, Confident
const FIXED_ELEVENLABS_MODEL_ID = 'eleven_flash_v2_5';
const STORY_ELEVENLABS_VOICE_SETTINGS = {
  stability: 0.6,
  similarity_boost: 0.8,
  style: 0.2,
  use_speaker_boost: true,
} as const;

let activeAudioElement: HTMLAudioElement | null = null;

function stopAllActiveAudio(): void {
  if (activeAudioElement) {
    activeAudioElement.pause();
    activeAudioElement.currentTime = 0;
    activeAudioElement = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

function playSingleAudioElement(url: string, rate = 1.0): Promise<void> {
  stopAllActiveAudio();
  const audio = new Audio(url);
  audio.playbackRate = rate || 1.0;
  activeAudioElement = audio;
  return audio.play().catch(() => {});
}

// Web Speech API（日本語・英語自動判定 ＋ 高品質ボイス固定）
export function playWebSpeech(text: string, rate = 1.0): Promise<void> {
  return new Promise((resolve) => {
    const trimmed = text?.trim();
    if (!trimmed || typeof window === 'undefined' || !window.speechSynthesis) {
      return resolve();
    }

    stopAllActiveAudio();

    const isJapanese = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/.test(trimmed);
    const utterance = new SpeechSynthesisUtterance(trimmed);
    utterance.lang = isJapanese ? 'ja-JP' : 'en-US';
    utterance.rate = rate || 1.0;

    // 端末内の高品質ボイスを優先選択して声質・アクセントを安定させる
    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
      if (isJapanese) {
        const jaVoice =
          voices.find((v) => v.name.includes('Kyoko')) ||
          voices.find((v) => v.name.includes('O-Ren')) ||
          voices.find((v) => v.name.includes('Google 日本語')) ||
          voices.find((v) => v.lang.startsWith('ja'));
        if (jaVoice) utterance.voice = jaVoice;
      } else {
        const enVoice =
          voices.find((v) => v.name.includes('Samantha')) ||
          voices.find((v) => v.name.includes('Alex')) ||
          voices.find((v) => v.name.includes('Google US English')) ||
          voices.find((v) => v.lang === 'en-US') ||
          voices.find((v) => v.lang.startsWith('en'));
        if (enVoice) utterance.voice = enVoice;
      }
    }

    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

// クラウドTTSから音声Blobを取得する（ストーリー・試聴用）
export async function fetchTTSBlob(
  text: string,
  provider: Exclude<TTSProvider, 'web-speech'>,
  settings: AppSettings
): Promise<Blob> {
  if (provider === 'elevenlabs') {
    if (!settings.elevenlabsApiKey?.trim()) {
      throw new Error('設定画面で ElevenLabs APIキーを設定してください');
    }

    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${FIXED_ELEVENLABS_VOICE_ID}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': settings.elevenlabsApiKey.trim(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: text.trim(),
          model_id: FIXED_ELEVENLABS_MODEL_ID,
          language_code: 'en',
          voice_settings: STORY_ELEVENLABS_VOICE_SETTINGS,
        }),
      }
    );
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      const detailMsg =
        errJson?.detail?.message || JSON.stringify(errJson) || res.statusText;
      throw new Error(`ElevenLabs エラー (${res.status}): ${detailMsg}`);
    }
    return await res.blob();
  }

  if (provider === 'gemini-tts') {
    const apiKey = settings.geminiApiKey?.trim();
    if (!apiKey) {
      throw new Error('設定画面で Gemini APIキーを設定してください');
    }
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [{ text: text.trim() }],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: 'Kore',
                },
              },
            },
          },
        }),
      }
    );
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      const detailMsg =
        errJson?.error?.message || JSON.stringify(errJson) || res.statusText;
      throw new Error(`Gemini TTS エラー (${res.status}): ${detailMsg}`);
    }
    const data = await res.json();
    const parts = data.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p: any) => p.inlineData?.data);

    if (!audioPart?.inlineData?.data) {
      throw new Error('Gemini TTS から音声データが返されませんでした');
    }

    const mimeType = audioPart.inlineData.mimeType || 'audio/wav';
    const binary = atob(audioPart.inlineData.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mimeType });
  }

  throw new Error('有効な発音モデル（Gemini TTS / ElevenLabs）を選択してください');
}

// ElevenLabs with-timestamps API を使って音声Blobと単語ごとのタイムスタンプを取得（ストーリー用）
async function fetchElevenLabsWithTimestamps(
  story: GeneratedStory,
  settings: AppSettings
): Promise<{ blob: Blob; wordTimings: WordTiming[] }> {
  if (!settings.elevenlabsApiKey?.trim()) {
    throw new Error('設定画面で ElevenLabs APIキーを設定してください');
  }

  const sentenceTexts = story.sentences.map((s) => s.en.trim());
  const fullText = sentenceTexts.join(' ');

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${FIXED_ELEVENLABS_VOICE_ID}/with-timestamps`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': settings.elevenlabsApiKey.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: fullText,
        model_id: FIXED_ELEVENLABS_MODEL_ID,
        language_code: 'en',
        voice_settings: STORY_ELEVENLABS_VOICE_SETTINGS,
      }),
    }
  );

  if (!res.ok) {
    const errJson = await res.json().catch(() => null);
    const detailMsg =
      errJson?.detail?.message || JSON.stringify(errJson) || res.statusText;
    throw new Error(`ElevenLabs エラー (${res.status}): ${detailMsg}`);
  }

  const data = await res.json();
  const base64Audio: string = data.audio_base64;
  const alignment = data.alignment || data.normalized_alignment;

  const binary = atob(base64Audio);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: 'audio/mp3' });

  const startTimes: number[] = alignment?.character_start_times_seconds || [];
  const endTimes: number[] = alignment?.character_end_times_seconds || [];

  const wordTimings: WordTiming[] = [];
  let charCursor = 0;

  sentenceTexts.forEach((sentenceStr, sentenceIdx) => {
    const regex = /\S+/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(sentenceStr)) !== null) {
      const wordText = match[0];
      const globalStartChar = charCursor + match.index;
      const globalEndChar = globalStartChar + wordText.length - 1;

      const start =
        startTimes[globalStartChar] !== undefined
          ? startTimes[globalStartChar]
          : wordTimings.length > 0
          ? wordTimings[wordTimings.length - 1].end
          : 0;

      const end =
        endTimes[globalEndChar] !== undefined
          ? endTimes[globalEndChar]
          : start + 0.25;

      wordTimings.push({
        word: wordText,
        sentenceIdx,
        start,
        end,
      });
    }
    charCursor += sentenceStr.length + 1;
  });

  return { blob, wordTimings };
}

// プレビュー・試聴用
export async function playTTSPreview(
  text: string,
  provider: TTSProvider,
  settings: AppSettings
): Promise<TTSPlayResult> {
  if (provider === 'web-speech') {
    await playWebSpeech(text, settings.speechRate);
    return { success: true };
  }
  const blob = await fetchTTSBlob(text, provider, settings);
  await playSingleAudioElement(URL.createObjectURL(blob), settings.speechRate);
  return { success: true };
}

// カード音声再生（単語カードは常に Web Speech API を使用）
export async function playCardAudio(
  card: Flashcard,
  side: 'front' | 'back',
  settings: AppSettings,
  _onCardUpdated?: (card: Flashcard) => void
): Promise<TTSPlayResult> {
  const text = side === 'front' ? card.term : card.definition;
  if (!text?.trim()) return { success: true };

  await playWebSpeech(text, settings.speechRate);
  return { success: true };
}

// ストーリー用音声取得・クラウド保存（ElevenLabs時は with-timestamps で単語タイミングも保存）
export async function getOrUploadStoryAudio(
  story: GeneratedStory,
  settings: AppSettings,
  onStoryUpdated?: (updated: GeneratedStory) => void
): Promise<{ audioUrl: string; wordTimings?: WordTiming[] }> {
  if (story.ttsProvider === 'web-speech') {
    throw new Error('このストーリーは端末標準音声で作成されています。');
  }

  if (story.audioUrl) {
    return { audioUrl: story.audioUrl, wordTimings: story.wordTimings };
  }

  let blob: Blob;
  let wordTimings: WordTiming[] | undefined = undefined;

  if (story.ttsProvider === 'elevenlabs') {
    const result = await fetchElevenLabsWithTimestamps(story, settings);
    blob = result.blob;
    wordTimings = result.wordTimings;
  } else {
    const fullText = story.sentences.map((s) => s.en.trim()).join(' ');
    blob = await fetchTTSBlob(fullText, story.ttsProvider, settings);
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const isWav = story.ttsProvider === 'gemini-tts';
    const ext = isWav ? 'wav' : 'mp3';
    const contentType = isWav ? 'audio/wav' : 'audio/mp3';
    const filePath = `${user.id}/stories/${story.id}.${ext}`;

    const { error } = await supabase.storage
      .from('card-audios')
      .upload(filePath, blob, { contentType, upsert: false });

    if (
      !error ||
      error.message?.includes('already exists') ||
      (error as any).statusCode === '409'
    ) {
      const {
        data: { publicUrl },
      } = supabase.storage.from('card-audios').getPublicUrl(filePath);

      const updatePayload: Record<string, any> = { audio_url: publicUrl };
      if (wordTimings) {
        updatePayload.word_timings = wordTimings;
      }

      const { error: dbErr } = await supabase
        .from('stories')
        .update(updatePayload)
        .eq('id', story.id)
        .eq('user_id', user.id);

      if (dbErr && wordTimings) {
        await supabase
          .from('stories')
          .update({ audio_url: publicUrl })
          .eq('id', story.id)
          .eq('user_id', user.id);
      }

      onStoryUpdated?.({ ...story, audioUrl: publicUrl, wordTimings });
      return { audioUrl: publicUrl, wordTimings };
    }
  }

  const localBlobUrl = URL.createObjectURL(blob);
  onStoryUpdated?.({ ...story, audioUrl: localBlobUrl, wordTimings });
  return { audioUrl: localBlobUrl, wordTimings };
}
