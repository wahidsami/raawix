import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const { mockPrisma, settingsRow } = vi.hoisted(() => {
  const settingsRow = {
    id: 'settings-1',
    maxPages: 200,
    maxDepth: 10,
    maxRuntimeMs: 600000,
    ttsProvider: 'CURRENT',
    createdAt: new Date('2026-12-05T00:00:00Z'),
    updatedAt: new Date('2026-12-05T00:00:00Z'),
  };
  const mockPrisma = {
    scannerSettings: {
      findFirst: vi.fn(async () => ({ ...settingsRow })),
      create: vi.fn(async ({ data }: any) => Object.assign(settingsRow, data)),
      update: vi.fn(async ({ data }: any) => Object.assign(settingsRow, data)),
    },
  };
  return { mockPrisma, settingsRow };
});

vi.mock('../db/client.js', () => ({
  getPrismaClient: vi.fn(async () => mockPrisma),
}));

import { config } from '../config.js';
import { GeminiTtsProvider, TtsProviderError, wrapPcmInWav, TTS_SAMPLE_SENTENCES } from './tts-provider.js';
import settingsRouter from '../api/settings.js';
import { SpeechReader } from '../../../widget/src/core/speech-reader.js';
import { GeminiCloudSpeechProvider } from '../../../widget/src/core/gemini-tts-provider.js';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as any,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(k: string, v: string) {
      this.headers[k] = v;
      return this;
    },
    json(data: any) {
      this.body = data;
      return this;
    },
    send(data: any) {
      this.body = data;
      return this;
    },
  };
  return res;
}

function getRouteHandler(method: 'get' | 'put' | 'post', path: string) {
  const layer = (settingsRouter as any).stack.find(
    (l: any) => l.route?.path === path && l.route?.methods?.[method]
  );
  if (!layer) throw new Error(`Route ${method.toUpperCase()} ${path} not found`);
  const stack = layer.route.stack;
  return stack[stack.length - 1].handle;
}

