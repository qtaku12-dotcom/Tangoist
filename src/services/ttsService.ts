import { supabase } from './supabase';
import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  StoryTTSProviderType,
} from '../types';

export interface TTSPlayResult {
  success: boolean;
  usedFallback?: boolean;
  errorMessage?: string;
}

const DEFAULT_ELEVENLABS_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL'; // Sarah (標準英語ボイス)
const LEGACY_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';

// WebSpeech (無料・オフライン音声)
export function playWebSpeech(text: string, rate = 1.0): Promise<void> {
  return new Promise((resolve) => {
    if (!window.speechSynthesis) return resolve();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

// 有料TTSから音声Blobを取得する（overrideProvider指定時はそちらを優先）
async function fetchTTSBlob(
  text: string,
  settings: AppSettings,
  overrideProvider?: StoryTTSProviderType
): Promise<Blob> {
  const provider = overrideProvider || settings.ttsProvider;

  if (provider === 'openai') {
    if (!settings.openaiApiKey?.trim()) {
      throw new Error('設定画面で OpenAI APIキーを設定してください');
    }
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${settings.openaiApiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'tts-1',
        input: text,
        voice: settings.openaiVoice || 'alloy',
        speed: settings.speechRate,
      }),
    });
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      const detailMsg =
        errJson?.error?.message || JSON.stringify(errJson) || res.statusText;
      throw new Error(`OpenAI TTS エラー (${res.status}): ${detailMsg}`);
    }
    return await res.blob();
  }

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

  if (provider === 'google-cloud') {
    if (!settings.googleCloudApiKey?.trim()) {
      throw new Error('設定画面で Google Cloud APIキーを設定してください');
    }
    const res = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${settings.googleCloudApiKey.trim()}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text },
          voice: { languageCode: 'en-US', name: 'en-US-Journey-F' },
          audioConfig: {
            audioEncoding: 'MP3',
            speakingRate: settings.speechRate || 1.0,
          },
        }),
      }
    );
    if (!res.ok) {
      const errJson = await res.json().catch(() => null);
      const detailMsg =
        errJson?.error?.message || JSON.stringify(errJson) || res.statusText;
      throw new Error(`Google Cloud TTS エラー (${res.status}): ${detailMsg}`);
    }
    const data = await res.json();
    const binary = atob(data.audioContent);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'audio/mp3' });
  }

  throw new Error('有効な発音モデル（OpenAI / ElevenLabs / Google Cloud）を選択してください');
}

// 単なるテスト再生用（設定タブ・単語追加モーダル等で使用）
export async function playTTS(
  text: string,
  settings: AppSettings
): Promise<TTSPlayResult> {
  if (settings.ttsProvider === 'web-speech') {
    await playWebSpeech(text, settings.speechRate);
    return { success: true };
  }
  try {
    const blob = await fetchTTSBlob(text, settings);
    const audio = new Audio(URL.createObjectURL(blob));
    audio.play();
    return { success: true };
  } catch (e: any) {
    await playWebSpeech(text, settings.speechRate);
    return { success: true, usedFallback: true, errorMessage: e.message };
  }
}

// 表・裏それぞれに対応した音声再生・クラウド保存関数
export async function playCardAudio(
  card: Flashcard,
  side: 'front' | 'back',
  settings: AppSettings,
  onCardUpdated?: (card: Flashcard) => void
): Promise<TTSPlayResult> {
  const text = side === 'front' ? card.term : card.definition;
  const existingUrl = side === 'front' ? card.frontAudioUrl : card.backAudioUrl;

  // 1. 既にStorageに保存済みの音声URLがあればそのまま再生
  if (existingUrl) {
    const audio = new Audio(existingUrl);
    audio.play().catch(() => {});
    return { success: true };
  }

  // 2. 無料の端末音声の場合は保存を行わずに再生
  if (settings.ttsProvider === 'web-speech') {
    await playWebSpeech(text, settings.speechRate);
    return { success: true };
  }

  // 3. 有料TTS生成とSupabase Storageへの個別保存
  try {
    const blob = await fetchTTSBlob(text, settings);
    const blobUrl = URL.createObjectURL(blob);
    new Audio(blobUrl).play();

    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const filePath = `${user.id}/${card.id}_${side}.mp3`;
      const { error } = await supabase.storage
        .from('card-audios')
        .upload(filePath, blob, { contentType: 'audio/mp3', upsert: true });

      if (!error) {
        const {
          data: { publicUrl },
        } = supabase.storage.from('card-audios').getPublicUrl(filePath);
        const dbField = side === 'front' ? 'front_audio_url' : 'back_audio_url';

        await supabase
          .from('cards')
          .update({ [dbField]: publicUrl })
          .eq('id', card.id)
          .eq('user_id', user.id);

        if (onCardUpdated) {
          onCardUpdated({
            ...card,
            [side === 'front' ? 'frontAudioUrl' : 'backAudioUrl']: publicUrl,
          });
        }
      }
    }
    return { success: true };
  } catch (e: any) {
    await playWebSpeech(text, settings.speechRate);
    return { success: true, usedFallback: true, errorMessage: e.message };
  }
}

// ストーリー用音声取得・クラウド保存（標準音声フォールバックなし）
export async function getOrUploadStoryAudio(
  story: GeneratedStory,
  settings: AppSettings,
  onStoryUpdated?: (updated: GeneratedStory) => void
): Promise<string> {
  // 1. すでにPC等でクラウド保存された音声URLがあればAPIキー不要でそのまま使う
  if (story.audioUrl) {
    return story.audioUrl;
  }

  // 2. ストーリー生成時に指定された発音モデルを使用（web-speechは不可）
  const provider: StoryTTSProviderType =
    story.ttsProvider ||
    (settings.ttsProvider !== 'web-speech' ? settings.ttsProvider : 'openai');

  const fullText = story.sentences.map((s) => s.en).join(' ');
  const blob = await fetchTTSBlob(fullText, settings, provider);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const filePath = `${user.id}/stories/${story.id}.mp3`;
    const { error } = await supabase.storage
      .from('card-audios')
      .upload(filePath, blob, { contentType: 'audio/mp3', upsert: true });

    if (!error) {
      const {
        data: { publicUrl },
      } = supabase.storage.from('card-audios').getPublicUrl(filePath);

      await supabase
        .from('stories')
        .update({ audio_url: publicUrl })
        .eq('id', story.id)
        .eq('user_id', user.id);

      onStoryUpdated?.({ ...story, audioUrl: publicUrl });
      return publicUrl;
    }
  }

  return URL.createObjectURL(blob);
}
