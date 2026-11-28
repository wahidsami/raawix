/**
 * Dynamic DOM Mutation Observer for Raawi X Widget (Mission 03)
 * 
 * Provides efficient, debounced tracking of dynamic DOM mutations:
 * - Single Page Application route and view transitions
 * - Accordion, dialog, and modal expand/collapse mutations
 * - Dynamic form error insertions and field validation updates
 * - Content loaded after initial page rendering
 * 
 * Guarantees:
 * - Strictly ignores mutations occurring inside Raawi widget elements
 * - Debounces rapid mutations (150ms window) to avoid performance degradation
 * - Resilient cursor safety: never throws or crashes if an active element is destroyed
 */

import { buildSemanticPageModel, isWidgetElement } from './semantic-page-model';
import type { SpeechReader } from './speech-reader';
import type { AssistiveMap } from './types';
import type { ConversationalEngine } from './conversational-engine';

export class SemanticDomObserver {
  private observer: MutationObserver | null = null;
  private speechReader: SpeechReader;
  private assistiveMap?: AssistiveMap | null;
  private conversationalEngine?: ConversationalEngine | null;
  private debounceTimer: any = null;
  private isObserving: boolean = false;
  private lastObservedAt: number = 0;

  constructor(speechReader: SpeechReader, assistiveMap?: AssistiveMap | null) {
    this.speechReader = speechReader;
    this.assistiveMap = assistiveMap;
  }

  public setAssistiveMap(map?: AssistiveMap | null): void {
    this.assistiveMap = map;
    this.scheduleRebuild();
  }

  public setConversationalEngine(engine?: ConversationalEngine | null): void {
    this.conversationalEngine = engine;
  }

  public start(targetNode: Node = typeof document !== 'undefined' ? document.body : (null as any)): void {
    if (this.isObserving || !targetNode || typeof MutationObserver === 'undefined') {
      return;
    }

    this.observer = new MutationObserver((mutations) => {
      // Filter out widget-internal mutations
      let hasMeaningfulHostMutation = false;
      for (const m of mutations) {
        const target = m.target as HTMLElement;
        if (target && isWidgetElement(target)) continue;
        hasMeaningfulHostMutation = true;
        break;
      }

      if (hasMeaningfulHostMutation) {
        this.scheduleRebuild();
      }
    });

    try {
      this.observer.observe(targetNode, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-hidden', 'hidden', 'aria-expanded', 'aria-invalid', 'disabled', 'required', 'class', 'aria-selected', 'aria-checked'],
      });
      this.isObserving = true;
    } catch (err) {
      console.warn('[RaawiX SemanticDomObserver] Failed to attach MutationObserver:', err);
    }
  }

  public stop(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }

    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    this.isObserving = false;
  }

  public triggerImmediateRebuild(): void {
    if (typeof document === 'undefined') return;
    const newModel = buildSemanticPageModel(document, this.assistiveMap);
    this.speechReader.setSemanticModel(newModel);
    if (this.conversationalEngine) {
      this.conversationalEngine.setSemanticModel(newModel);
    }
    this.lastObservedAt = Date.now();
  }

  private scheduleRebuild(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.triggerImmediateRebuild();
      this.debounceTimer = null;
    }, 150);
  }
}
