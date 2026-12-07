import { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../hooks/useAuth';
import ThemeToggle from '../ThemeToggle';

interface LoginFormProps {
  onSuccess?: () => void;
}

export default function LoginForm({ onSuccess }: LoginFormProps) {
  const { t, i18n } = useTranslation();
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (searchParams.get('reset') === 'success') {
      setResetSuccess(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (error) {
      errorRef.current?.focus();
    }
  }, [error]);

  const toggleLanguage = () => {
    const nextLang = i18n.language === 'ar' ? 'en' : 'ar';
    i18n.changeLanguage(nextLang);
    document.documentElement.lang = nextLang;
    document.documentElement.dir = nextLang === 'ar' ? 'rtl' : 'ltr';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password.trim()) {
      setError(t('auth.invalidCredentials'));
      return;
    }

    setLoading(true);

    try {
      await signIn(email, password);
      // Navigate to dashboard after successful login
      navigate('/', { replace: true });
      onSuccess?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('auth.loginError'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center bg-background p-4">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:start-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md focus:outline-none focus:ring-2 focus:ring-ring"
      >
        {t('common.skipToContent')}
      </a>
      <div className="absolute end-4 top-4 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleLanguage}
          aria-label={`${i18n.language === 'ar' ? t('common.english') : t('common.arabic')} — ${t('common.selectLanguage')}`}
          className="px-3 py-1.5 text-sm font-medium rounded-md border border-input bg-card hover:bg-accent focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {i18n.language === 'ar' ? t('common.english') : t('common.arabic')}
        </button>
        <ThemeToggle />
      </div>
      <main id="main-content" tabIndex={-1} className="w-full max-w-md focus:outline-none">
        <div className="bg-card border border-border rounded-lg shadow-md p-8">
          <div className="flex flex-col items-center mb-6">
            <img
              src="/dashboardlogo.svg"
              alt={t('auth.logoAlt')}
              className="h-16 w-auto mb-4"
            />
            <h1 className="text-2xl font-bold text-center mb-2">{t('dashboard.title')}</h1>
            <p className="text-muted-foreground text-center">{t('dashboard.subtitle')}</p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {resetSuccess && (
              <div
                role="status"
                aria-live="polite"
                className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-200 border border-emerald-500/20 p-3 rounded-md text-sm"
              >
                {t('auth.resetSuccessMessage')}
              </div>
            )}
            {error && (
              <div
                ref={errorRef}
                id="login-error"
                role="alert"
                aria-live="assertive"
                tabIndex={-1}
                className="bg-destructive/10 border border-destructive/30 text-red-700 dark:text-red-300 p-3 rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-destructive"
              >
                {error}
              </div>
            )}

            <div>
              <label htmlFor="email" className="block text-sm font-medium mb-1">
                {t('auth.email')}
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                aria-invalid={!!error}
                aria-describedby={error ? 'login-error' : undefined}
                className="w-full px-3 py-2 border border-input rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                autoComplete="email"
                placeholder="admin@local"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium mb-1">
                {t('auth.password')}
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-invalid={!!error}
                aria-describedby={error ? 'login-error' : undefined}
                className="w-full px-3 py-2 border border-input rounded-md bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                autoComplete="current-password"
                placeholder="admin123"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-primary text-primary-foreground py-2 px-4 rounded-md font-medium hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {loading ? t('common.loading') : t('auth.signIn')}
            </button>
            <p className="text-center mt-3 text-sm text-muted-foreground">
              <Link to="/forgot-password" className="text-primary hover:underline">
                {t('auth.forgotPassword')}
              </Link>
            </p>
            <div className="pt-3 border-t border-border text-center">
              <Link to="/assess" className="text-xs text-muted-foreground hover:text-primary underline underline-offset-2">
                {t('publicPortal.loginPageLink')}
              </Link>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}

