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
      body: JSON.stringify({ model: 'tts-1', input: text, voice: settings.openaiVoice || 'alloy', speed: settings.speechRate }),
    });
    if (!res.ok) throw new Error('OpenAI API エラー');
    return await res.blob();
  } 
  
  if (settings.ttsProvider === 'elevenlabs') {
    if (!settings.elevenlabsApiKey) throw new Error('ElevenLabs API Keyなし');
    const voiceId = settings.elevenlabsVoiceId || '21m00Tcm4TlvDq8ikWAM';
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: { 'xi-api-key': settings.elevenlabsApiKey.trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
    });
    if (!res.ok) throw new Error('ElevenLabs API エラー');
    return await res.blob();
  }

  throw new Error('未対応のTTSプロバイダー');
}

// 単なるテスト再生用（AddModal等で使う）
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

// カード用の再生・クラウドアップロード兼用関数
export async function playCardAudio(
  card: Flashcard,
  settings: AppSettings,
  onCardUpdated?: (card: Flashcard) => void
): Promise<TTSPlayResult> {
  
  // 1. すでにクラウドに音声URLがあれば、APIを叩かずに直接再生（無料）
  if (card.audioUrl) {
    const audio = new Audio(card.audioUrl);
    audio.play().catch(() => {});
    return { success: true };
  }

  // 2. 無料設定の場合
  if (settings.ttsProvider === 'web-speech') {
    await playWebSpeech(card.term, settings.speechRate);
    return { success: true };
  }

  // 3. 有料TTS生成 ＆ アップロード
  try {
    const blob = await fetchTTSBlob(card.term, settings);
    
    // サクサク動かすため、まずはローカルで即座に再生
    const url = URL.createObjectURL(blob);
    new Audio(url).play();

    // バックグラウンドでクラウドストレージに保存
    if (settings.syncKey) {
      const filePath = `${settings.syncKey}/${card.id}.mp3`;
      const { error } = await supabase.storage.from('card-audios').upload(filePath, blob, { contentType: 'audio/mp3', upsert: true });
      
      if (!error) {
        const { data: { publicUrl } } = supabase.storage.from('card-audios').getPublicUrl(filePath);
        // DBを更新
        await supabase.from('cards').update({ audio_url: publicUrl }).eq('id', card.id).eq('sync_key', settings.syncKey);
        // React画面上のデータも更新
        if (onCardUpdated) {
          onCardUpdated({ ...card, audioUrl: publicUrl });
        }
      }
    }
    return { success: true };

  } catch (e: any) {
    // エラー時は自動で無料音声にフォールバック
    await playWebSpeech(card.term, settings.speechRate);
    return { success: true, usedFallback: true, errorMessage: e.message };
  }
}
