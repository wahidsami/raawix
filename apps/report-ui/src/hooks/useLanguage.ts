import { useTranslation } from 'react-i18next';
import { useEffect } from 'react';

/**
 * Determine whether a language tag represents Arabic (e.g. 'ar', 'ar-SA', 'ar_EG').
 */
export function isArabicLocale(lang?: string | null): boolean {
  if (!lang) return false;
  const normalized = lang.trim().toLowerCase().replace(/_/g, '-');
  return normalized === 'ar' || normalized.startsWith('ar-');
}

/**
 * Custom hook for language management with RTL support
 */
export function useLanguage() {
  const { i18n } = useTranslation();
  const activeLanguage = i18n.resolvedLanguage || i18n.language || 'en';
  const isRTL = isArabicLocale(activeLanguage);
  const language: 'en' | 'ar' = isRTL ? 'ar' : 'en';

  useEffect(() => {
    const direction = isRTL ? 'rtl' : 'ltr';
    document.documentElement.dir = direction;
    document.documentElement.lang = activeLanguage || language;

    if (direction === 'rtl') {
      document.documentElement.classList.add('rtl');
      document.documentElement.classList.remove('ltr');
    } else {
      document.documentElement.classList.add('ltr');
      document.documentElement.classList.remove('rtl');
    }
  }, [activeLanguage, isRTL, language]);

  const changeLanguage = async (lang: 'en' | 'ar') => {
    await i18n.changeLanguage(lang);
    localStorage.setItem('raawix_lang', lang);
  };

  return {
    language,
    rawLanguage: activeLanguage,
    changeLanguage,
    isRTL,
  };
}

