import { API_URL, apiClient } from '../lib/api';
import { prepareArabicTextForSpeech, sanitizeTextForSpeech } from '@raawi-x/core';

export type SpeechDeliveryState = 'idle' | 'speaking' | 'muted' | 'unavailable' | 'failed';

export interface SpeakOptions {
  locale: 'en' | 'ar';
  rate?: number;
}

export interface SpeechProviderDeps {
  fetchFn?: typeof fetch;
  getToken?: () => string | null;
  getSpeechSynthesis?: () => SpeechSynthesis | null;
  createUtterance?: (text: string) => SpeechSynthesisUtterance;
  createAudio?: (url: string) => HTMLAudioElement;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
  timeoutMs?: number;
}

/**
 * Checks whether browser SpeechSynthesis has a verified voice matching the requested language.
 * Never falls back silently to an English voice for Arabic text.
 */
export function hasVerifiedBrowserVoice(
  locale: 'en' | 'ar',
  synthesis: SpeechSynthesis | null | undefined = typeof window !== 'undefined' && 'speechSynthesis' in window
    ? window.speechSynthesis
    : null
): SpeechSynthesisVoice | null {
  if (!synthesis || typeof synthesis.getVoices !== 'function') {
    return null;
  }
  const voices = synthesis.getVoices();
  if (!Array.isArray(voices) || voices.length === 0) {
    return null;
  }
  const prefix = locale === 'ar' ? 'ar' : 'en';
  const exact = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  return exact || null;
}

/**
 * Waits briefly for asynchronous browser SpeechSynthesis voice population (`voiceschanged`)
 * when `getVoices()` initially returns an empty array.
 */
export async function waitForBrowserVoices(
  synthesis: SpeechSynthesis | null | undefined,
  timeoutMs = 250
): Promise<SpeechSynthesisVoice[]> {
  if (!synthesis || typeof synthesis.getVoices !== 'function') {
    return [];
  }
  const immediate = synthesis.getVoices();
  if (Array.isArray(immediate) && immediate.length > 0) {
    return immediate;
  }
  if (typeof synthesis.addEventListener !== 'function') {
    return [];
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        synthesis.removeEventListener?.('voiceschanged', onVoicesChanged);
      } catch {
        // Ignore cleanup errors
      }
      const list = synthesis.getVoices();
      resolve(Array.isArray(list) ? list : []);
    };
    const onVoicesChanged = () => finish();
    const timer = setTimeout(finish, timeoutMs);
    try {
      synthesis.addEventListener('voiceschanged', onVoicesChanged, { once: true });
    } catch {
      finish();
    }
  });
}

/**
 * Dashboard speech delivery abstraction.
 * Reuses server-side Gemini TTS (/api/auth/tts) for Arabic when browser Arabic voices are absent
 * or when cloud TTS is authorized, falling back safely to verified browser voices or textual live regions.
 */
export class DashboardSpeechService {
  private state: SpeechDeliveryState = 'idle';
  private muted = false;
  private activeAudio: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private listeners = new Set<(state: SpeechDeliveryState) => void>();
  private deps: Required<SpeechProviderDeps>;

