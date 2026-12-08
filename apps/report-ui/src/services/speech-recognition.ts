export type RecognitionLocale = 'auto' | 'en' | 'ar';
export type RecognitionStatus = 'idle' | 'listening' | 'processing' | 'unavailable' | 'denied' | 'failed';

export interface RecognitionResult {
  transcript: string;
  locale: 'en' | 'ar';
  alternatives: string[];
}

export interface SpeechRecognitionProvider {
  readonly name: string;
  readonly available: boolean;
  start(locale: RecognitionLocale): Promise<void>;
  stop(): Promise<RecognitionResult | null>;
  abort(): void;
  subscribe(listener: (status: RecognitionStatus) => void): () => void;
}

type BrowserSpeechRecognitionEvent = Event & {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; length: number; [index: number]: { transcript: string } }>;
};

type BrowserSpeechRecognition = EventTarget & {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

interface BrowserSpeechRecognitionWindow extends Window {
  SpeechRecognition?: new () => BrowserSpeechRecognition;
  webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
}

export class BrowserSpeechRecognitionProvider implements SpeechRecognitionProvider {
  readonly name = 'browser-speech-recognition';
  readonly available: boolean;
  private recognition: BrowserSpeechRecognition | null = null;
  private status: RecognitionStatus = 'idle';
  private listeners = new Set<(status: RecognitionStatus) => void>();
  private locale: 'en' | 'ar' = 'en';
  private requestedLocale: RecognitionLocale = 'auto';
  private transcript = '';
  private alternatives: string[] = [];
  private pending: Promise<RecognitionResult | null> | null = null;
  private resolvePending: ((result: RecognitionResult | null) => void) | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly windowRef: BrowserSpeechRecognitionWindow = window as BrowserSpeechRecognitionWindow) {
    this.available = Boolean(windowRef.SpeechRecognition || windowRef.webkitSpeechRecognition);
  }

  subscribe(listener: (status: RecognitionStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setStatus(status: RecognitionStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener(status);
  }

  private makeRecognition(locale: RecognitionLocale): BrowserSpeechRecognition | null {
    const Constructor = this.windowRef.SpeechRecognition || this.windowRef.webkitSpeechRecognition;
    if (!Constructor) return null;
    const recognition = new Constructor();
    this.requestedLocale = locale;
    const browserLanguages = this.windowRef.navigator?.languages || [];
    const documentLanguage = this.windowRef.document?.documentElement?.lang || '';
    const preferredAutoLocale = [documentLanguage, ...browserLanguages]
      .find((value) => /^(ar|en)/i.test(value || ''))?.toLowerCase().startsWith('ar') ? 'ar' : 'en';
    this.locale = locale === 'ar' ? 'ar' : locale === 'en' ? 'en' : preferredAutoLocale;
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.lang = this.locale === 'ar' ? 'ar-SA' : 'en-US';
    recognition.onstart = () => this.setStatus('listening');
    recognition.onresult = (event) => {
      const texts: string[] = [];
      for (let index = event.resultIndex; index < event.results.length; index++) {
        const result = event.results[index];
        const text = result?.[0]?.transcript?.trim();
        if (text) texts.push(text);
      }
      this.transcript = texts.join(' ').trim();
      this.alternatives = Array.from(event.results)
        .flatMap((result) => Array.from({ length: Math.min(result.length, 3) }, (_, i) => result[i]?.transcript?.trim() || ''))
        .filter(Boolean);
    };
    recognition.onerror = (event) => {
      const error = event?.error;
      this.setStatus(error === 'not-allowed' || error === 'service-not-allowed' ? 'denied' : 'failed');
      this.resolvePending?.(null);
      this.resolvePending = null;
    };
    recognition.onend = () => {
      if (this.status === 'listening') this.setStatus('processing');
      const transcript = this.transcript.trim();
      const detectedLocale = this.requestedLocale === 'auto'
        ? /[\u0600-\u06ff]/.test(transcript) ? 'ar' : 'en'
        : this.locale;
      this.locale = detectedLocale;
      this.resolvePending?.(transcript ? { transcript, locale: detectedLocale, alternatives: this.alternatives } : null);
      this.resolvePending = null;
    };
    return recognition;
  }

  async start(locale: RecognitionLocale): Promise<void> {
    if (!this.available) {
      this.setStatus('unavailable');
      return;
    }
    this.abort();
    this.transcript = '';
    this.alternatives = [];
    this.recognition = this.makeRecognition(locale);
    if (!this.recognition) {
      this.setStatus('unavailable');
      return;
    }
    this.pending = new Promise<RecognitionResult | null>((resolve) => {
      this.resolvePending = resolve;
    });
    this.setStatus('listening');
    this.recognition.start();
    this.timeout = setTimeout(() => this.stop(), 12_000);
  }

  async stop(): Promise<RecognitionResult | null> {
    if (this.timeout) {
      clearTimeout(this.timeout);
      this.timeout = null;
    }
    if (!this.recognition || !this.pending) return null;
    this.setStatus('processing');
    try { this.recognition.stop(); } catch { this.resolvePending?.(null); }
    return this.pending.finally(() => {
      this.pending = null;
      this.recognition = null;
      if (this.status === 'processing') this.setStatus('idle');
    });
  }

  abort(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = null;
    try { this.recognition?.abort(); } catch { /* Ignore browser cleanup races. */ }
    this.resolvePending?.(null);
    this.resolvePending = null;
    this.pending = null;
    this.recognition = null;
    this.setStatus('idle');
  }
}
