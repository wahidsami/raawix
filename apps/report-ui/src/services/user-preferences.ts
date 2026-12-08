export const ALLOWED_PROGRESS_INTERVALS = [2, 5, 10, 15] as const;
export type ProgressIntervalMinutes = (typeof ALLOWED_PROGRESS_INTERVALS)[number];
export type AnnouncementDetail = 'concise' | 'detailed';
export type SpokenFeedbackLanguage = 'auto' | 'en' | 'ar';
export type VoiceDeliveryMode = 'native' | 'full_guidance' | 'operational_only';

export interface VoiceGuidanceOptionsPreferences {
  pageEntry: boolean;
  focusedControls: boolean;
  controlState: boolean;
  formErrors: boolean;
  actionOutcomes: boolean;
  tableContext: boolean;
}

export interface SpokenFeedbackPreferences {
  enabled: boolean;
  deliveryMode: VoiceDeliveryMode;
  events: {
    start: boolean;
    progress: boolean;
    complete: boolean;
    errors: boolean;
    export: boolean;
  };
  guidance: VoiceGuidanceOptionsPreferences;
  progressIntervalMinutes: ProgressIntervalMinutes;
  detail: AnnouncementDetail;
  language: SpokenFeedbackLanguage;
  rate: number;
}

export type VoiceAssistantLanguage = 'auto' | 'en' | 'ar';
export interface VoiceAssistantPreferences {
  enabled: boolean;
  language: VoiceAssistantLanguage;
  pushToTalkCode: string;
}

export interface UserPreferences {
  accessibilityModeEnabled: boolean;
  spokenFeedback: SpokenFeedbackPreferences;
  voiceAssistant?: VoiceAssistantPreferences;
}

export const DEFAULT_VOICE_GUIDANCE_OPTIONS: VoiceGuidanceOptionsPreferences = {
  pageEntry: true,
  focusedControls: true,
  controlState: true,
  formErrors: true,
  actionOutcomes: true,
  tableContext: true,
};

export const DEFAULT_SPOKEN_FEEDBACK_PREFERENCES: SpokenFeedbackPreferences = {
  enabled: false,
  deliveryMode: 'native',
  events: {
    start: true,
    progress: true,
    complete: true,
    errors: true,
    export: true,
  },
  guidance: { ...DEFAULT_VOICE_GUIDANCE_OPTIONS },
  progressIntervalMinutes: 5,
  detail: 'detailed',
  language: 'auto',
  rate: 1.0,
};

export const DEFAULT_VOICE_ASSISTANT_PREFERENCES: VoiceAssistantPreferences = {
  enabled: false,
  language: 'auto',
  pushToTalkCode: 'F8',
};

let cachedUserPreferences: UserPreferences | null = null;

export function getCachedUserPreferences(): UserPreferences | null {
  return cachedUserPreferences;
}

export function setCachedUserPreferences(prefs: UserPreferences): void {
  cachedUserPreferences = prefs;
}

export function clearUserPreferencesCache(): void {
  cachedUserPreferences = null;
}

export function normalizeClientPreferences(raw: unknown): UserPreferences {
  const root = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const sf =
    root.spokenFeedback && typeof root.spokenFeedback === 'object' && !Array.isArray(root.spokenFeedback)
      ? (root.spokenFeedback as Record<string, unknown>)
      : {};
  const ev =
    sf.events && typeof sf.events === 'object' && !Array.isArray(sf.events)
      ? (sf.events as Record<string, unknown>)
      : {};
  const gd =
    sf.guidance && typeof sf.guidance === 'object' && !Array.isArray(sf.guidance)
      ? (sf.guidance as Record<string, unknown>)
      : {};
  const va =
    root.voiceAssistant && typeof root.voiceAssistant === 'object' && !Array.isArray(root.voiceAssistant)
      ? (root.voiceAssistant as Record<string, unknown>)
      : {};

  const interval =
    typeof sf.progressIntervalMinutes === 'number' &&
    (ALLOWED_PROGRESS_INTERVALS as readonly number[]).includes(sf.progressIntervalMinutes)
      ? (sf.progressIntervalMinutes as ProgressIntervalMinutes)
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.progressIntervalMinutes;

  const rate =
    typeof sf.rate === 'number' && Number.isFinite(sf.rate) && sf.rate >= 0.75 && sf.rate <= 1.5
      ? Math.round(sf.rate * 100) / 100
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.rate;

  const enabled = typeof sf.enabled === 'boolean' ? sf.enabled : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.enabled;
  const guidance: VoiceGuidanceOptionsPreferences = {
    pageEntry: typeof gd.pageEntry === 'boolean' ? gd.pageEntry : DEFAULT_VOICE_GUIDANCE_OPTIONS.pageEntry,
    focusedControls:
      typeof gd.focusedControls === 'boolean' ? gd.focusedControls : DEFAULT_VOICE_GUIDANCE_OPTIONS.focusedControls,
    controlState: typeof gd.controlState === 'boolean' ? gd.controlState : DEFAULT_VOICE_GUIDANCE_OPTIONS.controlState,
    formErrors: typeof gd.formErrors === 'boolean' ? gd.formErrors : DEFAULT_VOICE_GUIDANCE_OPTIONS.formErrors,
    actionOutcomes:
      typeof gd.actionOutcomes === 'boolean' ? gd.actionOutcomes : DEFAULT_VOICE_GUIDANCE_OPTIONS.actionOutcomes,
    tableContext: typeof gd.tableContext === 'boolean' ? gd.tableContext : DEFAULT_VOICE_GUIDANCE_OPTIONS.tableContext,
  };

  let deliveryMode: VoiceDeliveryMode;
  if (sf.deliveryMode === 'native' || sf.deliveryMode === 'full_guidance' || sf.deliveryMode === 'operational_only') {
    deliveryMode = sf.deliveryMode;
  } else {
    deliveryMode = !enabled ? 'native' : guidance.focusedControls ? 'full_guidance' : 'operational_only';
  }

  return {
    accessibilityModeEnabled: root.accessibilityModeEnabled === true,
    voiceAssistant: {
      enabled: typeof va.enabled === 'boolean' ? va.enabled : DEFAULT_VOICE_ASSISTANT_PREFERENCES.enabled,
      language:
        va.language === 'en' || va.language === 'ar' || va.language === 'auto'
          ? va.language
          : DEFAULT_VOICE_ASSISTANT_PREFERENCES.language,
      pushToTalkCode:
        typeof va.pushToTalkCode === 'string' && /^(F[6-9]|F1[0-2]|Key[VNRM])$/.test(va.pushToTalkCode)
          ? va.pushToTalkCode
          : DEFAULT_VOICE_ASSISTANT_PREFERENCES.pushToTalkCode,
    },
    spokenFeedback: {
      enabled,
      deliveryMode,
      events: {
        start: typeof ev.start === 'boolean' ? ev.start : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.start,
        progress: typeof ev.progress === 'boolean' ? ev.progress : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.progress,
        complete: typeof ev.complete === 'boolean' ? ev.complete : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.complete,
        errors: typeof ev.errors === 'boolean' ? ev.errors : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.errors,
        export: typeof ev.export === 'boolean' ? ev.export : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.export,
      },
      guidance,
      progressIntervalMinutes: interval,
      detail: sf.detail === 'concise' || sf.detail === 'detailed' ? sf.detail : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.detail,
      language:
        sf.language === 'auto' || sf.language === 'en' || sf.language === 'ar'
          ? sf.language
          : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.language,
      rate,
    },
  };
}
