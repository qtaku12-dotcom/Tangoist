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

const DEFAULT_ELEVENLABS_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL'; // Sarah (標準英語ボイス)
const LEGACY_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';

let activeCardAudio: HTMLAudioElement | null = null;

function stopActiveCardAudio(): void {
  if (activeCardAudio) {
    activeCardAudio.pause();
    activeCardAudio.currentTime = 0;
    activeCardAudio = null;
  }
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}

function playSingleAudioElement(url: string, rate = 1.0): Promise<void> {
  stopActiveCardAudio();
  const audio = new Audio(url);
  audio.playbackRate = rate || 1.0;
  activeCardAudio = audio;
  return audio.play().catch(() => {});
}

// WebSpeech (無料・オフライン音声)
export function playWebSpeech(text: string, rate = 1.0): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return resolve();
    stopActiveCardAudio();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

// クラウドTTSから音声Blobを取得する（単発カード再生用）
export async function fetchTTSBlob(
  text: string,
  provider: Exclude<TTSProvider, 'web-speech'>,
  settings: AppSettings
): Promise<Blob> {
  if (provider === 'elevenlabs') {
    if (!settings.elevenlabsApiKey?.trim()) {
      throw new Error('設定画面で ElevenLabs APIキーを設定してください');
    }
    const voiceId =
      !settings.elevenlabsVoiceId ||
      settings.elevenlabsVoiceId === LEGACY_ELEVENLABS_VOICE_ID
        ? DEFAULT_ELEVENLABS_VOICE_ID
        : settings.elevenlabsVoiceId;

    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': settings.elevenlabsApiKey.trim(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          model_id: 'eleven_flash_v2_5',
          language_code: 'en', // 英語として明確に発音させる（日本語読みや訛りを防止）
          voice_settings: {
            stability: 0.85,        // 0.0〜1.0（高いほど抑揚・声色のブレが減り安定する）
            similarity_boost: 0.80, // 0.0〜1.0（元のボイスの声質を忠実に維持）
            style: 0.0,             // 0.0に固定（過剰な感情表現や大げさなイントネーションを防止）
            use_speaker_boost: true,
          },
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
              parts: [{ text }],
            },
          ],
          generationConfig: {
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

// ElevenLabs with-timestamps API を使って音声Blobと単語ごとのタイムスタンプを取得
async function fetchElevenLabsWithTimestamps(
  story: GeneratedStory,
  settings: AppSettings
): Promise<{ blob: Blob; wordTimings: WordTiming[] }> {
  if (!settings.elevenlabsApiKey?.trim()) {
    throw new Error('設定画面で ElevenLabs APIキーを設定してください');
  }
  const voiceId =
    !settings.elevenlabsVoiceId ||
    settings.elevenlabsVoiceId === LEGACY_ELEVENLABS_VOICE_ID
      ? DEFAULT_ELEVENLABS_VOICE_ID
      : settings.elevenlabsVoiceId;

  // 各文を半角スペース1つで連結して送信（インデックス対応を100%一致させるため）
  const sentenceTexts = story.sentences.map((s) => s.en.trim());
  const fullText = sentenceTexts.join(' ');

  const res = await fetch(
    `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps`,
    {
      method: 'POST',
      headers: {
        'xi-api-key': settings.elevenlabsApiKey.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: fullText,
        model_id: 'eleven_flash_v2_5',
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
    // 空白以外の連続文字列（句読点付きの単語単位）を抽出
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
    // 次の文との連結スペース分 (+1) を進める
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

// メモリキャッシュ（Supabase保存完了前でも即座に同一音声を使い回すため）
const memoryAudioUrlCache = new Map<string, string>();
const inFlightAudioRequests = new Map<string, Promise<string>>();

// カード音声再生
export async function playCardAudio(
  card: Flashcard,
  side: 'front' | 'back',
  settings: AppSettings,
  onCardUpdated?: (card: Flashcard) => void
): Promise<TTSPlayResult> {
  const text = side === 'front' ? card.term : card.definition;
  if (!text?.trim()) return { success: true };

    if (card.ttsProvider === 'web-speech') {
    await playWebSpeech(text, settings.speechRate);
    return { success: true };
  }

  const cloudProvider = card.ttsProvider;

  const cacheKey = `${card.id}_${side}_${cloudProvider}_${text.trim()}`;

  // 1. DB保存済みURL または メモリキャッシュがあれば即座にそれを再生（APIは叩かない）
  const existingUrl =
    (side === 'front' ? card.frontAudioUrl : card.backAudioUrl) ||
    memoryAudioUrlCache.get(cacheKey);

  if (existingUrl) {
    memoryAudioUrlCache.set(cacheKey, existingUrl);
    await playSingleAudioElement(existingUrl, settings.speechRate);
    return { success: true };
  }

  try {
    // 2. すでに同じ音声を生成中なら、二重にAPIを叩かず完了を待つ
    let fetchPromise = inFlightAudioRequests.get(cacheKey);
    if (!fetchPromise) {
      fetchPromise = (async () => {
        const blob = await fetchTTSBlob(text, cloudProvider, settings);
        const blobUrl = URL.createObjectURL(blob);
        // 生成した瞬間にメモリへ保存（2回目以降の連打でも即座にヒットさせる）
        memoryAudioUrlCache.set(cacheKey, blobUrl);

        // バックグラウンドでSupabaseへアップロード
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user) {
          const isWav = cloudProvider === 'gemini-tts';
          const ext = isWav ? 'wav' : 'mp3';
          const contentType = isWav ? 'audio/wav' : 'audio/mp3';
          const filePath = `${user.id}/${card.id}_${side}.${ext}`;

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

            memoryAudioUrlCache.set(cacheKey, publicUrl);
            const dbField = side === 'front' ? 'front_audio_url' : 'back_audio_url';

            await supabase
              .from('cards')
              .update({ [dbField]: publicUrl })
              .eq('id', card.id)
              .eq('user_id', user.id);

            onCardUpdated?.({
              ...card,
              [side === 'front' ? 'frontAudioUrl' : 'backAudioUrl']: publicUrl,
            });
            return publicUrl;
          }
        }

        onCardUpdated?.({
          ...card,
          [side === 'front' ? 'frontAudioUrl' : 'backAudioUrl']: blobUrl,
        });
        return blobUrl;
      })().finally(() => {
        inFlightAudioRequests.delete(cacheKey);
      });

      inFlightAudioRequests.set(cacheKey, fetchPromise);
    }

    const audioUrl = await fetchPromise;
    await playSingleAudioElement(audioUrl, settings.speechRate);
    return { success: true };
  } catch (e: any) {
    await playWebSpeech(text, settings.speechRate);
    return { success: true, usedFallback: true, errorMessage: e.message };
  }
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

  // すでに音声URLが保存済みの場合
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

      // word_timingsカラム未作成環境でもaudio_urlだけは保存するフォールバック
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
