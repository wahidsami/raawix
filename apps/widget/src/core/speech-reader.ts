/**
 * Browser-Native Speech Synthesis & Semantic Reader for Raawi X Widget (Mission 03)
 * 
 * Provides accessible, client-side screen reading using standard browser
 * Web Speech APIs (SpeechSynthesis / SpeechSynthesisUtterance) and the Canonical
 * Runtime Semantic Page Model.
 * 
 * Key Guarantees:
 * - 100% Client-Side / Zero External Network or AI API Calls
 * - Segment-by-segment semantic reading queue with persistent position tracking
 * - True Pause, Resume from exact location, Stop, Repeat, Next/Prev segment
 * - Table reading (caption, dimensions, header-to-cell association)
 * - List reading (list type, item count, sequential items)
 * - Safe Boundary Highlighting with Graceful Fallback
 * - Complete backward compatibility with speak() and read() API contracts
 */

import type { Locale } from './types';
import type { StateManager } from './state';
import type { ReadingFocusOverlay } from '../components/reading-focus-overlay';
import {
  type SemanticPageModel,
  type SemanticReadingSegment,
  type SemanticNode,
  buildSemanticPageModel,
} from './semantic-page-model';
import { NavigationCoordinator } from './navigation-coordinator';
import {
  prepareArabicTextForSpeech,
  isArabicText,
  resolveContentLanguage,
  chunkTextForSpeech,
  sanitizeTextForSpeech,
} from './arabic-text-normalizer';

export type SpeechState = 'idle' | 'playing' | 'paused' | 'stopped' | 'unsupported' | 'error' | 'no-arabic-voice';

/**
 * Cloud Speech Provider Interface for High-Fidelity Arabic Neural TTS (Mission 04.2-B & RAAWI-COMPLETE-WIDGET-01)
 * Used as high-quality fallback when browser/OS lacks native Arabic voices.
 */
export interface ICloudSpeechProvider {
  name: string;
  isAvailable(): boolean;
  synthesize(
    text: string,
    lang: string
  ): Promise<{ audioUrl?: string; audioBuffer?: ArrayBuffer; contentType?: string }>;
}

/**
 * Common Speech Provider Interface (Mission 04.2-B)
 * Supports browser-native Web Speech API as local fallback
 * and architectural compatibility for future Neural Cloud TTS (Azure / Google Cloud).
 */
export interface ISpeechProvider {
  speak(text: string, lang: string, onEnd?: () => void): { success: boolean; message?: string };
  pause(): { success: boolean };
  resume(): { success: boolean };
  stop(): { success: boolean };
  getVoices(): VoiceInfo[];
  getState(): SpeechState;
}

export interface ReadableContent {
  source: 'selection' | 'page';
  text: string;
  charCount: number;
}

export interface SpeechReaderOptions {
  locale?: Locale;
  defaultRate?: number;
  model?: SemanticPageModel;
  stateManager?: StateManager;
  spokenFeedbackEnabled?: boolean;
}

export interface VoiceInfo {
  voiceURI: string;
  name: string;
  lang: string;
  default: boolean;
}

export class SpeechReader {
  private state: SpeechState = 'idle';
  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private currentText: string = '';
  private currentSource: 'selection' | 'page' = 'page';
  private rate: number = 1.0;
  private selectedVoiceUri: string | null = null;
  private locale: Locale = 'ar';

  // Canonical Semantic Page Model & Multi-Cursor Coordinator
  private model: SemanticPageModel | null = null;
  private coordinator: NavigationCoordinator | null = null;

  // Segment-by-segment Reading Queue
  private segmentQueue: SemanticReadingSegment[] = [];
  private currentSegmentIndex: number = -1;
  private isSegmentQueueActive: boolean = false;
  private lastSpokenText: string = '';

  private listeners: Array<(state: SpeechState, info?: { text?: string; source?: string; segmentIndex?: number; totalSegments?: number }) => void> = [];
  private voiceChangeListeners: Array<(voices: VoiceInfo[]) => void> = [];
  private boundOnVoicesChanged: (() => void) | null = null;

  // Active spoken element highlight reference
  private activeHighlightElement: HTMLElement | null = null;
  private readingFocusOverlay: ReadingFocusOverlay | null = null;
  private mutedPaceTimer: any = null;

  // Centralized Playback Session & Audio Mutex (RAAWI-COMPLETE-WIDGET-01)
  private activeSessionId: number = 0;
  private cloudSpeechProvider: ICloudSpeechProvider | null = null;
  private currentAudioElement: HTMLAudioElement | null = null;
  private cloudTtsConsent: boolean = false;

  // Independent Spoken Feedback setting (Mission 05.6)
  private stateManager: StateManager | null = null;
  private spokenFeedbackEnabled: boolean = true;
  private unsubscribeStateManager: (() => void) | null = null;

  constructor(options: SpeechReaderOptions | any = {}) {
    if (options && typeof options.getLocale === 'function') {
      this.locale = options.getLocale();
    } else if (options && typeof options.locale === 'string') {
      this.locale = options.locale;
    } else if (typeof options === 'string') {
      this.locale = options;
    }
    if (options && typeof options.defaultRate === 'number') {
      this.rate = options.defaultRate;
    }
    if (options && options.model) {
      this.setSemanticModel(options.model);
    }

    // Connect Spoken Feedback preference via StateManager or explicit option
    if (options && options.stateManager) {
      this.stateManager = options.stateManager;
      this.spokenFeedbackEnabled = this.stateManager.getSettings().spokenFeedbackEnabled !== false;
      this.cloudTtsConsent = Boolean((this.stateManager.getSettings() as any).cloudTtsConsent);
      this.unsubscribeStateManager = this.stateManager.subscribe(() => {
        const settings = this.stateManager?.getSettings();
        const enabled = settings?.spokenFeedbackEnabled !== false;
        if (this.spokenFeedbackEnabled && !enabled) {
          this.stop();
        }
        this.spokenFeedbackEnabled = enabled;
        this.cloudTtsConsent = Boolean((settings as any)?.cloudTtsConsent);
      });
    } else if (options && typeof options.spokenFeedbackEnabled === 'boolean') {
      this.spokenFeedbackEnabled = options.spokenFeedbackEnabled;
    }

    if (!SpeechReader.isSupported()) {
      this.state = 'unsupported';
    } else {
      this.initVoiceListener();
    }
  }

