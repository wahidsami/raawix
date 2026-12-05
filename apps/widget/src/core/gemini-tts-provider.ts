import type { ICloudSpeechProvider } from './speech-reader.js';

export class GeminiCloudSpeechProvider implements ICloudSpeechProvider {
  public readonly name = 'GEMINI';

  constructor(
    private readonly getApiUrl: () => string,
    private readonly isEnabled: () => boolean
  ) {}

  public isAvailable(): boolean {
    return this.isEnabled() && Boolean(this.getApiUrl());
  }

  public async synthesize(
    text: string,
    lang: string
  ): Promise<{ audioUrl?: string; audioBuffer?: ArrayBuffer; contentType?: string }> {
    const apiUrl = this.getApiUrl().replace(/\/+$/, '');
    if (!apiUrl) {
      throw new Error('Widget API URL is not configured');
    }

    const locale: 'en' | 'ar' = lang.toLowerCase().startsWith('ar') ? 'ar' : 'en';
    const response = await fetch(`${apiUrl}/api/widget/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        locale,
      }),
    });

    if (!response.ok) {
      throw new Error(`Gemini TTS request failed (HTTP ${response.status})`);
    }

    const audioBuffer = await response.arrayBuffer();
    if (!audioBuffer || audioBuffer.byteLength === 0) {
      throw new Error('Gemini TTS returned an empty audio buffer');
    }

    return {
      audioBuffer,
      contentType: response.headers.get('content-type') || 'audio/wav',
    };
  }
}