  constructor(deps: SpeechProviderDeps = {}) {
    this.deps = {
      fetchFn: deps.fetchFn ?? ((input, init) => fetch(input, init)),
      getToken: deps.getToken ?? (() => apiClient.getToken()),
      getSpeechSynthesis:
        deps.getSpeechSynthesis ??
        (() => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null)),
      createUtterance: deps.createUtterance ?? ((text) => new SpeechSynthesisUtterance(text)),
      createAudio: deps.createAudio ?? ((url) => new Audio(url)),
      createObjectUrl: deps.createObjectUrl ?? ((blob) => URL.createObjectURL(blob)),
      revokeObjectUrl: deps.revokeObjectUrl ?? ((url) => URL.revokeObjectURL(url)),
      timeoutMs: deps.timeoutMs ?? 12000,
    };
  }

  getState(): SpeechDeliveryState {
    return this.muted ? 'muted' : this.state;
  }

  isMuted(): boolean {
    return this.muted;
  }

  subscribe(listener: (state: SpeechDeliveryState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(next: SpeechDeliveryState): void {
    this.state = next;
    const effective = this.getState();
    for (const listener of this.listeners) {
      listener(effective);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stop();
      this.setState('muted');
    } else {
      this.setState('idle');
    }
  }

  stop(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    if (this.activeAudio) {
      try {
        this.activeAudio.pause();
        this.activeAudio.currentTime = 0;
      } catch {
        // Ignore audio cleanup errors
      }
      this.activeAudio = null;
    }
    if (this.activeObjectUrl) {
      try {
        this.deps.revokeObjectUrl(this.activeObjectUrl);
      } catch {
        // Ignore URL cleanup errors
      }
      this.activeObjectUrl = null;
    }
    const synth = this.deps.getSpeechSynthesis();
    if (synth && typeof synth.cancel === 'function') {
      try {
        synth.cancel();
      } catch {
        // Ignore speechSynthesis cancel errors
      }
    }
    if (!this.muted) {
      this.setState('idle');
    }
  }

  async speak(text: string, options: SpeakOptions): Promise<'delivered' | 'muted' | 'unavailable' | 'failed'> {
    const trimmed = text.trim();
    if (!trimmed) return 'unavailable';
    if (this.muted) {
      this.setState('muted');
      return 'muted';
    }

    // Cancel any active speech to prevent overlapping playback
    this.stop();

    const safeText = sanitizeTextForSpeech(trimmed);
    const preparedText = options.locale === 'ar' ? prepareArabicTextForSpeech(safeText) : safeText;
    const rate = Math.min(1.5, Math.max(0.75, options.rate ?? 1.0));
    const synth = this.deps.getSpeechSynthesis();
    if (synth && typeof synth.getVoices === 'function' && synth.getVoices().length === 0) {
      await waitForBrowserVoices(synth);
    }
    const browserVoice = hasVerifiedBrowserVoice(options.locale, synth);

    // For Arabic, prefer server-side Gemini TTS if browser lacks a verified Arabic voice;
    // if Gemini fails/unavailable, fall back ONLY to a verified browser voice.
    if (options.locale === 'ar' && !browserVoice) {
      const cloudResult = await this.trySpeakViaGemini(preparedText, 'ar', rate);
      if (cloudResult === 'delivered') {
        return 'delivered';
      }
      this.setState(cloudResult === 'failed' ? 'failed' : 'unavailable');
      return cloudResult;
    }

    if (browserVoice && synth) {
      const browserResult = await this.trySpeakViaBrowser(preparedText, options.locale, rate, browserVoice, synth);
      if (browserResult === 'delivered') {
        return 'delivered';
      }
    }

    // If browser speech was unavailable or failed, try Gemini cloud TTS if authenticated
    const cloudFallback = await this.trySpeakViaGemini(preparedText, options.locale, rate);
    if (cloudFallback === 'delivered') {
      return 'delivered';
    }

    this.setState(cloudFallback === 'failed' ? 'failed' : 'unavailable');
    return cloudFallback;
  }

  private async trySpeakViaBrowser(
    text: string,
    locale: 'en' | 'ar',
    rate: number,
    voice: SpeechSynthesisVoice,
    synth: SpeechSynthesis
  ): Promise<'delivered' | 'failed'> {
    return new Promise((resolve) => {
      try {
        const utterance = this.deps.createUtterance(text);
        utterance.lang = locale === 'ar' ? 'ar-SA' : 'en-US';
        utterance.voice = voice;
        utterance.rate = rate;

        utterance.onend = () => {
          if (!this.muted) this.setState('idle');
          resolve('delivered');
        };
        utterance.onerror = () => {
          if (!this.muted) this.setState('failed');
          resolve('failed');
        };

        this.setState('speaking');
        synth.speak(utterance);
      } catch {
        this.setState('failed');
        resolve('failed');
      }
    });
  }

  private async trySpeakViaGemini(
    text: string,
    locale: 'en' | 'ar',
    rate: number
  ): Promise<'delivered' | 'unavailable' | 'failed'> {
    const token = this.deps.getToken();
    if (!token) return 'unavailable';

    const controller = new AbortController();
    this.activeAbortController = controller;
    const timeoutHandle = setTimeout(() => controller.abort(), this.deps.timeoutMs);

    try {
      const res = await this.deps.fetchFn(`${API_URL}/api/auth/tts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text, locale }),
        signal: controller.signal,
      });
      clearTimeout(timeoutHandle);

      if (!res.ok) {
        return res.status === 503 ? 'unavailable' : 'failed';
      }

      const blob = await res.blob();
      if (this.muted || controller.signal.aborted) {
        return 'unavailable';
      }

      const objectUrl = this.deps.createObjectUrl(blob);
      this.activeObjectUrl = objectUrl;
      const audio = this.deps.createAudio(objectUrl);
      this.activeAudio = audio;
      try {
        audio.playbackRate = rate;
      } catch {
        // Ignore unsupported playbackRate assignment in mock environments
      }

      return await new Promise<'delivered' | 'failed'>((resolve) => {
        audio.onended = () => {
          this.cleanupAudioOnly();
          if (!this.muted) this.setState('idle');
          resolve('delivered');
        };
        audio.onerror = () => {
          this.cleanupAudioOnly();
          if (!this.muted) this.setState('failed');
          resolve('failed');
        };
        this.setState('speaking');
        void audio.play().catch(() => {
          this.cleanupAudioOnly();
          if (!this.muted) this.setState('failed');
          resolve('failed');
        });
      });
    } catch {
      clearTimeout(timeoutHandle);
      return 'failed';
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  private cleanupAudioOnly(): void {
    if (this.activeObjectUrl) {
      try {
        this.deps.revokeObjectUrl(this.activeObjectUrl);
      } catch {
        // Ignore cleanup errors
      }
      this.activeObjectUrl = null;
    }
    this.activeAudio = null;
  }
}

export const dashboardSpeechService = new DashboardSpeechService();
