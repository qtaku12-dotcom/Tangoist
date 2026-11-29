import { supabase } from './supabase';
import type {
  AppSettings,
  Flashcard,
  GeneratedStory,
  TTSProvider,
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
    if (typeof window === 'undefined' || !window.speechSynthesis) return resolve();
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = rate;
    utterance.onend = () => resolve();
    utterance.onerror = () => resolve();
    window.speechSynthesis.speak(utterance);
  });
}

// 有料TTSから音声Blobを取得する（指定されたprovider固定）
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

  throw new Error('有効な発音モデル（ElevenLabs / Google Cloud）を選択してください');
}

// プレビュー・試聴用（新規追加タブ内で選択中のproviderでテスト再生）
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
  const audio = new Audio(URL.createObjectURL(blob));
  audio.playbackRate = settings.speechRate || 1.0;
  await audio.play();
  return { success: true };
}

// カード音声再生：カード作成時に設定された ttsProvider を厳守し、他プロバイダーで上書きしない
export async function playCardAudio(
  card: Flashcard,
  side: 'front' | 'back',
  settings: AppSettings,
  onCardUpdated?: (card: Flashcard) => void
): Promise<TTSPlayResult> {
  const text = side === 'front' ? card.term : card.definition;
  if (!text?.trim()) return { success: true };

  // 1. 作成時に標準音声（web-speech）で作成されたカードは常に標準音声で再生（後から上書き不可）
  if (card.ttsProvider === 'web-speech') {
    await playWebSpeech(text, settings.speechRate);
    return { success: true };
  }

  // 2. 既に生成・保存済みの音声URLがある場合はそのまま再生（再生成・上書き不可）
  const existingUrl = side === 'front' ? card.frontAudioUrl : card.backAudioUrl;
  if (existingUrl) {
    const audio = new Audio(existingUrl);
    audio.playbackRate = settings.speechRate || 1.0;
    await audio.play().catch(() => {});
    return { success: true };
  }

  // 3. 特定の有料TTS（elevenlabs / google-cloud）で作成され、まだURLが未保存の場合のみ、その固定プロバイダーで生成・保存（upsert: falseで上書き防止）
  try {
    const blob = await fetchTTSBlob(text, card.ttsProvider, settings);
    const blobUrl = URL.createObjectURL(blob);
    const audio = new Audio(blobUrl);
    audio.playbackRate = settings.speechRate || 1.0;
    audio.play().catch(() => {});

    const {
      data: { user },
    } = await supabase.auth.getUser();
    let finalUrl = blobUrl;

    if (user) {
      const filePath = `${user.id}/${card.id}_${side}.mp3`;
      const { error } = await supabase.storage
        .from('card-audios')
        .upload(filePath, blob, { contentType: 'audio/mp3', upsert: false });

      if (!error || error.message?.includes('already exists') || (error as any).statusCode === '409') {
        const {
          data: { publicUrl },
        } = supabase.storage.from('card-audios').getPublicUrl(filePath);
        finalUrl = publicUrl;
        const dbField = side === 'front' ? 'front_audio_url' : 'back_audio_url';

        await supabase
          .from('cards')
          .update({ [dbField]: publicUrl })
          .eq('id', card.id)
          .eq('user_id', user.id);
      }
    }

    if (onCardUpdated) {
      onCardUpdated({
        ...card,
        [side === 'front' ? 'frontAudioUrl' : 'backAudioUrl']: finalUrl,
      });
    }
    return { success: true };
  } catch (e: any) {
    // 一時的な再生フォールバックのみ行い、カードのttsProviderやURLは一切上書きしない
    await playWebSpeech(text, settings.speechRate);
    return { success: true, usedFallback: true, errorMessage: e.message };
  }
}

// ストーリー用音声取得・クラウド保存（作成時に指定された ttsProvider 固定・上書き不可）
export async function getOrUploadStoryAudio(
  story: GeneratedStory,
  settings: AppSettings,
  onStoryUpdated?: (updated: GeneratedStory) => void
): Promise<string> {
  if (story.ttsProvider === 'web-speech') {
    throw new Error('このストーリーは端末標準音声で作成されています。');
  }

  // 1. すでに保存済みの音声URLがあればそのまま返し、上書きしない
  if (story.audioUrl) {
    return story.audioUrl;
  }

  // 2. ストーリー作成時に固定された有料TTSのみで生成
  const fullText = story.sentences.map((s) => s.en).join(' ');
  const blob = await fetchTTSBlob(fullText, story.ttsProvider, settings);

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    const filePath = `${user.id}/stories/${story.id}.mp3`;
    const { error } = await supabase.storage
      .from('card-audios')
      .upload(filePath, blob, { contentType: 'audio/mp3', upsert: false });

    if (!error || error.message?.includes('already exists') || (error as any).statusCode === '409') {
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

  const localBlobUrl = URL.createObjectURL(blob);
  onStoryUpdated?.({ ...story, audioUrl: localBlobUrl });
  return localBlobUrl;
}
