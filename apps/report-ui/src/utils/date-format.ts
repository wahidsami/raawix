/**
 * Safe, locale-aware date & time formatting utilities for Raawi X Dashboard.
 * Never returns "Invalid Date", "NaN", or malformed strings.
 */

export type SupportedLocale = 'en' | 'ar';

function toValidDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date;
}

function getIntlLocale(locale: SupportedLocale): string {
  return locale === 'ar' ? 'ar-SA' : 'en-US';
}

export function formatDateTime(
  value: string | number | Date | null | undefined,
  locale: SupportedLocale,
  fallback?: string
): string {
  const date = toValidDate(value);
  if (!date) {
    return fallback ?? (locale === 'ar' ? 'وقت البدء غير متاح' : 'Start time unavailable');
  }

  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatDate(
  value: string | number | Date | null | undefined,
  locale: SupportedLocale,
  fallback?: string
): string {
  const date = toValidDate(value);
  if (!date) {
    return fallback ?? (locale === 'ar' ? 'التاريخ غير متاح' : 'Date unavailable');
  }

  return new Intl.DateTimeFormat(getIntlLocale(locale), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(date);
}
