import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../hooks/useLanguage';
import { apiClient } from '../lib/api';
import {
  ShieldCheck,
  FileText,
  FileSpreadsheet,
  Mail,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Globe,
  Search,
  Sparkles,
  Accessibility,
  Layers,
  AlertCircle,
  Lock,
} from 'lucide-react';

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pub_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export default function PublicAssessmentPage() {
  const { t } = useTranslation();
  const { language, isRTL, changeLanguage } = useLanguage();
  const toggleLanguage = () => changeLanguage(language === 'ar' ? 'en' : 'ar');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [reportLocale, setReportLocale] = useState<'ar' | 'en'>('ar');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    requestCode: string;
    status: string;
    duplicate?: boolean;
    submittedEmail: string;
    submittedUrl: string;
    submittedLocale: 'ar' | 'en';
  } | null>(null);

  const ArrowIcon = isRTL ? ArrowLeft : ArrowRight;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim() || fullName.trim().length < 2) {
      setError(t('publicPortal.validationName'));
      return;
    }
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError(t('publicPortal.validationEmail'));
      return;
    }
    if (!websiteUrl.trim()) {
      setError(t('publicPortal.validationUrl'));
      return;
    }
    if (!consentAccepted) {
      setError(t('publicPortal.validationConsent'));
      return;
    }

    try {
      setSubmitting(true);
      const res = await apiClient.submitPublicAssessment({
        fullName: fullName.trim(),
        email: email.trim(),
        organization: organization.trim() || undefined,
        websiteUrl: websiteUrl.trim(),
        consentAccepted: true,
        locale: reportLocale,
        idempotencyKey,
      });

      setConfirmation({
        requestCode: res.requestCode,
        status: res.status,
        duplicate: res.duplicate,
        submittedEmail: email.trim(),
        submittedUrl: websiteUrl.trim(),
        submittedLocale: reportLocale,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('publicPortal.submitError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetForm = () => {
    setConfirmation(null);
    setError(null);
    setFullName('');
    setEmail('');
    setOrganization('');
    setWebsiteUrl('');
    setReportLocale('ar');
    setConsentAccepted(false);
    setIdempotencyKey(createIdempotencyKey());
  };

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen bg-background text-foreground flex flex-col">
      {/* 1. Navigation Header */}
      <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img src="/dashboardlogo.svg" alt={t('publicPortal.brandName')} className="h-8 w-auto" />
            <span className="font-semibold text-base tracking-tight text-foreground">
              {t('publicPortal.brandName')}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm text-muted-foreground">
            <a href="#how-it-works" className="hover:text-foreground transition-colors">
              {t('publicPortal.navHowItWorks')}
            </a>
            <a href="#report-contents" className="hover:text-foreground transition-colors">
              {t('publicPortal.navReportContents')}
            </a>
            <a href="#sample-preview" className="hover:text-foreground transition-colors">
              {t('publicPortal.navSampleReport')}
            </a>
            <a href="#why-accessibility" className="hover:text-foreground transition-colors">
              {t('publicPortal.navWhyAccessibility')}
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-background hover:bg-muted text-xs font-medium transition-colors"
              aria-label={language === 'ar' ? 'English — Switch language' : 'العربية — تبديل اللغة'}
            >
              <Globe className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
              <span>{language === 'ar' ? 'English' : 'العربية'}</span>
            </button>
            <Link
              to="/login"
              className="inline-flex items-center px-3 py-1.5 rounded-md border border-border hover:bg-muted text-xs font-medium transition-colors"
            >
              {t('publicPortal.staffSignIn')}
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* 2 & 3. Hero Section + Prominent Assessment Request Form */}
        <section id="request-form" className="border-b border-border bg-gradient-to-b from-muted/40 to-background">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
            {/* Hero Copy */}
            <div className="lg:col-span-6 space-y-6 pt-2">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/10 text-primary text-xs font-semibold">
                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                <span>{t('publicPortal.heroBadge')}</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-tight text-foreground">
                {t('publicPortal.heroTitle')}
              </h1>

              <p className="text-base sm:text-lg text-muted-foreground leading-relaxed">
                {t('publicPortal.heroSubtitle')}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                <div className="flex items-start gap-3 p-4 rounded-lg border border-border bg-card">
                  <FileText className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-semibold">{t('publicPortal.heroFeaturePdfTitle')}</h2>
                    <p className="text-xs text-muted-foreground mt-1">{t('publicPortal.heroFeaturePdfDesc')}</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 p-4 rounded-lg border border-border bg-card">
                  <FileSpreadsheet className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-semibold">{t('publicPortal.heroFeatureExcelTitle')}</h2>
                    <p className="text-xs text-muted-foreground mt-1">{t('publicPortal.heroFeatureExcelDesc')}</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Assessment Request Form */}
            <div className="lg:col-span-6">
              <div className="bg-card border border-border rounded-xl shadow-sm p-6 sm:p-8">
                {confirmation ? (
                  <div className="space-y-5" role="status" aria-live="polite">
                    <div className="flex items-center gap-3 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-7 h-7 shrink-0" aria-hidden="true" />
                      <h2 className="text-xl font-bold text-foreground">
                        {confirmation.duplicate
                          ? t('publicPortal.duplicateTitle')
                          : t('publicPortal.confirmationTitle')}
                      </h2>
                    </div>

                    <p className="text-sm text-muted-foreground leading-relaxed">
                      {t('publicPortal.confirmationBody', {
                        email: confirmation.submittedEmail,
                        url: confirmation.submittedUrl,
                      })}
                    </p>

                    <div className="rounded-lg border border-border bg-muted/40 p-4 space-y-2 text-sm">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">{t('publicPortal.referenceLabel')}</span>
                        <code dir="ltr" className="font-mono font-semibold text-foreground">
                          {confirmation.requestCode}
                        </code>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">{t('publicPortal.statusLabel')}</span>
                        <span className="px-2 py-0.5 rounded bg-primary/10 text-primary text-xs font-medium">
                          {confirmation.status}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">{t('publicPortal.reportLanguageSelectedLabel')}</span>
                        <span className="font-medium text-foreground">
                          {confirmation.submittedLocale === 'ar'
                            ? t('publicPortal.reportLanguageAr')
                            : t('publicPortal.reportLanguageEn')}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleResetForm}
                      className="w-full px-4 py-2.5 rounded-md border border-border hover:bg-muted text-sm font-medium transition-colors"
                    >
                      {t('publicPortal.submitAnother')}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleSubmit} noValidate className="space-y-4">
                    <div>
                      <h2 className="text-xl font-bold text-foreground">{t('publicPortal.formTitle')}</h2>
                      <p className="text-sm text-muted-foreground mt-1">{t('publicPortal.formSubtitle')}</p>
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="flex items-start gap-2.5 p-3 rounded-md border border-destructive/30 bg-destructive/10 text-destructive text-sm"
                      >
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div>
                      <label htmlFor="pub-full-name" className="block text-sm font-medium mb-1">
                        {t('publicPortal.fullNameLabel')} *
                      </label>
                      <input
                        id="pub-full-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={t('publicPortal.fullNamePlaceholder')}
                        className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
                      />
                    </div>

                    <div>
                      <label htmlFor="pub-email" className="block text-sm font-medium mb-1">
                        {t('publicPortal.emailLabel')} *
                      </label>
                      <input
                        id="pub-email"
                        type="email"
                        required
                        dir="ltr"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@organization.com"
                        className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
                      />
                    </div>

                    <div>
                      <label htmlFor="pub-organization" className="block text-sm font-medium mb-1">
                        {t('publicPortal.organizationLabel')}
                      </label>
                      <input
                        id="pub-organization"
                        type="text"
                        value={organization}
                        onChange={(e) => setOrganization(e.target.value)}
                        placeholder={t('publicPortal.organizationPlaceholder')}
                        className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
                      />
                    </div>

                    <div>
                      <label htmlFor="pub-website-url" className="block text-sm font-medium mb-1">
                        {t('publicPortal.websiteUrlLabel')} *
                      </label>
                      <input
                        id="pub-website-url"
                        type="url"
                        required
                        dir="ltr"
                        value={websiteUrl}
                        onChange={(e) => setWebsiteUrl(e.target.value)}
                        placeholder="https://example.com"
                        className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
                      />
                    </div>

                    <fieldset className="space-y-2">
                      <legend className="block text-sm font-medium text-foreground">
                        {t('publicPortal.reportLanguageLabel')} *
                      </legend>
                      <p id="pub-report-lang-hint" className="text-xs text-muted-foreground">
                        {t('publicPortal.reportLanguageHint')}
                      </p>
                      <div
                        className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5"
                        role="radiogroup"
                        aria-describedby="pub-report-lang-hint"
                      >
                        <label
                          htmlFor="pub-report-locale-ar"
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md border text-sm font-medium cursor-pointer transition-colors ${
                            reportLocale === 'ar'
                              ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary'
                              : 'border-input bg-background text-muted-foreground hover:bg-muted/50'
                          }`}
                        >
                          <input
                            id="pub-report-locale-ar"
                            type="radio"
                            name="reportLocale"
                            value="ar"
                            checked={reportLocale === 'ar'}
                            onChange={() => setReportLocale('ar')}
                            className="accent-primary"
                          />
                          <span>{t('publicPortal.reportLanguageAr')}</span>
                        </label>
                        <label
                          htmlFor="pub-report-locale-en"
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md border text-sm font-medium cursor-pointer transition-colors ${
                            reportLocale === 'en'
                              ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary'
                              : 'border-input bg-background text-muted-foreground hover:bg-muted/50'
                          }`}
                        >
                          <input
                            id="pub-report-locale-en"
                            type="radio"
                            name="reportLocale"
                            value="en"
                            checked={reportLocale === 'en'}
                            onChange={() => setReportLocale('en')}
                            className="accent-primary"
                          />
                          <span>{t('publicPortal.reportLanguageEn')}</span>
                        </label>
                      </div>
                    </fieldset>

                    <label className="flex items-start gap-2.5 pt-1 cursor-pointer text-xs text-muted-foreground leading-relaxed">
                      <input
                        type="checkbox"
                        checked={consentAccepted}
                        onChange={(e) => setConsentAccepted(e.target.checked)}
                        className="mt-0.5 rounded border-input"
                      />
                      <span>{t('publicPortal.consentLabel')}</span>
                    </label>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full bg-primary text-primary-foreground px-5 py-2.5 rounded-md hover:bg-primary/90 inline-flex items-center justify-center gap-2 text-sm font-semibold disabled:opacity-50 transition-colors"
                    >
                      <span>{submitting ? t('publicPortal.submittingBtn') : t('publicPortal.submitBtn')}</span>
                      <ArrowIcon className="w-4 h-4" aria-hidden="true" />
                    </button>

                    <div className="flex items-center gap-2 text-xs text-muted-foreground pt-1">
                      <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{t('publicPortal.securityNote')}</span>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* 4. How the Assessment Works */}
        <section id="how-it-works" className="py-14 border-b border-border">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-bold">{t('publicPortal.howTitle')}</h2>
              <p className="text-muted-foreground mt-2">{t('publicPortal.howSubtitle')}</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {[
                { icon: Search, title: t('publicPortal.step1Title'), desc: t('publicPortal.step1Desc'), num: '01' },
                { icon: Layers, title: t('publicPortal.step2Title'), desc: t('publicPortal.step2Desc'), num: '02' },
                { icon: Mail, title: t('publicPortal.step3Title'), desc: t('publicPortal.step3Desc'), num: '03' },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div key={step.num} className="p-6 rounded-xl border border-border bg-card space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                        <Icon className="w-5 h-5" aria-hidden="true" />
                      </div>
                      <span className="text-xs font-mono font-semibold text-muted-foreground">{step.num}</span>
                    </div>
                    <h3 className="text-base font-semibold">{step.title}</h3>
                    <p className="text-sm text-muted-foreground leading-relaxed">{step.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* 5. Findings & Evidence Included */}
        <section id="report-contents" className="py-14 border-b border-border bg-muted/20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="max-w-2xl">
              <h2 className="text-2xl sm:text-3xl font-bold">{t('publicPortal.includedTitle')}</h2>
              <p className="text-muted-foreground mt-2">{t('publicPortal.includedSubtitle')}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {[
                t('publicPortal.inc1'),
                t('publicPortal.inc2'),
                t('publicPortal.inc3'),
                t('publicPortal.inc4'),
                t('publicPortal.inc5'),
                t('publicPortal.inc6'),
              ].map((item, idx) => (
                <div key={idx} className="flex items-start gap-3 p-4 rounded-lg border border-border bg-card">
                  <CheckCircle2 className="w-5 h-5 text-primary shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="text-sm leading-relaxed">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* 6. Clearly Labeled Illustrative Sample Report Preview */}
        <section id="sample-preview" className="py-14 border-b border-border">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-muted text-muted-foreground text-xs font-medium mb-2">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t('publicPortal.sampleBadge')}</span>
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold">{t('publicPortal.sampleTitle')}</h2>
                <p className="text-muted-foreground mt-2">{t('publicPortal.sampleSubtitle')}</p>
              </div>
            </div>

            <div className="rounded-xl border border-border bg-card overflow-hidden shadow-sm">
              <div className="px-6 py-4 border-b border-border bg-muted/40 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-xs text-muted-foreground">{t('publicPortal.sampleHeaderLabel')}</div>
                  <div dir="ltr" className="font-mono text-sm font-semibold">https://example-portal.org</div>
                </div>
                <div className="flex items-center gap-3 text-xs">
                  <span className="px-2.5 py-1 rounded-md bg-background border border-border font-medium">
                    {t('publicPortal.sampleWcagTag')}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-background border border-border font-medium">
                    PDF + Excel
                  </span>
                </div>
              </div>

              <div className="p-6 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground text-xs">
                      <th className="py-2.5 px-3 text-start font-medium">{t('publicPortal.sampleColRule')}</th>
                      <th className="py-2.5 px-3 text-start font-medium">{t('publicPortal.sampleColSeverity')}</th>
                      <th className="py-2.5 px-3 text-start font-medium">{t('publicPortal.sampleColSelector')}</th>
                      <th className="py-2.5 px-3 text-start font-medium">{t('publicPortal.sampleColGuidance')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    <tr>
                      <td className="py-3 px-3 font-medium">WCAG 1.1.1 (A)</td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-destructive/10 text-destructive text-xs font-medium">
                          {t('publicPortal.sampleSevCritical')}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs" dir="ltr">img.hero-banner</td>
                      <td className="py-3 px-3 text-muted-foreground">{t('publicPortal.sampleRow1Guidance')}</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-3 font-medium">WCAG 1.4.3 (AA)</td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs font-medium">
                          {t('publicPortal.sampleSevImportant')}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs" dir="ltr">button.cta-secondary</td>
                      <td className="py-3 px-3 text-muted-foreground">{t('publicPortal.sampleRow2Guidance')}</td>
                    </tr>
                    <tr>
                      <td className="py-3 px-3 font-medium">WCAG 4.1.2 (A)</td>
                      <td className="py-3 px-3">
                        <span className="px-2 py-0.5 rounded bg-destructive/10 text-destructive text-xs font-medium">
                          {t('publicPortal.sampleSevCritical')}
                        </span>
                      </td>
                      <td className="py-3 px-3 font-mono text-xs" dir="ltr">input#search-query</td>
                      <td className="py-3 px-3 text-muted-foreground">{t('publicPortal.sampleRow3Guidance')}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Why Digital Accessibility Matters */}
        <section id="why-accessibility" className="py-14 border-b border-border bg-muted/20">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 grid grid-cols-1 md:grid-cols-3 gap-8 items-start">
            <div className="md:col-span-1 space-y-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <Accessibility className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-bold">{t('publicPortal.whyTitle')}</h2>
              <p className="text-sm text-muted-foreground leading-relaxed">{t('publicPortal.whySubtitle')}</p>
            </div>
            <div className="md:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="p-5 rounded-xl border border-border bg-card space-y-2">
                <h3 className="font-semibold text-base">{t('publicPortal.whyCard1Title')}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{t('publicPortal.whyCard1Desc')}</p>
              </div>
              <div className="p-5 rounded-xl border border-border bg-card space-y-2">
                <h3 className="font-semibold text-base">{t('publicPortal.whyCard2Title')}</h3>
                <p className="text-sm text-muted-foreground leading-relaxed">{t('publicPortal.whyCard2Desc')}</p>
              </div>
            </div>
          </div>
        </section>

        {/* 8. Bottom CTA */}
        <section className="py-14">
          <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center space-y-5">
            <h2 className="text-2xl sm:text-3xl font-bold">{t('publicPortal.ctaTitle')}</h2>
            <p className="text-muted-foreground max-w-2xl mx-auto">{t('publicPortal.ctaSubtitle')}</p>
            <div>
              <a
                href="#request-form"
                className="inline-flex items-center gap-2 bg-primary text-primary-foreground px-6 py-3 rounded-md hover:bg-primary/90 text-sm font-semibold transition-colors"
              >
                <span>{t('publicPortal.ctaButton')}</span>
                <ArrowIcon className="w-4 h-4" aria-hidden="true" />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* 9. Footer */}
      <footer className="border-t border-border bg-card py-8">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <img src="/dashboardlogo.svg" alt={t('publicPortal.brandName')} className="h-5 w-auto" />
            <span>{t('publicPortal.footerCopy')}</span>
          </div>
          <div className="flex items-center gap-4">
            <span>{t('publicPortal.footerPrivacy')}</span>
            <Link to="/login" className="hover:text-foreground underline underline-offset-2">
              {t('publicPortal.staffSignIn')}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
