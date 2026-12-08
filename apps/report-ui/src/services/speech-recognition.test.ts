import test from 'node:test';
import assert from 'node:assert/strict';
import { BrowserSpeechRecognitionProvider } from './speech-recognition.js';

class MockRecognition {
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  lang = '';
  onstart: (() => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error?: string }) => void) | null = null;
  onresult: ((event: any) => void) | null = null;
  static latest: MockRecognition;
  constructor() { MockRecognition.latest = this; }
  start() { this.onstart?.(); }
  stop() {
    this.onresult?.({ resultIndex: 0, results: Object.assign([{ 0: { transcript: this.lang.startsWith('ar') ? 'افتح التقارير' : 'open reports' }, length: 1, isFinal: true }], { length: 1 }) });
    this.onend?.();
  }
  abort() { this.onend?.(); }
}

test('browser provider recognizes English and Arabic with the requested locale', async () => {
  const win = { SpeechRecognition: MockRecognition } as unknown as Window & { SpeechRecognition: typeof MockRecognition };
  const provider = new BrowserSpeechRecognitionProvider(win as any);
  assert.equal(provider.available, true);
  await provider.start('en');
  const english = await provider.stop();
  assert.equal(english?.transcript, 'open reports');
  assert.equal(english?.locale, 'en');

  await provider.start('ar');
  const arabic = await provider.stop();
  assert.equal(arabic?.transcript, 'افتح التقارير');
  assert.equal(arabic?.locale, 'ar');
});

test('provider reports unavailable without a browser recognition implementation', async () => {
  const provider = new BrowserSpeechRecognitionProvider({} as Window);
  assert.equal(provider.available, false);
  await provider.start('auto');
  assert.equal(await provider.stop(), null);
});
