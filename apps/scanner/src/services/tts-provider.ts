import { config } from '../config.js';
import type { TtsProviderType } from '../config/scanner-settings.js';

export type GeminiProviderHealth = 'available' | 'configured' | 'not_configured' | 'connection_error';

export interface TtsSynthesisResult {
  audioBuffer: Buffer;
  contentType: string;
  provider: TtsProviderType;
  model: string;
}

export class TtsProviderError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = 'TtsProviderError';
  }
}

/**
 * Centralized voice persona & pacing configuration for Gemini Flash-Lite TTS.
 * Keeps conversational tone warm, clear, moderate-paced, and suitable for both Arabic and English.
 */
export const GEMINI_TTS_VOICE_STYLE = {
  en: 'Warm, friendly, clear conversational accessibility assistant voice with natural pauses and moderate pacing.',
  ar: 'نبرة صوتية دافئة وودودة وواضحة لمساعد إمكانية الوصول، بنطق عربي فصيح سليم وإيقاع محادثة معتدل ووقفات طبيعية.',
} as const;

export const TTS_SAMPLE_SENTENCES = {
  en: 'Welcome to Basir accessibility assistant. I can help you navigate this page, read content aloud, and complete forms easily.',
  ar: 'مرحباً بك في مساعد بصير لإمكانية الوصول. يمكنني مساعدتك في تصفح هذه الصفحة وقراءة المحتوى بصوت واضح وإكمال النماذج بسهولة.',
} as const;

/**
 * Wraps raw 16-bit signed little-endian mono PCM audio in a standard 44-byte RIFF/WAV header.
 */
export function wrapPcmInWav(pcmBuffer: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // PCM audio format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRateFromMime(mimeType: string): number {
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
      return parsed;
    }
  }
  return 24000;
}

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || 'Unknown TTS error');
  // Strip any potential API key tokens from error messages
  return raw.replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]').slice(0, 240);
}

export class GeminiTtsProvider {
  private lastConnectionError: string | null = null;
  private lastVerifiedOk = false;

  isConfigured(): boolean {
    return Boolean(config.tts.geminiApiKey);
  }

  getModel(): string {
    return config.tts.geminiModel || 'gemini-3.8-flash-lite-tts';
  }

  getVoice(): string {
    return config.tts.geminiVoice || 'Kore';
  }

  getStatus(activeProvider: TtsProviderType): {
    activeProvider: TtsProviderType;
    geminiConfigured: boolean;
    status: GeminiProviderHealth;
    model: string;
    voice: string;
    lastError: string | null;
  } {
    const configured = this.isConfigured();
    let status: GeminiProviderHealth = 'not_configured';
    if (configured) {
      if (this.lastConnectionError) {
        status = 'connection_error';
      } else if (this.lastVerifiedOk) {
        status = 'available';
      } else {
        status = 'configured';
      }
    }
    return {
      activeProvider,
      geminiConfigured: configured,
      status,
      model: this.getModel(),
      voice: this.getVoice(),
      lastError: this.lastConnectionError,
    };
  }

  async synthesize(params: { text: string; locale?: 'en' | 'ar' }): Promise<TtsSynthesisResult> {
    const apiKey = config.tts.geminiApiKey;
    if (!apiKey) {
      this.lastConnectionError = 'GEMINI_TTS_API_KEY is not configured';
      throw new TtsProviderError(503, 'Gemini TTS is not configured on the server.');
    }

    const trimmed = String(params.text || '').trim();
    if (!trimmed) {
      throw new TtsProviderError(400, 'Text is required for speech synthesis.');
    }
    if (trimmed.length > config.tts.maxChars) {
      throw new TtsProviderError(400, `Text exceeds maximum length (${config.tts.maxChars} characters).`);
    }

    const locale: 'en' | 'ar' = params.locale === 'ar' ? 'ar' : 'en';
    const model = this.getModel();
    const voiceName = this.getVoice();
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.tts.timeoutMs);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: trimmed,
                  speechMetadata: {
                    style: GEMINI_TTS_VOICE_STYLE[locale],
                  },
                },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName,
                },
              },
            },
          },
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        const safeMsg = sanitizeErrorMessage(`Gemini TTS HTTP ${response.status}: ${errBody}`);
        this.lastConnectionError = safeMsg;
        this.lastVerifiedOk = false;
        throw new TtsProviderError(502, `Gemini TTS provider error (HTTP ${response.status}).`);
      }

      const payload = (await response.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
            }>;
          };
        }>;
      };

      const inlineData = payload?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
      if (!inlineData?.data) {
        this.lastConnectionError = 'Gemini TTS returned no audio data';
        this.lastVerifiedOk = false;
        throw new TtsProviderError(502, 'Gemini TTS returned an empty audio response.');
      }

      const rawBytes = Buffer.from(inlineData.data, 'base64');
      const mimeType = (inlineData.mimeType || 'audio/L16;codec=pcm;rate=24000').toLowerCase();

      const hasRiffHeader = rawBytes.length >= 4 && rawBytes.subarray(0, 4).toString('ascii') === 'RIFF';
      let audioBuffer: Buffer = rawBytes;
      let contentType = 'audio/wav';

      if (mimeType.includes('mpeg') || mimeType.includes('mp3')) {
        contentType = 'audio/mpeg';
      } else if (!hasRiffHeader && (mimeType.includes('pcm') || mimeType.includes('l16') || !mimeType.includes('wav'))) {
        const sampleRate = parseSampleRateFromMime(mimeType);
        audioBuffer = wrapPcmInWav(rawBytes, sampleRate, 1, 16);
      }

      this.lastConnectionError = null;
      this.lastVerifiedOk = true;

      return {
        audioBuffer,
        contentType,
        provider: 'GEMINI',
        model,
      };
    } catch (err) {
      if (err instanceof TtsProviderError) {
        throw err;
      }
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const safeMsg = isAbort ? 'Gemini TTS request timed out' : sanitizeErrorMessage(err);
      this.lastConnectionError = safeMsg;
      this.lastVerifiedOk = false;
      throw new TtsProviderError(isAbort ? 504 : 502, safeMsg);
    } finally {
      clearTimeout(timer);
    }
  }
}

export const geminiTtsProvider = new GeminiTtsProvider();
