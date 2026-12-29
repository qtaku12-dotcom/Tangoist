import type { AppSettings, StoryModelType } from '../types';

const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

const FREE_FALLBACK_MODELS: readonly string[] = [
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
];

export type ThinkingLevel = 'minimal' | 'low' | 'medium';

export function getThinkingLevel(
  model: string,
  forStoryGeneration = false
): ThinkingLevel {
  if (forStoryGeneration) {
    return model === 'gemini-3.5-flash-lite' ? 'low' : 'medium';
  }
  if (model === 'gemini-3.5-flash-lite') return 'minimal';
  return 'low';
}

export function extractNonThoughtText(data: any): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p: any) => !p?.thought && typeof p?.text === 'string')
    .map((p: any) => p.text)
    .join('');
}

export function requireGeminiApiKey(settings: AppSettings): string {
  const apiKey = settings.geminiApiKey?.trim();
  if (!apiKey) {
    throw new Error('設定画面で Gemini APIキーを設定してください。');
  }
  return apiKey;
}

export interface GeminiRequestOptions {
  apiKey: string;
  model?: StoryModelType | string;
  systemPrompt?: string;
  userPrompt: string;
  responseMimeType?: 'application/json' | 'text/plain';
  thinkingLevel?: ThinkingLevel;
  forStoryGeneration?: boolean;
  errorPrefix?: string;
  enableFallback?: boolean;
}

/**
 * リトライ＆無料モデルフォールバック付きで Gemini API を呼び出す
 */
export async function callGeminiRaw({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  systemPrompt,
  userPrompt,
  responseMimeType,
  thinkingLevel,
  forStoryGeneration = false,
  errorPrefix = 'Gemini API エラー',
  enableFallback = true,
}: GeminiRequestOptions): Promise<any> {
  const candidateModels = enableFallback
    ? Array.from(new Set<string>([model, ...FREE_FALLBACK_MODELS]))
    : [model];

  let lastStatus = 0;
  let lastErrText = '';

  for (let mIdx = 0; mIdx < candidateModels.length; mIdx++) {
    const currentModel = candidateModels[mIdx];
    const maxAttempts = enableFallback ? 2 : 1;

    const generationConfig: Record<string, any> = {
      thinkingConfig: {
        thinkingLevel:
          thinkingLevel ?? getThinkingLevel(currentModel, forStoryGeneration),
      },
    };
    if (responseMimeType) {
      generationConfig.responseMimeType = responseMimeType;
    }

    const requestBody: Record<string, any> = {
      contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
      generationConfig,
    };
    if (systemPrompt) {
      requestBody.systemInstruction = { parts: [{ text: systemPrompt }] };
    }

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${currentModel}:generateContent?key=${apiKey}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(requestBody),
          }
        );

        if (res.ok) {
          return await res.json();
        }

        lastStatus = res.status;
        lastErrText = await res.text();

        if (!RETRYABLE_STATUS_CODES.has(res.status)) {
          throw new Error(`${errorPrefix}: ${lastErrText}`);
        }
      } catch (err: any) {
        if (err?.message?.startsWith(errorPrefix)) {
          throw err;
        }
        lastErrText = err?.message || 'ネットワークエラー';
      }

      if (attempt < maxAttempts) {
        const waitMs = 1200 * attempt + Math.floor(Math.random() * 400);
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }

    if (mIdx < candidateModels.length - 1) {
      console.warn(
        `[Gemini] ${currentModel} が混雑のため ${candidateModels[mIdx + 1]} へフォールバックします (status: ${lastStatus})`
      );
    }
  }

  if (lastStatus === 429 || lastStatus === 503) {
    throw new Error(
      `${errorPrefix}: 無料モデルにアクセスが集中しています。数秒待ってからもう一度お試しください。`
    );
  }
  throw new Error(`${errorPrefix}: ${lastErrText}`);
}

/**
 * JSONレスポンスを取得してパースまで行うヘルパー
 */
export async function callGeminiJson<T = Record<string, any>>(
  options: Omit<GeminiRequestOptions, 'responseMimeType'>
): Promise<T> {
  const data = await callGeminiRaw({
    ...options,
    responseMimeType: 'application/json',
  });
  const rawJson = extractNonThoughtText(data) || '{}';
  return JSON.parse(rawJson) as T;
}

/**
 * 設定画面の接続テスト用
 */
export async function testGeminiConnection(apiKey: string): Promise<void> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
      }),
    }
  );
  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData?.error?.message || `HTTPエラー (${res.status})`);
  }
}
