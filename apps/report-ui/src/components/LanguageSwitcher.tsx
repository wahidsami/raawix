import { useLanguage } from '../hooks/useLanguage';

export default function LanguageSwitcher() {
  const { language, changeLanguage, isRTL } = useLanguage();

  return (
    <div className="flex items-center gap-1 border border-border rounded-md overflow-hidden">
      <button
        type="button"
        onClick={() => changeLanguage('en')}
        className={`px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${language === 'en'
          ? 'bg-emerald-700 text-white'
          : 'bg-transparent text-muted-foreground hover:bg-muted'
          }`}
        aria-label={isRTL ? 'EN — التبديل إلى الإنجليزية' : 'EN — Switch to English'}
        aria-pressed={language === 'en'}
      >
        EN
      </button>
      <div className="w-px bg-border" />
      <button
        type="button"
        onClick={() => changeLanguage('ar')}
        className={`px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 ${language === 'ar'
          ? 'bg-emerald-700 text-white'
          : 'bg-transparent text-muted-foreground hover:bg-muted'
          }`}
        aria-label={isRTL ? 'العربية — التبديل إلى العربية' : 'العربية — Switch to Arabic'}
        aria-pressed={language === 'ar'}
      >
        العربية
      </button>
    </div>
  );
}

