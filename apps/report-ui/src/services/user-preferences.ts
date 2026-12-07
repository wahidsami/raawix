export const ALLOWED_PROGRESS_INTERVALS = [2, 5, 10, 15] as const;
export type ProgressIntervalMinutes = (typeof ALLOWED_PROGRESS_INTERVALS)[number];
export type AnnouncementDetail = 'concise' | 'detailed';
export type SpokenFeedbackLanguage = 'auto' | 'en' | 'ar';

export interface SpokenFeedbackPreferences {
  enabled: boolean;
  events: {
    start: boolean;
    progress: boolean;
    complete: boolean;
    errors: boolean;
    export: boolean;
  };
  progressIntervalMinutes: ProgressIntervalMinutes;
  detail: AnnouncementDetail;
  language: SpokenFeedbackLanguage;
  rate: number;
}

export interface UserPreferences {
  spokenFeedback: SpokenFeedbackPreferences;
}

export const DEFAULT_SPOKEN_FEEDBACK_PREFERENCES: SpokenFeedbackPreferences = {
  enabled: false,
  events: {
    start: true,
    progress: true,
    complete: true,
    errors: true,
    export: true,
  },
  progressIntervalMinutes: 5,
  detail: 'detailed',
  language: 'auto',
  rate: 1.0,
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

  const interval =
    typeof sf.progressIntervalMinutes === 'number' &&
    (ALLOWED_PROGRESS_INTERVALS as readonly number[]).includes(sf.progressIntervalMinutes)
      ? (sf.progressIntervalMinutes as ProgressIntervalMinutes)
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.progressIntervalMinutes;

  const rate =
    typeof sf.rate === 'number' && Number.isFinite(sf.rate) && sf.rate >= 0.75 && sf.rate <= 1.5
      ? Math.round(sf.rate * 100) / 100
      : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.rate;

  return {
    spokenFeedback: {
      enabled: typeof sf.enabled === 'boolean' ? sf.enabled : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.enabled,
      events: {
        start: typeof ev.start === 'boolean' ? ev.start : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.start,
        progress: typeof ev.progress === 'boolean' ? ev.progress : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.progress,
        complete: typeof ev.complete === 'boolean' ? ev.complete : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.complete,
        errors: typeof ev.errors === 'boolean' ? ev.errors : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.errors,
        export: typeof ev.export === 'boolean' ? ev.export : DEFAULT_SPOKEN_FEEDBACK_PREFERENCES.events.export,
      },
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
