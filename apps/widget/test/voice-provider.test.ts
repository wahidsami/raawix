import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { SpeechReader } from '../src/core/speech-reader.js';
import { GeminiCloudSpeechProvider } from '../src/core/gemini-tts-provider.js';

describe('Widget Voice Provider Switching & Fallback', () => {
  const origFetch = globalThis.fetch;
  const origWindow = (globalThis as any).window;
  const origSpeechUtterance = (globalThis as any).SpeechSynthesisUtterance;
  const origUrl = globalThis.URL;
  const origAudio = (globalThis as any).Audio;

  beforeEach(() => {
    (globalThis as any).window = undefined;
    (globalThis as any).SpeechSynthesisUtterance = undefined;
  });

  afterEach(() => {
    globalThis.fetch = origFetch;
    (globalThis as any).window = origWindow;
    (globalThis as any).SpeechSynthesisUtterance = origSpeechUtterance;
    globalThis.URL = origUrl;
    (globalThis as any).Audio = origAudio;
  });

  it('falls back to browser SpeechSynthesis when GEMINI fails before audio playback starts', async () => {
    const spokenNative: string[] = [];
    class MockUtterance {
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
    }
    (globalThis as any).SpeechSynthesisUtterance = MockUtterance;
    (globalThis as any).window = {
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', name: 'English', default: true }],
        speak: (utt: any) => spokenNative.push(utt.text),
        cancel: () => {},
        addEventListener: () => {},
      },
      SpeechSynthesisUtterance: MockUtterance,
    };

    const reader = new SpeechReader();
    reader.setLocale('en');

    const failingCloud = new GeminiCloudSpeechProvider(() => 'https://api.example.com', () => true);
    globalThis.fetch = (async () => ({ ok: false, status: 503 })) as any;

    reader.setCloudSpeechProvider(failingCloud, true);
    reader.setPreferredProvider('GEMINI');
    reader.speak('Fallback test message');

    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(spokenNative, ['Fallback test message']);
  });

  it('does not trigger duplicate SpeechSynthesis playback if GEMINI already started playing', async () => {
    const spokenNative: string[] = [];
    class MockUtterance {
      public text: string;
      public lang = 'en-US';
      public rate = 1;
      public voice: any = null;
      constructor(t: string) {
        this.text = t;
      }
    }
    (globalThis as any).SpeechSynthesisUtterance = MockUtterance;
    (globalThis as any).window = {
      speechSynthesis: {
        getVoices: () => [{ lang: 'en-US', name: 'English', default: true }],
        speak: (utt: any) => spokenNative.push(utt.text),
        cancel: () => {},
        addEventListener: () => {},
      },
      SpeechSynthesisUtterance: MockUtterance,
    };

    globalThis.fetch = (async () => ({
      ok: true,
      headers: { get: () => 'audio/wav' },
      arrayBuffer: async () => new Uint8Array([82, 73, 70, 70]).buffer,
    })) as any;

    (globalThis as any).URL = {
      createObjectURL: () => 'blob:mock-audio-1',
      revokeObjectURL: () => {},
    };
    (globalThis as any).Audio = class {
      public onplaying: any;
      public onended: any;
      public onerror: any;
      play() {
        if (this.onplaying) this.onplaying();
        if (this.onerror) this.onerror();
        return Promise.resolve();
      }
      pause() {}
    };

    const reader = new SpeechReader();
    reader.setLocale('en');
    const cloud = new GeminiCloudSpeechProvider(() => 'https://api.example.com', () => true);
    reader.setCloudSpeechProvider(cloud, true);
    reader.setPreferredProvider('GEMINI');

    reader.speak('No duplicate playback');
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(spokenNative, []);
  });
});
