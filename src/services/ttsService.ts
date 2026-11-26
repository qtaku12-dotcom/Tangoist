import { supabase } from './supabase';
import type { AppSettings, Flashcard } from '../types';

export interface TTSPlayResult {
  success: boolean;
  usedFallback?: boolean;
  errorMessage?: string;
}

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

// 有料TTSから Blob を取得する
async function fetchTTSBlob(text: string, settings: AppSettings): Promise<Blob> {
  if (settings.ttsProvider === 'openai') {
    if (!settings.openaiApiKey) throw new Error('OpenAI API Keyなし');
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${settings.openaiApiKey.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'tts-1',
        input: text,
        voice: settings.openaiVoice || 'alloy',
        speed: settings.speechRate,
      }),
    });
    if (!res.ok) throw new Error('OpenAI API エラー');
    return await res.blob();
  }

  if (settings.ttsProvider === 'elevenlabs') {
    if (!settings.elevenlabsApiKey) throw new Error('ElevenLabs API Keyなし');
    const voiceId = settings.elevenlabsVoiceId || '21m00Tcm4TlvDq8ikWAM';
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: {
        'xi-api-key': settings.elevenlabsApiKey.trim(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
    });
    if (!res.ok) throw new Error('ElevenLabs API エラー');
    return await res.blob();
  }

  throw new Error('未対応のTTSプロバイダー');
}

// 単なるテスト再生用（設定タブ等で使用）
export async function playTTS(text: string, settings: AppSettings): Promise<TTSPlayResult> {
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

    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      // 表と裏で別々のファイル名でアップロード
      const filePath = `${user.id}/${card.id}_${side}.mp3`;
      const { error } = await supabase.storage
        .from('card-audios')
        .upload(filePath, blob, { contentType: 'audio/mp3', upsert: true });

      if (!error) {
        const { data: { publicUrl } } = supabase.storage.from('card-audios').getPublicUrl(filePath);
        const dbField = side === 'front' ? 'front_audio_url' : 'back_audio_url';

        await supabase
          .from('cards')
          .update({ [dbField]: publicUrl })
          .eq('id', card.id)
          .eq('user_id', user.id);

        if (onCardUpdated) {
          onCardUpdated({
            ...card,
            [side === 'front'
              ? 'frontAudioUrl' : 'backAudioUrl']: publicUrl, 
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
// --- src/services/ttsService.ts の末尾を差し替え ---
import type { GeneratedStory } from '../types';

export async function getOrUploadStoryAudio(
  story: GeneratedStory,
  settings: AppSettings,
  onStoryUpdated?: (updated: GeneratedStory) => void
): Promise<string | null> {
  // 1. すでにPC等でクラウド保存された音声URLがあればAPIキー不要でそのまま使う
  if (story.audioUrl) {
    return story.audioUrl;
  }

  // 2. 無料の端末標準音声の場合はnullを返す（Web Speech APIで再生）
  if (settings.ttsProvider === 'web-speech') {
    return null;
  }

  // 3. 有料TTSで生成し、ログイン中ならSupabase Storageへアップロードして共有可能にする
  try {
    const fullText = story.sentences.map((s) => s.en).join(' ');
    const blob = await fetchTTSBlob(fullText, settings);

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
  } catch (err) {
    console.warn('有料TTS生成失敗、端末標準音声へフォールバックします:', err);
    return null;
  }
}

