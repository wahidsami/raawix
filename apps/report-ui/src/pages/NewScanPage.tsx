import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { apiClient } from '../lib/api';
import { PageContainer } from '../components/ui/PageContainer';
import { PageHeader } from '../components/ui/PageHeader';
import { SectionHeader } from '../components/ui/SectionHeader';
import { AlertBanner } from '../components/ui/AlertBanner';
import { useToast } from '../components/ui/Toast';
import { Play, ChevronDown, ChevronUp } from 'lucide-react';

export default function NewScanPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showToast } = useToast();

  const initialDomain = searchParams.get('domain') || '';

  const [scanName, setScanName] = useState('');
  const [seedUrl, setSeedUrl] = useState(
    initialDomain ? (initialDomain.startsWith('http') ? initialDomain : `https://${initialDomain}`) : ''
  );
  const [maxPages, setMaxPages] = useState(25);
  const [maxDepth, setMaxDepth] = useState(2);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [pipeline, setPipeline] = useState({
    layer1: true,
    layer2: true,
    analysisAgent: true,
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSubmitting(true);
      setError(null);
      const res = await apiClient.startScan({
        name: scanName.trim() || undefined,
        seedUrl,
        maxPages,
        maxDepth,
        scanPipeline: {
          layer1: pipeline.layer1,
          layer2: pipeline.layer2,
          layer3: false,
          analysisAgent: pipeline.analysisAgent,
          screenshotMode: 'full',
        },
      });
      showToast(t('newScanWizard.launchSuccess'), 'success');
      navigate(`/scans/${res.scanId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t('newScanWizard.launchError');
      setError(msg);
      showToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title={t('newScanWizard.title')}
        description={t('newScanWizard.subtitle')}
        breadcrumbs={[
          { label: t('nav.overview'), to: '/' },
          { label: t('nav.scans'), to: '/scans' },
          { label: t('nav.newScan') },
        ]}
      />

      <AlertBanner variant="info" message={t('newScanWizard.onTheFlyNotice')} />

      {error && <AlertBanner variant="error" message={error} onDismiss={() => setError(null)} />}

      <form onSubmit={handleLaunch} className="max-w-3xl space-y-6">
        {/* Step 1: Target Website */}
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <SectionHeader title={`1. ${t('newScanWizard.stepTarget')}`} />

          <div>
            <label htmlFor="wizard-seed-url" className="block text-sm font-medium mb-1">
              {t('newScanWizard.targetUrlLabel')} *
            </label>
            <input
              id="wizard-seed-url"
              type="url"
              required
              value={seedUrl}
              onChange={(e) => setSeedUrl(e.target.value)}
              placeholder="https://example.com"
              dir="ltr"
              className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
            />
          </div>

          <div>
            <label htmlFor="wizard-scan-name" className="block text-sm font-medium mb-1">
              {t('newScanWizard.scanNameOptional')}
            </label>
            <input
              id="wizard-scan-name"
              type="text"
              maxLength={160}
              value={scanName}
              onChange={(e) => setScanName(e.target.value)}
              placeholder={t('newScanWizard.scanNamePlaceholder')}
              className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
            />
          </div>
        </div>

        {/* Step 2: Crawl Scope & Depth */}
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <SectionHeader title={`2. ${t('newScanWizard.stepScope')}`} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="wizard-max-pages" className="block text-sm font-medium mb-1">
                {t('newScanWizard.maxPagesLabel')}
              </label>
              <input
                id="wizard-max-pages"
                type="number"
                min={1}
                max={100}
                value={maxPages}
                onChange={(e) => setMaxPages(Math.max(1, Math.min(100, Number(e.target.value) || 25)))}
                className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
              />
            </div>
            <div>
              <label htmlFor="wizard-max-depth" className="block text-sm font-medium mb-1">
                {t('newScanWizard.maxDepthLabel')}
              </label>
              <input
                id="wizard-max-depth"
                type="number"
                min={0}
                max={5}
                value={maxDepth}
                onChange={(e) => setMaxDepth(Math.max(0, Math.min(5, Number(e.target.value) || 2)))}
                className="w-full px-3 py-2 border border-input rounded-md bg-background text-sm"
              />
            </div>
          </div>
        </div>

        {/* Step 3: Progressive Advanced Options */}
        <div className="bg-card border border-border rounded-lg p-6 space-y-4">
          <button
            type="button"
            onClick={() => setShowAdvanced((prev) => !prev)}
            className="w-full flex items-center justify-between text-start font-semibold text-base"
          >
            <span>3. {t('newScanWizard.advancedOptions')}</span>
            {showAdvanced ? (
              <ChevronUp className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
            )}
          </button>

          {showAdvanced && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              {[
                { key: 'layer1' as const, label: t('newScanWizard.includeLayer1') },
                { key: 'layer2' as const, label: t('newScanWizard.includeLayer2') },
                { key: 'analysisAgent' as const, label: t('newScanWizard.includeAgent') },
              ].map((opt) => (
                <label
                  key={opt.key}
                  className="flex items-center gap-2.5 p-3 rounded-md border border-border hover:bg-muted/40 cursor-pointer text-sm"
                >
                  <input
                    type="checkbox"
                    checked={pipeline[opt.key]}
                    onChange={(e) => setPipeline({ ...pipeline, [opt.key]: e.target.checked })}
                    className="rounded border-input"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => navigate('/scans')}
            className="px-4 py-2 rounded-md border border-border hover:bg-muted text-sm font-medium"
          >
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={submitting || !seedUrl}
            className="bg-primary text-primary-foreground px-5 py-2 rounded-md hover:bg-primary/90 inline-flex items-center gap-2 text-sm font-medium disabled:opacity-50"
          >
            <Play className="w-4 h-4" aria-hidden="true" />
            <span>{submitting ? t('newScanWizard.launching') : t('newScanWizard.launchScan')}</span>
          </button>
        </div>
      </form>
    </PageContainer>
  );
}