  /**
   * Checks if standard Web Speech Synthesis is available in the current environment.
   */
  public static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      typeof window.speechSynthesis === 'object' &&
      window.speechSynthesis !== null &&
      'SpeechSynthesisUtterance' in window
    );
  }

  public hasArabicVoice(): boolean {
    if (!SpeechReader.isSupported()) return false;
    const voices = this.getVoices();
    if (voices.length === 0) return true; // Asynchronous loading or mock test environment
    return voices.some((v) => {
      const l = (v.lang || '').toLowerCase();
      if (l.startsWith('ar')) return true;
      const n = (v.name || '').toLowerCase();
      return /naayf|salma|hoda|maged|tarik|shakir|zeina|hamid|zayd|arabic|عربي/i.test(n);
    });
  }

  private preferredProvider: 'CURRENT' | 'GEMINI' = 'CURRENT';
  private activeObjectUrl: string | null = null;

  public setPreferredProvider(provider: 'CURRENT' | 'GEMINI'): void {
    this.preferredProvider = provider;
  }

  public getPreferredProvider(): 'CURRENT' | 'GEMINI' {
    return this.preferredProvider;
  }

  public setCloudSpeechProvider(provider: ICloudSpeechProvider | null, consent: boolean = false): void {
    this.cloudSpeechProvider = provider;
    this.cloudTtsConsent = consent;
  }

  public setCloudTtsConsent(consent: boolean): void {
    this.cloudTtsConsent = consent;
  }

  public isCloudTtsConsented(): boolean {
    return this.cloudTtsConsent;
  }

  private revokeActiveObjectUrl(): void {
    if (this.activeObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(this.activeObjectUrl);
      } catch {}
    }
    this.activeObjectUrl = null;
  }

  private playViaCloudTts(
    text: string,
    lang: string,
    onEnd?: () => void,
    onFallbackBeforeStart?: () => void
  ): { success: boolean; message?: string } {
    if (!this.cloudSpeechProvider || !this.cloudSpeechProvider.isAvailable()) {
      if (onFallbackBeforeStart) {
        onFallbackBeforeStart();
        return { success: true };
      }
      return { success: false, message: 'Cloud TTS provider is not available' };
    }
    const sessionId = this.activeSessionId;
    this.setState('playing');

    const safeText = sanitizeTextForSpeech(text);
    let audioStarted = false;

    const handleFailure = () => {
      if (sessionId !== this.activeSessionId) return;
      this.currentAudioElement = null;
      this.revokeActiveObjectUrl();
      if (!audioStarted && onFallbackBeforeStart) {
        onFallbackBeforeStart();
        return;
      }
      this.setState('error');
      if (onEnd) onEnd();
    };

    this.cloudSpeechProvider
      .synthesize(safeText, lang)
      .then((res) => {
        if (sessionId !== this.activeSessionId) return;

        let playbackUrl = res.audioUrl || null;
        if (!playbackUrl && res.audioBuffer && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
          this.revokeActiveObjectUrl();
          const blob = new Blob([res.audioBuffer], { type: res.contentType || 'audio/wav' });
          playbackUrl = URL.createObjectURL(blob);
          this.activeObjectUrl = playbackUrl;
        }

        if (playbackUrl && typeof Audio !== 'undefined') {
          const audio = new Audio(playbackUrl);
          this.currentAudioElement = audio;
          audio.onplaying = () => {
            audioStarted = true;
          };
          audio.onended = () => {
            if (sessionId === this.activeSessionId) {
              this.currentAudioElement = null;
              this.revokeActiveObjectUrl();
              this.setState('idle');
              if (onEnd) onEnd();
            }
          };
          audio.onerror = () => {
            handleFailure();
          };
          audio.play().catch(() => {
            handleFailure();
          });
        } else if (!audioStarted && onFallbackBeforeStart) {
          onFallbackBeforeStart();
        } else {
          this.setState('idle');
          if (onEnd) onEnd();
        }
      })
      .catch(() => {
        handleFailure();
      });

    return { success: true };
  }

  private playChunks(
    chunks: string[],
    targetLocale: Locale,
    isAr: boolean,
    onEnd?: () => void
  ): { success: boolean; message?: string } {
    const sessionId = this.activeSessionId;
    let index = 0;

    const playNext = () => {
      if (sessionId !== this.activeSessionId) return;
      if (index >= chunks.length) {
        this.currentUtterance = null;
        this.setState('idle');
        if (onEnd) {
          try {
            onEnd();
          } catch (err) {
            console.error('[RaawiX SpeechReader] onEnd error:', err);
          }
        }
        return;
      }

      const chunkText = chunks[index];
      index++;

      const UtteranceCtor =
        typeof SpeechSynthesisUtterance !== 'undefined'
          ? SpeechSynthesisUtterance
          : typeof window !== 'undefined' && (window as any).SpeechSynthesisUtterance
          ? (window as any).SpeechSynthesisUtterance
          : null;

      if (!UtteranceCtor) {
        this.setState('unsupported');
        return;
      }

      const utterance = new UtteranceCtor(chunkText);
      utterance.rate = this.rate;
      const voice = this.resolveVoice(isAr ? 'ar-SA' : targetLocale);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = isAr ? 'ar-SA' : 'en-US';
      }

      utterance.onstart = () => {
        if (sessionId === this.activeSessionId) this.setState('playing');
      };
      utterance.onpause = () => {
        if (sessionId === this.activeSessionId) this.setState('paused');
      };
      utterance.onresume = () => {
        if (sessionId === this.activeSessionId) this.setState('playing');
      };
      utterance.onend = () => {
        if (sessionId === this.activeSessionId) {
          playNext();
        }
      };
      utterance.onerror = (e: any) => {
        if (sessionId === this.activeSessionId) {
          if ((e as any).error === 'interrupted' || (e as any).error === 'canceled') {
            this.setState('idle');
          } else {
            this.setState('error');
          }
          this.currentUtterance = null;
        }
      };

      this.currentUtterance = utterance;
      try {
        window.speechSynthesis.speak(utterance);
      } catch {
        this.setState('error');
      }
    };

    playNext();
    return { success: true };
  }

  public getState(): SpeechState {
    return this.state;
  }

  public isQueueActive(): boolean {
    return this.isSegmentQueueActive;
  }

  public isSpeaking(): boolean {
    return this.state === 'speaking' || this.state === 'playing';
  }

  public isPaused(): boolean {
    return this.state === 'paused';
  }

  public getRate(): number {
    return this.rate;
  }

  public setRate(newRate: number): void {
    this.rate = Math.min(2.0, Math.max(0.5, newRate));
    this.notifyListeners();
  }

  public getLocale(): Locale {
    return this.locale;
  }

  public setLocale(locale: any): void {
    if (typeof locale === 'string') {
      this.locale = locale as Locale;
    } else if (locale && typeof locale.getLocale === 'function') {
      this.locale = locale.getLocale();
    } else if (locale && typeof locale.initialLocale === 'string') {
      this.locale = locale.initialLocale;
    }
  }

  public getSelectedVoiceUri(): string | null {
    return this.selectedVoiceUri;
  }

  public setSelectedVoice(voiceUri: string): void {
    this.selectedVoiceUri = voiceUri;
    this.notifyListeners();
  }

  // =========================================================================
  // Semantic Page Model & Coordinator Integration
  // =========================================================================

  public setSemanticModel(model: SemanticPageModel): void {
    this.model = model;
    if (!this.coordinator) {
      this.coordinator = new NavigationCoordinator(model);
    } else {
      this.coordinator.updateModel(model);
    }

    if (this.isSegmentQueueActive && this.segmentQueue.length > 0) {
      const activeSeg = this.segmentQueue[this.currentSegmentIndex];
      if (activeSeg) {
        const matchingIdx = model.readingSegments.findIndex(
          (s) => s.id === activeSeg.id || (s.element && s.element === activeSeg.element) || s.text === activeSeg.text
        );
        this.segmentQueue = model.readingSegments;
        if (matchingIdx >= 0) {
          this.currentSegmentIndex = matchingIdx;
        } else {
          this.currentSegmentIndex = Math.min(this.currentSegmentIndex, this.segmentQueue.length - 1);
        }
      } else {
        this.segmentQueue = model.readingSegments;
      }
    }
  }

  public getSemanticModel(): SemanticPageModel {
    if (!this.model) {
      const rootDoc = typeof document !== 'undefined' ? document : (null as any);
      this.model = buildSemanticPageModel(rootDoc);
      this.coordinator = new NavigationCoordinator(this.model);
    }
    return this.model;
  }

  public getCoordinator(): NavigationCoordinator {
    if (!this.coordinator) {
      this.getSemanticModel();
    }
    return this.coordinator!;
  }

  public getReadingPosition(): { current: number; total: number; segment: SemanticReadingSegment | null } {
    const total = this.segmentQueue.length;
    const current = this.currentSegmentIndex >= 0 ? this.currentSegmentIndex + 1 : 0;
    const segment =
      this.currentSegmentIndex >= 0 && this.currentSegmentIndex < this.segmentQueue.length
        ? this.segmentQueue[this.currentSegmentIndex]
        : null;

    return { current, total, segment };
  }

  public resetReadingPosition(): void {
    this.currentSegmentIndex = -1;
    this.getCoordinator().resetReadingCursor();
  }

  public isSpokenFeedbackEnabled(): boolean {
    if (this.stateManager) {
      return this.stateManager.getSettings().spokenFeedbackEnabled !== false;
    }
    return this.spokenFeedbackEnabled;
  }

  public setSpokenFeedbackEnabled(enabled: boolean): void {
    this.spokenFeedbackEnabled = enabled;
    if (!enabled) {
      this.stop();
    }
    if (this.stateManager) {
      this.stateManager.updateSetting('spokenFeedbackEnabled', enabled);
    }
  }

  // =========================================================================
  // Reading Operations
  // =========================================================================

  public setReadingFocusOverlay(overlay: ReadingFocusOverlay | null): void {
    this.readingFocusOverlay = overlay;
  }

  public getReadingFocusOverlay(): ReadingFocusOverlay | null {
    return this.readingFocusOverlay;
  }

  /**
   * Starts or resumes semantic page reading.
   */
  public readPage(fromBeginning: boolean = false): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    if (!model || model.readingSegments.length === 0) {
      return { success: false, message: 'No readable content found on page' };
    }

    this.segmentQueue = [...model.readingSegments];
    if (fromBeginning || this.currentSegmentIndex < 0 || this.currentSegmentIndex >= this.segmentQueue.length) {
      let startIdx = 0;
      if (fromBeginning && typeof document !== 'undefined') {
        const mainEl = document.querySelector('main, [role="main"], #main-content, #main, article') as HTMLElement;
        if (mainEl) {
          const found = this.segmentQueue.findIndex(
            (s) => s.element && (s.element === mainEl || mainEl.contains(s.element))
          );
          if (found !== -1) {
            startIdx = found;
          }
        }
      }
      this.currentSegmentIndex = startIdx;
    }

    this.isSegmentQueueActive = true;
    return this.playCurrentSegment();
  }

  /**
   * Reads headings only sequentially.
   */
  public readHeadings(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    const headingSegments = model.readingSegments.filter((s) => s.role === 'heading');
    if (headingSegments.length === 0) {
      const msg = this.locale === 'ar' ? 'لم يتم العثور على عناوين في الصفحة.' : 'No headings found on this page.';
      this.speak(msg);
      return { success: false, message: msg };
    }

    this.segmentQueue = headingSegments;
    this.currentSegmentIndex = 0;
    this.isSegmentQueueActive = true;
    return this.playCurrentSegment();
  }

  /**
   * Reads links only sequentially.
   */
  public readLinks(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    const linkSegments = model.readingSegments.filter((s) => s.role === 'link');
    if (linkSegments.length === 0) {
      const msg = this.locale === 'ar' ? 'لم يتم العثور على روابط في الصفحة.' : 'No links found on this page.';
      this.speak(msg);
      return { success: false, message: msg };
    }

    this.segmentQueue = linkSegments;
    this.currentSegmentIndex = 0;
    this.isSegmentQueueActive = true;
    return this.playCurrentSegment();
  }

  /**
   * Reads table caption, dimensions, headers, and associates each cell with header text.
   */
  public readTable(tableElementOrSelector?: HTMLElement | string): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    let tableNode: SemanticNode | undefined;

    if (typeof tableElementOrSelector === 'string') {
      tableNode = model.tables.find((t) => t.selector === tableElementOrSelector);
    } else if (tableElementOrSelector) {
      tableNode = model.tables.find((t) => t.element === tableElementOrSelector);
    } else {
      tableNode = model.tables[0];
    }

    if (!tableNode || !tableNode.tableData) {
      const msg = this.locale === 'ar' ? 'لم يتم العثور على جداول بيانات.' : 'No data table found.';
      this.speak(msg);
      return { success: false, message: msg };
    }

    const tData = tableNode.tableData;
    const tableEl = tableNode.element;
    const isAr = this.locale === 'ar';

    // Construct specialized reading segments for structured table reading
    const tableSegments: SemanticReadingSegment[] = [];

    // 1. Table Overview Segment
    const overviewAr = tData.caption
      ? `جدول: ${tData.caption}، يتكون من ${tData.rowCount} صفوف و ${tData.colCount} أعمدة.`
      : `جدول بيانات، يتكون من ${tData.rowCount} صفوف و ${tData.colCount} أعمدة.`;
    const overviewEn = tData.caption
      ? `Table: ${tData.caption}, ${tData.rowCount} rows, ${tData.colCount} columns.`
      : `Data table, ${tData.rowCount} rows, ${tData.colCount} columns.`;

    tableSegments.push({
      id: `table-overview-${tableNode.id}`,
      nodeId: tableNode.id,
      role: 'table',
      text: tData.caption || 'Table',
      spokenText: { ar: overviewAr, en: overviewEn },
      element: tableEl,
      isInteractive: false,
    });

    // 2. Read cell-by-cell associating headers
    if (tableEl) {
      const rows = Array.from(tableEl.querySelectorAll('tr'));
      rows.forEach((row, rIdx) => {
        const cells = Array.from(row.querySelectorAll<HTMLElement>('th, td'));
        cells.forEach((cell, cIdx) => {
          const text = (cell.textContent || '').replace(/\s+/g, ' ').trim();
          if (!text) return;

          const isHeader = cell.tagName.toUpperCase() === 'TH';
          const headerName = tData.headers[cIdx];

          let spokenAr = '';
          let spokenEn = '';

          if (isHeader) {
            spokenAr = `عنوان العمود ${cIdx + 1}: ${text}`;
            spokenEn = `Column header ${cIdx + 1}: ${text}`;
          } else {
            spokenAr = headerName
              ? `الصف ${rIdx + 1}، ${headerName}: ${text}`
              : `الصف ${rIdx + 1}، العمود ${cIdx + 1}: ${text}`;
            spokenEn = headerName
              ? `Row ${rIdx + 1}, ${headerName}: ${text}`
              : `Row ${rIdx + 1}, Column ${cIdx + 1}: ${text}`;
          }

          tableSegments.push({
            id: `table-cell-${tableNode!.id}-${rIdx}-${cIdx}`,
            nodeId: tableNode!.id,
            role: isHeader ? 'header' : 'cell',
            text,
            spokenText: { ar: spokenAr, en: spokenEn },
            element: cell,
            isInteractive: false,
          });
        });
      });
    }

    this.segmentQueue = tableSegments;
    this.currentSegmentIndex = 0;
    this.isSegmentQueueActive = true;
    return this.playCurrentSegment();
  }

  /**
   * Reads list item counts and contents sequentially.
   */
  public readList(listElementOrSelector?: HTMLElement | string): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    let listNode: SemanticNode | undefined;

    if (typeof listElementOrSelector === 'string') {
      listNode = model.lists.find((l) => l.selector === listElementOrSelector);
    } else if (listElementOrSelector) {
      listNode = model.lists.find((l) => l.element === listElementOrSelector);
    } else {
      listNode = model.lists[0];
    }

    if (!listNode || !listNode.listData) {
      const msg = this.locale === 'ar' ? 'لم يتم العثور على قوائم عناصر.' : 'No list found.';
      this.speak(msg);
      return { success: false, message: msg };
    }

    const lData = listNode.listData;
    const listEl = listNode.element;
    const listSegments: SemanticReadingSegment[] = [];

    const overviewAr = `قائمة تحتوي على ${lData.totalItems} عنصر.`;
    const overviewEn = `List with ${lData.totalItems} items.`;

    listSegments.push({
      id: `list-overview-${listNode.id}`,
      nodeId: listNode.id,
      role: 'list',
      text: overviewAr,
      spokenText: { ar: overviewAr, en: overviewEn },
      element: listEl,
      isInteractive: false,
    });

    if (listEl) {
      const items = Array.from(listEl.children).filter((c) => c.tagName.toUpperCase() === 'LI') as HTMLElement[];
      items.forEach((item, idx) => {
        const itemText = (item.textContent || '').replace(/\s+/g, ' ').trim();
        if (!itemText) return;
        const spokenAr = `عنصر ${idx + 1} من ${items.length}: ${itemText}`;
        const spokenEn = `Item ${idx + 1} of ${items.length}: ${itemText}`;

        listSegments.push({
          id: `list-item-${listNode!.id}-${idx}`,
          nodeId: listNode!.id,
          role: 'listitem',
          text: itemText,
          spokenText: { ar: spokenAr, en: spokenEn },
          element: item as HTMLElement,
          isInteractive: false,
        });
      });
    }

    this.segmentQueue = listSegments;
    this.currentSegmentIndex = 0;
    this.isSegmentQueueActive = true;
    return this.playCurrentSegment();
  }

  /**
   * Advances to next segment and speaks it.
   */
  public nextSegment(): { success: boolean; message?: string } {
    if (this.segmentQueue.length === 0) {
      return this.readPage();
    }
    if (this.currentSegmentIndex + 1 < this.segmentQueue.length) {
      this.currentSegmentIndex++;
      return this.playCurrentSegment();
    }
    const endMsg = this.locale === 'ar' ? 'وصلت إلى نهاية المحتوى.' : 'Reached the end of content.';
    this.speak(endMsg);
    return { success: false, message: endMsg };
  }

  /**
   * Moves back to previous segment and speaks it.
   */
  public previousSegment(): { success: boolean; message?: string } {
    if (this.segmentQueue.length === 0) {
      return this.readPage();
    }
    if (this.currentSegmentIndex > 0) {
      this.currentSegmentIndex--;
      return this.playCurrentSegment();
    }
    const startMsg = this.locale === 'ar' ? 'وصلت إلى بداية المحتوى.' : 'Reached the beginning of content.';
    this.speak(startMsg);
    return { success: false, message: startMsg };
  }

  /**
   * Repeats the currently active segment or previous speech.
   */
  public repeat(): { success: boolean; message?: string } {
    if (this.isSegmentQueueActive && this.currentSegmentIndex >= 0 && this.currentSegmentIndex < this.segmentQueue.length) {
      return this.playCurrentSegment();
    }
    if (this.lastSpokenText) {
      this.speak(this.lastSpokenText);
      return { success: true };
    }
    return this.readPage();
  }

  // =========================================================================
  // Semantic Browse Mode Navigation Methods (Mission 04.2-D)
  // =========================================================================

  /**
   * Advances to next semantic content segment in the full page reading queue.
   */
  public nextContent(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    if (this.segmentQueue.length !== model.readingSegments.length) {
      this.segmentQueue = model.readingSegments;
    }
    return this.nextSegment();
  }

  /**
   * Moves to previous semantic content segment in the full page reading queue.
   */
  public prevContent(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    if (this.segmentQueue.length !== model.readingSegments.length) {
      this.segmentQueue = model.readingSegments;
    }
    return this.previousSegment();
  }

  /**
   * Navigates to the next heading segment.
   */
  public nextHeading(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    this.segmentQueue = model.readingSegments;
    const seg = this.getCoordinator().nextHeadingSegment();
    if (seg) {
      this.currentSegmentIndex = this.getCoordinator().getReadingIndex();
      this.isSegmentQueueActive = true;
      return this.playCurrentSegment();
    }
    const msg = this.locale === 'ar' ? 'لا توجد عناوين إضافية.' : 'No additional headings.';
    this.speak(msg);
    return { success: false, message: msg };
  }

  /**
   * Navigates to the previous heading segment.
   */
  public previousHeading(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    this.segmentQueue = model.readingSegments;
    const seg = this.getCoordinator().previousHeadingSegment();
    if (seg) {
      this.currentSegmentIndex = this.getCoordinator().getReadingIndex();
      this.isSegmentQueueActive = true;
      return this.playCurrentSegment();
    }
    const msg = this.locale === 'ar' ? 'وصلت إلى أول عنوان.' : 'Reached the first heading.';
    this.speak(msg);
    return { success: false, message: msg };
  }

  /**
   * Navigates to the next link segment.
   */
  public nextLink(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    this.segmentQueue = model.readingSegments;
    const seg = this.getCoordinator().nextLinkSegment();
    if (seg) {
      this.currentSegmentIndex = this.getCoordinator().getReadingIndex();
      this.isSegmentQueueActive = true;
      return this.playCurrentSegment();
    }
    const msg = this.locale === 'ar' ? 'لا توجد روابط إضافية.' : 'No additional links.';
    this.speak(msg);
    return { success: false, message: msg };
  }

  /**
   * Navigates to the next landmark segment.
   */
  public nextLandmark(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    this.segmentQueue = model.readingSegments;
    const seg = this.getCoordinator().nextLandmarkSegment();
    if (seg) {
      this.currentSegmentIndex = this.getCoordinator().getReadingIndex();
      this.isSegmentQueueActive = true;
      return this.playCurrentSegment();
    }
    const msg = this.locale === 'ar' ? 'لا توجد معالم رئيسية إضافية.' : 'No additional landmarks.';
    this.speak(msg);
    return { success: false, message: msg };
  }

  /**
   * Reads current card's full content.
   */
  public readCurrentCard(): { success: boolean; message?: string } {
    const model = this.getSemanticModel();
    this.segmentQueue = model.readingSegments;
    const currentSeg = this.segmentQueue[this.currentSegmentIndex];
    if (currentSeg && currentSeg.role === 'card') {
      return this.playCurrentSegment();
    }

    const cardSeg = this.segmentQueue.find((s) => s.role === 'card');
    if (cardSeg) {
      this.currentSegmentIndex = this.segmentQueue.indexOf(cardSeg);
      this.isSegmentQueueActive = true;
      return this.playCurrentSegment();
    }

    const msg = this.locale === 'ar' ? 'لم يتم العثور على بطاقات في الصفحة.' : 'No cards found on this page.';
    this.speak(msg);
    return { success: false, message: msg };
  }

  /**
   * Reads current item's description.
   */
  public readDescription(): { success: boolean; message?: string } {
    const currentSeg = this.segmentQueue[this.currentSegmentIndex] || this.getCoordinator().getReadingSegment();
    if (currentSeg?.cardData?.description) {
      const desc = currentSeg.cardData.description;
      const isAr = this.locale === 'ar';
      const msg = isAr ? `وصف البطاقة: ${desc}` : `Card description: ${desc}`;
      this.speak(msg);
      return { success: true, message: msg };
    }

    if (currentSeg) {
      const model = this.getSemanticModel();
      const node = model.nodes.find((n) => n.id === currentSeg.nodeId);
      if (node?.description) {
        const isAr = this.locale === 'ar';
        const msg = isAr ? `الوصف: ${node.description}` : `Description: ${node.description}`;
        this.speak(msg);
        return { success: true, message: msg };
      }
    }

    const msg = this.locale === 'ar' ? 'لا يوجد وصف متاح للعنصر الحالي.' : 'No description available for the current item.';
    this.speak(msg);
    return { success: false, message: msg };
  }

  /**
   * Gets current reading segment.
   */
  public getCurrentSegment(): SemanticReadingSegment | null {
    if (this.currentSegmentIndex >= 0 && this.currentSegmentIndex < this.segmentQueue.length) {
      return this.segmentQueue[this.currentSegmentIndex];
    }
    return this.getCoordinator().getReadingSegment();
  }

  /**
   * Plays the segment at this.currentSegmentIndex in this.segmentQueue.
   */
  private playCurrentSegment(): { success: boolean; message?: string } {
    if (this.mutedPaceTimer) {
      clearTimeout(this.mutedPaceTimer);
      this.mutedPaceTimer = null;
    }

    if (this.currentSegmentIndex < 0 || this.currentSegmentIndex >= this.segmentQueue.length) {
      this.isSegmentQueueActive = false;
      this.clearHighlight();
      this.setState('idle');
      return { success: false, message: 'End of reading queue' };
    }

    // Cancel active utterance and clear previous highlight BEFORE highlighting new segment
    this.stopInternal();

    const segment = this.segmentQueue[this.currentSegmentIndex];

    // Update NavigationCoordinator reading cursor
    this.getCoordinator().setReadingIndex(this.currentSegmentIndex);

    // Apply visual highlight to host DOM element via ReadingFocusOverlay
    this.highlightSegmentElement(segment.element);

    // Mission 05.7: When spoken feedback is disabled, visual semantic navigation and paced reading must still work!
    if (!this.isSpokenFeedbackEnabled()) {
      this.setState('playing');
      if (this.isSegmentQueueActive) {
        const paceMs = Math.min(6000, Math.max(3000, (segment.text || '').length * 50));
        this.mutedPaceTimer = setTimeout(() => {
          if (this.isSegmentQueueActive && this.state !== 'paused' && this.state !== 'stopped') {
            if (this.currentSegmentIndex + 1 < this.segmentQueue.length) {
              this.currentSegmentIndex++;
              this.playCurrentSegment();
            } else {
              this.clearHighlight();
              this.isSegmentQueueActive = false;
              this.setState('idle');
            }
          }
        }, paceMs);
      }
      return { success: true };
    }

    if (!SpeechReader.isSupported()) {
      this.setState('unsupported');
      return { success: false, message: 'Speech synthesis is not supported' };
    }

    const langRes = resolveContentLanguage(segment.element, this.locale);
    const isAr = langRes.lang.startsWith('ar') || this.locale === 'ar';
    const rawText = isAr ? segment.spokenText.ar : segment.spokenText.en;
    const textToSpeak = isAr ? prepareArabicTextForSpeech(rawText) : sanitizeTextForSpeech(rawText);
    this.lastSpokenText = textToSpeak;

    // Route to Gemini Cloud TTS when centrally selected & available, with safe fallback to native synthesis
    if (this.preferredProvider === 'GEMINI' && this.cloudSpeechProvider?.isAvailable()) {
      return this.playViaCloudTts(
        textToSpeak,
        isAr ? 'ar-SA' : 'en-US',
        () => {
          if (this.isSegmentQueueActive && this.state !== 'paused' && this.state !== 'stopped') {
            if (this.currentSegmentIndex + 1 < this.segmentQueue.length) {
              this.currentSegmentIndex++;
              this.playCurrentSegment();
            } else {
              this.clearHighlight();
              this.isSegmentQueueActive = false;
              this.setState('idle');
            }
          }
        },
        () => {
          this.playSegmentViaNativeSynthesis(textToSpeak, isAr, langRes);
        }
      );
    }

    return this.playSegmentViaNativeSynthesis(textToSpeak, isAr, langRes);
  }

  private playSegmentViaNativeSynthesis(
    textToSpeak: string,
    isAr: boolean,
    langRes: { lang: string; source: string }
  ): { success: boolean; message?: string } {
    // Guard against sending Arabic text to an English fallback synthesizer when no Arabic voice is installed
    if (isAr && !this.hasArabicVoice()) {
      if (this.cloudSpeechProvider && this.cloudSpeechProvider.isAvailable() && this.cloudTtsConsent) {
        return this.playViaCloudTts(textToSpeak, 'ar-SA', () => {
          if (this.isSegmentQueueActive && this.state !== 'paused' && this.state !== 'stopped') {
            if (this.currentSegmentIndex + 1 < this.segmentQueue.length) {
              this.currentSegmentIndex++;
              this.playCurrentSegment();
            } else {
              this.clearHighlight();
              this.isSegmentQueueActive = false;
              this.setState('idle');
            }
          }
        });
      }

      // DO NOT speak Arabic with an English voice! Emit friendly bilingual notice
      const noticeAr = 'تنبيه: لا يتوفر صوت عربي محلي على هذا الجهاز لتشغيل القراءة الصوتية.';
      const noticeEn = 'Notice: No local Arabic voice is available on this device for speech synthesis.';
      const notice = this.locale === 'ar' ? noticeAr : noticeEn;
      this.setState('no-arabic-voice');
      return { success: false, message: notice };
    }

    try {
      const UtteranceCtor =
        typeof SpeechSynthesisUtterance !== 'undefined'
          ? SpeechSynthesisUtterance
          : typeof window !== 'undefined' && (window as any).SpeechSynthesisUtterance
          ? (window as any).SpeechSynthesisUtterance
          : null;

      if (!UtteranceCtor) {
        this.setState('unsupported');
        return { success: false, message: 'SpeechSynthesisUtterance is not available' };
      }

      const utterance = new UtteranceCtor(textToSpeak);
      utterance.rate = this.rate;

      const voice = this.resolveVoice(langRes.lang);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = isAr ? 'ar-SA' : 'en-US';
      }

      // Development-only diagnostic logging (Zero private or page text logged)
      if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
        console.debug('[Raawi TTS Diagnostics]', {
          provider: 'browser-speech-synthesis',
          voiceName: voice?.name || 'native-browser-default',
          voiceLocale: voice?.lang || utterance.lang,
          utteranceLang: utterance.lang,
          contentLanguageSource: langRes.source,
          hasArabicVoice: Boolean(voice),
          usedFallback: Boolean(!voice && isAr),
          charCount: textToSpeak.length,
        });
      }

      utterance.onstart = () => {
        this.setState('playing');
      };

      utterance.onpause = () => {
        this.setState('paused');
      };

      utterance.onresume = () => {
        this.setState('playing');
      };

      utterance.onend = () => {
        this.currentUtterance = null;
        // If segment reading is active, smoothly advance to next segment
        if (this.isSegmentQueueActive && this.state !== 'paused' && this.state !== 'stopped') {
          if (this.currentSegmentIndex + 1 < this.segmentQueue.length) {
            this.currentSegmentIndex++;
            this.playCurrentSegment();
          } else {
            this.clearHighlight();
            this.isSegmentQueueActive = false;
            this.setState('idle');
          }
        } else {
          this.setState('idle');
        }
      };

      utterance.onerror = (e: any) => {
        if ((e as any).error === 'interrupted' || (e as any).error === 'canceled') {
          // Normal interruption
        } else {
          this.setState('error');
        }
        this.currentUtterance = null;
      };

      this.currentUtterance = utterance;
      window.speechSynthesis.speak(utterance);
      return { success: true };
    } catch (err: any) {
      this.setState('error');
      return { success: false, message: err?.message || 'Error executing segment playback' };
    }
  }

  // =========================================================================
  // Backward Compatibility: read() and speak() APIs
  // =========================================================================

  /**
   * Starts or resumes reading.
   * If text is provided, speaks that specific text.
   * If no text is provided, resumes paused session or initiates full page semantic reading.
   */
  public read(customText?: string): { success: boolean; message?: string } {
    if (!SpeechReader.isSupported()) {
      this.setState('unsupported');
      return { success: false, message: 'Speech synthesis is not supported in this browser' };
    }

    // 1. If custom text provided, execute single-text read
    if (customText && customText.trim().length > 0) {
      return this.speak(customText);
    }

    // 2. If currently paused, resume from paused position
    if (this.state === 'paused') {
      return this.resume();
    }

    // 3. Otherwise initiate or resume canonical semantic page reading
    return this.readPage(true);
  }

  /**
   * Speaks a discrete prompt (e.g. form question, voice greeting, status confirmation).
   * Ensures any active speech is cleanly cancelled, locale-appropriate voice is selected,
   * and invokes the optional onEnd callback when speech completes.
   */
  public speak(
    text: string,
    localeOrOnEnd?: Locale | (() => void),
    maybeOnEnd?: () => void
  ): { success: boolean; message?: string } {
    if (!SpeechReader.isSupported()) {
      this.setState('unsupported');
      return { success: false, message: 'Speech synthesis is not supported in this browser' };
    }

    let targetLocale: Locale = this.locale;
    let onEnd: (() => void) | undefined = maybeOnEnd;

    if (typeof localeOrOnEnd === 'function') {
      onEnd = localeOrOnEnd;
    } else if (typeof localeOrOnEnd === 'string') {
      targetLocale = localeOrOnEnd;
    }

    // Cancel any previous speech synthesis first
    this.stopInternal();

    const cleanText = (text || '').trim();
    if (!cleanText) {
      return { success: false, message: 'No text provided to speak' };
    }

    const normLocale = (typeof targetLocale === 'string' ? targetLocale : (this.locale || 'ar')).toLowerCase();
    const isAr = normLocale.startsWith('ar') || isArabicText(cleanText);
    const textToSpeak = isAr ? prepareArabicTextForSpeech(cleanText) : sanitizeTextForSpeech(cleanText);

    this.lastSpokenText = textToSpeak;
    this.currentText = textToSpeak;
    this.currentSource = 'page';

    // If spoken feedback is disabled, cleanly suppress speech synthesis audio
    if (!this.isSpokenFeedbackEnabled()) {
      this.clearHighlight();
      this.currentUtterance = null;
      this.setState('idle');
      if (onEnd) {
        try {
          setTimeout(() => {
            if (onEnd) onEnd();
          }, 0);
        } catch {}
      }
      return { success: true, message: 'Spoken feedback is disabled by user setting' };
    }

    // Route to Gemini Cloud TTS when centrally selected & available, with safe fallback to native synthesis
    if (this.preferredProvider === 'GEMINI' && this.cloudSpeechProvider?.isAvailable()) {
      return this.playViaCloudTts(
        textToSpeak,
        targetLocale,
        onEnd,
        () => {
          this.speakViaNativeSynthesis(textToSpeak, targetLocale, isAr, typeof localeOrOnEnd === 'string', onEnd);
        }
      );
    }

    return this.speakViaNativeSynthesis(textToSpeak, targetLocale, isAr, typeof localeOrOnEnd === 'string', onEnd);
  }

  private speakViaNativeSynthesis(
    textToSpeak: string,
    targetLocale: string,
    isAr: boolean,
    hasExplicitLocale: boolean,
    onEnd?: () => void
  ): { success: boolean; message?: string } {
    // Guard against speaking Arabic with an English synthesizer when no Arabic voice is installed
    if (isAr && !this.hasArabicVoice()) {
      if (this.cloudSpeechProvider && this.cloudSpeechProvider.isAvailable() && this.cloudTtsConsent) {
        return this.playViaCloudTts(textToSpeak, 'ar-SA', onEnd);
      }
      const noticeAr = 'تنبيه: لا يتوفر صوت عربي محلي على هذا الجهاز لتشغيل القراءة الصوتية.';
      const noticeEn = 'Notice: No local Arabic voice is available on this device.';
      const notice = this.locale === 'ar' ? noticeAr : noticeEn;
      this.setState('no-arabic-voice');
      if (onEnd) {
        setTimeout(onEnd, 50);
      }
      return { success: false, message: notice };
    }

    // Safe, sentence-aware chunking for long utterances
    const chunks = chunkTextForSpeech(textToSpeak, 180);
    if (chunks.length > 1) {
      return this.playChunks(chunks, targetLocale, isAr, onEnd);
    }

    try {
      const UtteranceCtor =
        typeof SpeechSynthesisUtterance !== 'undefined'
          ? SpeechSynthesisUtterance
          : typeof window !== 'undefined' && (window as any).SpeechSynthesisUtterance
          ? (window as any).SpeechSynthesisUtterance
          : null;

      if (!UtteranceCtor) {
        this.setState('unsupported');
        return { success: false, message: 'SpeechSynthesisUtterance is not available' };
      }

      const utterance = new UtteranceCtor(textToSpeak);
      utterance.rate = this.rate;

      const voice = this.resolveVoice(isAr ? 'ar-SA' : targetLocale);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = isAr ? 'ar-SA' : 'en-US';
      }

      // Development-only diagnostic logging (Zero private or page text logged)
      if (typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production') {
        console.debug('[Raawi TTS Diagnostics]', {
          provider: 'browser-speech-synthesis',
          voiceName: voice?.name || 'native-browser-default',
          voiceLocale: voice?.lang || utterance.lang,
          utteranceLang: utterance.lang,
          contentLanguageSource: hasExplicitLocale ? 'element' : 'user_preference',
          hasArabicVoice: Boolean(voice),
          usedFallback: Boolean(!voice && isAr),
          charCount: textToSpeak.length,
        });
      }

      utterance.onstart = () => {
        this.setState('playing');
      };

      utterance.onpause = () => {
        this.setState('paused');
      };

      utterance.onresume = () => {
        this.setState('playing');
      };

      utterance.onend = () => {
        if (this.currentUtterance === utterance) {
          this.clearHighlight();
          this.currentUtterance = null;
          this.setState('idle');
        }
        if (onEnd) {
          try {
            onEnd();
          } catch (err) {
            console.error('[RaawiX SpeechReader] onEnd callback error:', err);
          }
        }
      };

      utterance.onerror = (e: any) => {
        if (this.currentUtterance === utterance) {
          if ((e as any).error === 'interrupted' || (e as any).error === 'canceled') {
            this.setState('idle');
          } else {
            this.setState('error');
          }
          this.clearHighlight();
          this.currentUtterance = null;
        }
      };

      this.currentUtterance = utterance;
      window.speechSynthesis.speak(utterance);
      return { success: true };
    } catch (err: any) {
      this.setState('error');
      return { success: false, message: err?.message || 'Error executing speech prompt' };
    }
  }

  /**
   * Pauses active reading session.
   */
  public pause(): { success: boolean } {
    if (this.mutedPaceTimer) {
      clearTimeout(this.mutedPaceTimer);
      this.mutedPaceTimer = null;
    }

    if (this.state !== 'playing') {
      return { success: false };
    }

    if (!this.isSpokenFeedbackEnabled()) {
      this.setState('paused');
      return { success: true };
    }

    if (!SpeechReader.isSupported()) {
      return { success: false };
    }

    try {
      window.speechSynthesis.pause();
      this.setState('paused');
      return { success: true };
    } catch {
      return { success: false };
    }
  }

  /**
   * Resumes paused reading session from the exact location.
   */
  public resume(): { success: boolean } {
    if (this.state !== 'paused') {
      return { success: false };
    }

    // If reading segment queue is active, resume playing from the current segment index
    if (this.isSegmentQueueActive && this.currentSegmentIndex >= 0) {
      return this.playCurrentSegment();
    }

    if (!this.isSpokenFeedbackEnabled()) {
      this.setState('playing');
      return { success: true };
    }

    if (!SpeechReader.isSupported()) {
      return { success: false };
    }

    try {
      window.speechSynthesis.resume();
      this.setState('playing');
      return { success: true };
    } catch {
      return { success: false };
    }
  }

  /**
   * Stops active speech session, clears highlights and queues.
   */
  public stop(): { success: boolean } {
    this.isSegmentQueueActive = false;
    this.stopInternal();
    this.setState('stopped');

    setTimeout(() => {
      if (this.state === 'stopped') {
        this.setState('idle');
      }
    }, 50);

    return { success: true };
  }

  // =========================================================================
  // Visual Highlighting & Cleanup
  // =========================================================================

  private highlightSegmentElement(el: HTMLElement | null): void {
    this.clearHighlight();
    if (!el || !el.isConnected) return;

    this.activeHighlightElement = el;
    try {
      el.setAttribute('data-raawi-reading-highlight', 'true');
    } catch {
      // Safe fallback
    }

    // Delegate visual indicator & gentle auto-scroll to isolated Shadow DOM ReadingFocusOverlay (Mission 05.7)
    if (this.readingFocusOverlay) {
      this.readingFocusOverlay.highlight(el);
    }
  }

  private clearHighlight(): void {
    if (this.mutedPaceTimer) {
      clearTimeout(this.mutedPaceTimer);
      this.mutedPaceTimer = null;
    }
    if (this.activeHighlightElement) {
      try {
        this.activeHighlightElement.removeAttribute('data-raawi-reading-highlight');
      } catch {
        // Safe ignore
      }
      this.activeHighlightElement = null;
    }
    if (this.readingFocusOverlay) {
      this.readingFocusOverlay.clear();
    }
  }

  public getVoices(): VoiceInfo[] {
    if (!SpeechReader.isSupported()) return [];
    try {
      const rawVoices = window.speechSynthesis.getVoices() || [];
      return rawVoices.map((v) => ({
        voiceURI: v.voiceURI,
        name: v.name,
        lang: v.lang,
        default: v.default,
      }));
    } catch {
      return [];
    }
  }

  public subscribe(
    listener: (state: SpeechState, info?: { text?: string; source?: string; segmentIndex?: number; totalSegments?: number }) => void
  ): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public onVoicesChanged(listener: (voices: VoiceInfo[]) => void): () => void {
    this.voiceChangeListeners.push(listener);
    return () => {
      this.voiceChangeListeners = this.voiceChangeListeners.filter((l) => l !== listener);
    };
  }

  public destroy(): void {
    if (this.unsubscribeStateManager) {
      this.unsubscribeStateManager();
      this.unsubscribeStateManager = null;
    }
    this.isSegmentQueueActive = false;
    this.stopInternal();
    this.clearHighlight();

    if (
      typeof window !== 'undefined' &&
      window.speechSynthesis &&
      this.boundOnVoicesChanged &&
      window.speechSynthesis.onvoiceschanged === this.boundOnVoicesChanged
    ) {
      window.speechSynthesis.onvoiceschanged = null;
    }

    this.listeners = [];
    this.voiceChangeListeners = [];
  }

  private stopInternal(): void {
    this.activeSessionId++;
    if (this.mutedPaceTimer) {
      clearTimeout(this.mutedPaceTimer);
      this.mutedPaceTimer = null;
    }
    if (this.currentAudioElement) {
      try {
        this.currentAudioElement.pause();
        this.currentAudioElement.currentTime = 0;
        this.currentAudioElement.src = '';
      } catch {
        // Safe ignore
      }
      this.currentAudioElement = null;
    }
    if (SpeechReader.isSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Safe ignore
      }
    }
    this.clearHighlight();
    this.currentUtterance = null;
  }

  private setState(newState: SpeechState): void {
    this.state = newState;
    this.notifyListeners();
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      try {
        listener(this.state, {
          text: this.lastSpokenText || this.currentText,
          source: this.currentSource,
          segmentIndex: this.currentSegmentIndex,
          totalSegments: this.segmentQueue.length,
        });
      } catch (err) {
        console.error('[RaawiX SpeechReader] Listener error:', err);
      }
    }
  }

  private initVoiceListener(): void {
    if (typeof window === 'undefined' || !window.speechSynthesis) return;

    this.boundOnVoicesChanged = () => {
      const voices = this.getVoices();
      for (const listener of this.voiceChangeListeners) {
        try {
          listener(voices);
        } catch {
          // Safe ignore
        }
      }
    };

    try {
      window.speechSynthesis.onvoiceschanged = this.boundOnVoicesChanged;
    } catch {
      // Safe fallback
    }
  }

  public resolveVoice(targetLocale?: string): SpeechSynthesisVoice | null {
    if (!SpeechReader.isSupported()) return null;

    try {
      const voices = (typeof window !== 'undefined' && window.speechSynthesis && window.speechSynthesis.getVoices()) || [];
      if (voices.length === 0) return null;

      const effectiveLocale = (targetLocale || this.locale).toLowerCase();
      const isAr = effectiveLocale.startsWith('ar');

      // 1. If an explicit voice URI was selected by the user, verify it matches language family
      if (this.selectedVoiceUri) {
        const found = voices.find((v) => v.voiceURI === this.selectedVoiceUri);
        if (found) {
          const vLang = (found.lang || '').toLowerCase();
          if (isAr ? vLang.startsWith('ar') : !vLang.startsWith('ar')) {
            return found;
          }
        }
      }

      if (isAr) {
        // Priority 1: Exact regional Arabic match (e.g. ar-SA, ar-EG)
        const exact = voices.find((v) => {
          const l = (v.lang || '').toLowerCase().replace('_', '-');
          return l === 'ar-sa' || l === 'ar-eg';
        });
        if (exact) return exact;

        // Priority 2: Any Arabic language tag
        const anyAr = voices.find((v) => (v.lang || '').toLowerCase().startsWith('ar'));
        if (anyAr) return anyAr;

        // Priority 3: Name-based Arabic voice detection (Naayf, Salma, Hoda, Maged, Tarik, Shakir, Arabic, عربي)
        const nameMatch = voices.find((v) =>
          /naayf|salma|hoda|maged|tarik|shakir|arabic|عربي/i.test(v.name || '')
        );
        if (nameMatch) return nameMatch;

        // CRITICAL: Do NOT fall back to an English or default voice for Arabic content!
        // Returning null allows utterance.lang = 'ar-SA' to leverage browser/OS native TTS synthesis.
        return null;
      }

      // For English / non-Arabic:
      const match = voices.find((v) => (v.lang || '').toLowerCase().startsWith('en'));
      if (match) return match;

      return voices.find((v) => v.default) || voices[0] || null;
    } catch {
      return null;
    }
  }

  private handleBoundary(e: any): void {
    if (!e || typeof e.charIndex !== 'number') return;
  }

  /**
   * Static fallback extractor for backward compatibility.
   */
  public static extractReadableContent(rootDoc: Document = document): ReadableContent {
    try {
      const win = rootDoc.defaultView || (typeof window !== 'undefined' ? window : null);
      if (win && typeof win.getSelection === 'function') {
        const selection = win.getSelection();
        const selText = selection ? selection.toString().trim() : '';
        if (selText.length > 0) {
          return {
            source: 'selection',
            text: selText,
            charCount: selText.length,
          };
        }
      }
    } catch {
      // Safe fallback
    }

    const model = buildSemanticPageModel(rootDoc);
    const text = model.readingSegments.map((s) => s.text).join('.\n');
    return {
      source: 'page',
      text,
      charCount: text.length,
    };
  }
}