describe('RAAWIX-VOICE-PROVIDER-SWITCHING-01', () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    settingsRow.ttsProvider = 'CURRENT';
    (config.tts as any).geminiApiKey = 'AIzaTestSecretKey12345678901234567890';
    (config.tts as any).geminiModel = 'gemini-3.8-flash-lite-tts';
    (config.tts as any).geminiVoice = 'Kore';
    (config.tts as any).timeoutMs = 5000;
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    vi.unstubAllGlobals();
  });

  it('1. wraps raw 24kHz PCM in a valid RIFF/WAVE header', () => {
    const pcm = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8]);
    const wav = wrapPcmInWav(pcm, 24000, 1, 16);
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.length).toBe(44 + pcm.length);
  });

  it('2. synthesizes English and Arabic (verbatim RTL) via Gemini 3.8 Flash-Lite TTS', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/L16;codec=pcm;rate=24000',
                    data: Buffer.from([10, 20, 30, 40]).toString('base64'),
                  },
                },
              ],
            },
          },
        ],
      }),
    }));
    globalThis.fetch = fetchMock as any;

    const provider = new GeminiTtsProvider();
    const enRes = await provider.synthesize({ text: TTS_SAMPLE_SENTENCES.en, locale: 'en' });
    expect(enRes.contentType).toBe('audio/wav');
    expect(enRes.audioBuffer.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(fetchMock.mock.calls[0][0]).toContain(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-lite-tts:generateContent'
    );

    const arRes = await provider.synthesize({ text: TTS_SAMPLE_SENTENCES.ar, locale: 'ar' });
    expect(arRes.audioBuffer.subarray(0, 4).toString('ascii')).toBe('RIFF');
    const arPayload = JSON.parse((fetchMock.mock.calls[1][1] as any).body);
    // Arabic RTL text must be passed verbatim without transliteration
    expect(arPayload.contents[0].parts[0].text).toBe(TTS_SAMPLE_SENTENCES.ar);
    expect(arPayload.generationConfig.responseModalities).toEqual(['AUDIO']);
    expect(provider.getStatus('GEMINI').status).toBe('available');
  });

  it('3. handles missing API key, timeout, and error redaction without leaking secrets', async () => {
    const provider = new GeminiTtsProvider();

    (config.tts as any).geminiApiKey = '';
    await expect(provider.synthesize({ text: 'Hello', locale: 'en' })).rejects.toMatchObject({
      statusCode: 503,
    });
    expect(provider.getStatus('CURRENT').status).toBe('not_configured');

    (config.tts as any).geminiApiKey = 'AIzaSecretTokenABCDEFGHIJKLMNOPQRSTUVWXYZ123';
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 500,
      text: async () => 'Upstream error with key AIzaSecretTokenABCDEFGHIJKLMNOPQRSTUVWXYZ123',
    })) as any;

    await expect(provider.synthesize({ text: 'Hello', locale: 'en' })).rejects.toBeInstanceOf(TtsProviderError);
    const status = provider.getStatus('GEMINI');
    expect(status.status).toBe('connection_error');
    expect(status.lastError).not.toContain('AIzaSecretToken');

    globalThis.fetch = vi.fn(async () => {
      const err = new Error('The operation was aborted');
      err.name = 'AbortError';
      throw err;
    }) as any;
    await expect(provider.synthesize({ text: 'Hello', locale: 'en' })).rejects.toMatchObject({
      statusCode: 504,
    });
  });

  it('4. enforces admin-only authorization, persists provider across reloads, and rejects unconfigured GEMINI', async () => {
    const putHandler = getRouteHandler('put', '/settings');
    const getHandler = getRouteHandler('get', '/settings');

    // Non-admin viewer cannot change ttsProvider
    const viewerRes = createMockRes();
    await putHandler({ user: { role: 'viewer' }, body: { ttsProvider: 'GEMINI' } } as any, viewerRes);
    expect(viewerRes.statusCode).toBe(403);
    expect(settingsRow.ttsProvider).toBe('CURRENT');

    // Admin cannot enable GEMINI if unconfigured
    (config.tts as any).geminiApiKey = '';
    const unconfRes = createMockRes();
    await putHandler({ user: { role: 'admin' }, body: { ttsProvider: 'GEMINI' } } as any, unconfRes);
    expect(unconfRes.statusCode).toBe(400);

    // Admin enables GEMINI when configured -> persisted and returned on GET /api/settings
    (config.tts as any).geminiApiKey = 'AIzaTestSecretKey12345678901234567890';
    const okRes = createMockRes();
    await putHandler({ user: { role: 'admin' }, body: { ttsProvider: 'GEMINI' } } as any, okRes);
    expect(okRes.statusCode).toBe(200);
    expect(okRes.body.ttsProvider).toBe('GEMINI');

    const reloadRes = createMockRes();
    await getHandler({ user: { role: 'admin' } } as any, reloadRes);
    expect(reloadRes.body.ttsProvider).toBe('GEMINI');
    expect(JSON.stringify(reloadRes.body)).not.toContain('AIzaTestSecretKey');
  });

  it('5. Widget SpeechReader uses Gemini when active, falls back to SpeechSynthesis before start, and avoids duplicate playback after start', async () => {
    const spokenNative: string[] = [];
    vi.stubGlobal('window', {
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', name: 'English', default: true }],
        speak: (utt: any) => {
          spokenNative.push(utt.text);
        },
        cancel: () => {},
        addEventListener: () => {},
      },
      SpeechSynthesisUtterance: class {
        public text: string;
        public lang = 'en-US';
        public rate = 1;
        public voice: any = null;
        public onstart: any;
        public onend: any;
        public onerror: any;
        constructor(t: string) {
          this.text = t;
        }
      },
    });

    const reader = new SpeechReader();
    reader.setLocale('en');

    // Case A: GEMINI fails before audio starts -> falls back cleanly to native SpeechSynthesis
    const failingCloud = new GeminiCloudSpeechProvider(() => 'https://api.example.com', () => true);
    globalThis.fetch = vi.fn(async () => ({ ok: false, status: 503 })) as any;
    reader.setCloudSpeechProvider(failingCloud, true);
    reader.setPreferredProvider('GEMINI');

    reader.speak('Fallback test message');
    await new Promise((r) => setTimeout(r, 20));
    expect(spokenNative).toEqual(['Fallback test message']);

    // Case B: GEMINI starts playing -> subsequent error does NOT trigger duplicate native playback
    spokenNative.length = 0;
    const wavBytes = wrapPcmInWav(Buffer.from([1, 2, 3, 4])).buffer;
    globalThis.fetch = vi.fn(async () => ({
      ok: true,
      headers: { get: () => 'audio/wav' },
      arrayBuffer: async () => wavBytes,
    })) as any;

    vi.stubGlobal('URL', {
      createObjectURL: () => 'blob:mock-audio-1',
      revokeObjectURL: () => {},
    });
    vi.stubGlobal(
      'Audio',
      class {
        public onplaying: any;
        public onended: any;
        public onerror: any;
        play() {
          if (this.onplaying) this.onplaying();
          if (this.onerror) this.onerror();
          return Promise.resolve();
        }
        pause() {}
      }
    );

    reader.speak('No duplicate playback');
    await new Promise((r) => setTimeout(r, 20));
    expect(spokenNative).toEqual([]);
  });

  it('6. Built widget bundle contains zero Gemini API keys or secret headers', async () => {
    const bundle = await readFile(join(__dirname, '../../../widget/dist/widget.iife.js'), 'utf-8');
    expect(bundle).not.toContain('GEMINI_TTS_API_KEY');
    expect(bundle).not.toContain('GEMINI_API_KEY');
    expect(bundle).not.toContain('x-goog-api-key');
    expect(bundle).toContain('/api/widget/tts');
  });
});
