/**
 * Raawi X Accessibility Widget - Main Package Entry Point
 */

import { RaawiAccessibilityWidget, registerRaawiWidget } from './core/shadow-container';
import { StateManager } from './core/state';
import { I18nManager, translations } from './core/i18n';
import { DisplayManager } from './core/display-manager';
import { MapApiClient, evaluateMatchConfidence, type MatchConfidenceLevel, type MatchConfidenceEvaluation } from './core/api-client';
import { DomRemediator } from './core/dom-remediator';
import {
  PageTracker,
  type PageTrackerOptions,
  getHistoryRegistry,
  resetHistoryRegistryForTests,
  type RaawiHistoryRegistry,
} from './core/page-tracker';
import {
  computeSha256,
  computeLivePageFingerprint,
  evaluateFreshness,
  type FreshnessEvaluation,
  type FreshnessStatus,
} from './core/freshness-engine';
import { LandmarkNavigator, type NavigationResult, type LandmarkNavigatorOptions } from './core/landmark-navigator';
import { HeadingsNavigator, type HeadingItem, type NavigationOptions as HeadingNavigationOptions } from './core/headings-navigator';
import { SpeechReader, type SpeechState, type VoiceInfo, type ReadableContent, type SpeechReaderOptions } from './core/speech-reader';
import { LiveAnnouncerComponent } from './components/live-announcer';
import { GuidedFormAssistant, type DiscoveredFormField } from './components/guided-form-assistant';
import { computeAccessibleName, computeAccessibleDescription, type AccNameResult } from './core/accessible-name';
import {
  buildSemanticPageModel,
  isWidgetElement,
  type SemanticPageModel,
  type SemanticNode,
  type SemanticReadingSegment,
  type ProvenanceType,
  type ConfidenceLevel,
} from './core/semantic-page-model';
import { NavigationCoordinator, type ThreeCursorState } from './core/navigation-coordinator';
import { ReaderModeManager, type NavigationMode } from './core/reader-mode';
import { DropdownNavigator } from './core/dropdown-navigator';
import { SemanticDomObserver } from './core/dom-observer';
import { ConversationalEngine, type ConversationalIntent, type ConversationTurnResult } from './core/conversational-engine';
import { SafeActionDispatcher, type SafeActionType, type SafeActionResult } from './core/conversational-actions';
import { TelemetryDispatcher, type TelemetryPayload, type TelemetryDispatcherOptions } from './core/telemetry';
import type {
  Locale,
  WidgetSettings,
  WidgetContext,
  AssistiveMap,
  PagePackageResponse,
  MapFetchStatus,
  PageFingerprint,
  LandmarkItem,
  FormStepInfo,
  FormFieldInfo,
  ImageDescription,
  LabelOverride,
} from './core/types';

export {
  RaawiAccessibilityWidget,
  registerRaawiWidget,
  StateManager,
  I18nManager,
  translations,
  DisplayManager,
  MapApiClient,
  evaluateMatchConfidence,
  DomRemediator,
  PageTracker,
  getHistoryRegistry,
  resetHistoryRegistryForTests,
  LandmarkNavigator,
  HeadingsNavigator,
  SpeechReader,
  GuidedFormAssistant,
  computeSha256,
  computeLivePageFingerprint,
  evaluateFreshness,
  LiveAnnouncerComponent,
  computeAccessibleName,
  computeAccessibleDescription,
  buildSemanticPageModel,
  isWidgetElement,
  NavigationCoordinator,
  ReaderModeManager,
  DropdownNavigator,
  SemanticDomObserver,
  ConversationalEngine,
  SafeActionDispatcher,
  TelemetryDispatcher,
};

export type {
  TelemetryPayload,
  TelemetryDispatcherOptions,
  Locale,
  WidgetSettings,
  WidgetContext,
  AssistiveMap,
  PagePackageResponse,
  MapFetchStatus,
  MatchConfidenceLevel,
  MatchConfidenceEvaluation,
  PageFingerprint,
  LandmarkItem,
  FormStepInfo,
  FormFieldInfo,
  FreshnessEvaluation,
  FreshnessStatus,
  PageTrackerOptions,
  RaawiHistoryRegistry,
  NavigationResult,
  LandmarkNavigatorOptions,
  HeadingItem,
  HeadingNavigationOptions,
  SpeechState,
  VoiceInfo,
  ReadableContent,
  SpeechReaderOptions,
  ImageDescription,
  LabelOverride,
  DiscoveredFormField,
  AccNameResult,
  SemanticPageModel,
  SemanticNode,
  SemanticReadingSegment,
  ProvenanceType,
  ConfidenceLevel,
  ThreeCursorState,
  NavigationMode,
};

/**
 * Global Bootstrap and Initialization Manager
 */
export class AccessibilityWidget {
  private static instance: RaawiAccessibilityWidget | null = null;

  public static init(): RaawiAccessibilityWidget {
    if (typeof document === 'undefined') {
      return null as any;
    }

    // Check if custom element already mounted in document
    let existing = document.querySelector<RaawiAccessibilityWidget>(RaawiAccessibilityWidget.TAG_NAME);
    if (!existing) {
      existing = document.createElement(RaawiAccessibilityWidget.TAG_NAME) as RaawiAccessibilityWidget;
      document.body.appendChild(existing);
    }

    AccessibilityWidget.instance = existing;

    // Attach to window for legacy embed compatibility
    if (typeof window !== 'undefined') {
      (window as any).raawiAccessibilityWidget = existing;
      (window as any).RaawiXAccessibility = AccessibilityWidget;
      (window as any).AccessibilityWidget = AccessibilityWidget;
    }

    return existing;
  }

  public static getInstance(): RaawiAccessibilityWidget | null {
    return AccessibilityWidget.instance;
  }

  public static destroy(): void {
    if (AccessibilityWidget.instance) {
      AccessibilityWidget.instance.remove();
      AccessibilityWidget.instance = null;
    } else if (typeof document !== 'undefined') {
      const el = document.querySelector<RaawiAccessibilityWidget>(RaawiAccessibilityWidget.TAG_NAME);
      if (el) {
        el.remove();
      }
    }
  }
}

// Auto-initialize when script loads in browser
if (typeof window !== 'undefined') {
  const runInit = () => {
    if (!document.querySelector(RaawiAccessibilityWidget.TAG_NAME)) {
      AccessibilityWidget.init();
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runInit);
  } else {
    runInit();
  }
}

export default AccessibilityWidget;
