import React, { useState } from 'react';
import {
  Activity,
  Camera,
  Check,
  ClipboardCopy,
  Code2,
  Eye,
  FileWarning,
  Info,
  Palette,
  Wrench,
} from 'lucide-react';
import type {
  EvidenceProvenanceCategory,
  TechnicalEvidenceBundle,
  UnifiedBoundingBox,
} from '@raawi-x/core';

export interface TechnicalEvidencePanelProps {
  occurrenceId: string;
  parentFindingId?: string;
  wcagId?: string | null;
  ruleId: string;
  severity?: string;
  status: string;
  pageUrl: string;
  selector?: string | null;
  diagnostic: string;
  screenshotPath?: string | null;
  bbox?: UnifiedBoundingBox | null;
  evidenceId?: string | null;
  bundle?: TechnicalEvidenceBundle | null;
  locale: 'en' | 'ar';
  onInspectScreenshot?: (screenshotPath: string, bbox: UnifiedBoundingBox | null, label?: string) => void;
}

function provenanceBadgeLabel(cat: EvidenceProvenanceCategory, isRTL: boolean): string {
  if (!isRTL) {
    switch (cat) {
      case 'observed':
        return 'Observed';
      case 'computed':
        return 'Computed';
      case 'measured':
        return 'Measured';
      case 'interaction-tested':
        return 'Interaction-tested';
      case 'inferred':
        return 'Inferred';
      case 'recommended':
        return 'Recommended';
      case 'source-mapped':
        return 'Source-mapped';
    }
  }
  switch (cat) {
    case 'observed':
      return 'مرصود';
    case 'computed':
      return 'محسوب';
    case 'measured':
      return 'مُقاس';
    case 'interaction-tested':
      return 'مختبر تفاعلياً';
    case 'inferred':
      return 'مستنتج';
    case 'recommended':
      return 'توصية مقترحة';
    case 'source-mapped':
      return 'مربوط بالمصدر';
  }
}

export const TechnicalEvidencePanel: React.FC<TechnicalEvidencePanelProps> = ({
  occurrenceId,
  parentFindingId,
  wcagId,
  ruleId,
  severity,
  status,
  pageUrl,
  selector,
  diagnostic,
  screenshotPath,
  bbox,
  evidenceId,
  bundle,
  locale,
  onInspectScreenshot,
}) => {
  const isRTL = locale === 'ar';
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'dom' | 'styles' | 'trace' | 'remediation'>('overview');

  const copy = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  const CopyBtn = ({ idKey, val, label }: { idKey: string; val: string; label: string }) => (
    <button
      type="button"
      onClick={() => copy(idKey, val)}
      className="inline-flex items-center gap-1 rounded border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:text-foreground"
    >
      {copiedKey === idKey ? <Check className="w-3 h-3 text-emerald-600" /> : <ClipboardCopy className="w-3 h-3" />}
      {copiedKey === idKey ? (isRTL ? 'تم النسخ' : 'Copied') : label}
    </button>
  );

  const tabs: Array<{ id: typeof activeTab; label: string }> = [
    { id: 'overview', label: isRTL ? 'الملخص وإمكانية الوصول' : 'Diagnosis & A11y' },
    { id: 'dom', label: isRTL ? 'DOM المرصود' : 'Rendered DOM' },
    { id: 'styles', label: isRTL ? 'الأنماط والقياسات' : 'Styles & Metrics' },
    { id: 'trace', label: isRTL ? 'سجل التفاعل' : 'Evaluation Trace' },
    { id: 'remediation', label: isRTL ? 'التصحيح المقترح' : 'Remediation' },
  ];

  const uniqueProvenance = bundle?.provenance
    ? Array.from(
        new Set(
          bundle.provenance
            .filter((p) => p.category !== 'source-mapped' || bundle.sourceMapping?.available === true)
            .map((p) => p.category)
        )
      )
    : [];

  return (
    <div
      className="rounded-lg border border-border bg-muted/20 p-4 space-y-3 text-xs"
      dir={isRTL ? 'rtl' : 'ltr'}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono font-semibold text-foreground" dir="ltr">
            {occurrenceId}
          </span>
          <CopyBtn idKey="occ-id" val={occurrenceId} label={isRTL ? 'نسخ المعرف' : 'Copy ID'} />
          {parentFindingId && (
            <span className="text-muted-foreground" dir="ltr">
              Parent: {parentFindingId}
            </span>
          )}
          <span className="rounded bg-primary/10 px-2 py-0.5 font-mono text-primary" dir="ltr">
            {wcagId ? `WCAG ${wcagId}` : ruleId}
          </span>
          {severity && <span className="uppercase font-semibold">{severity}</span>}
          <span className="text-muted-foreground">{status}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {uniqueProvenance.map((cat) => (
            <span
              key={cat}
              className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
            >
              {provenanceBadgeLabel(cat, isRTL)}
            </span>
          ))}
          {screenshotPath && onInspectScreenshot && (
            <button
              type="button"
              onClick={() =>
                onInspectScreenshot(
                  screenshotPath,
                  bbox || null,
                  `${evidenceId ? `${evidenceId} · ` : ''}${wcagId ? `WCAG ${wcagId}` : ruleId}`
                )
              }
              className="inline-flex items-center gap-1 rounded border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/20"
            >
              <Camera className="w-3.5 h-3.5" />
              {isRTL ? 'فحص لقطة الشاشة' : 'Inspect Screenshot'}
            </button>
          )}
        </div>
      </div>

      {/* Selector & Page URL */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-muted-foreground shrink-0">{isRTL ? 'المحدد:' : 'Selector:'}</span>
          {selector ? (
            <>
              <code className="font-mono bg-background border border-border rounded px-1.5 py-0.5 truncate max-w-md" dir="ltr">
                {selector}
              </code>
              <CopyBtn idKey="sel" val={selector} label={isRTL ? 'نسخ المحدد' : 'Copy Selector'} />
            </>
          ) : (
            <span className="text-muted-foreground">{isRTL ? 'غير متوفر' : 'Unavailable'}</span>
          )}
        </div>
        <span className="text-muted-foreground truncate max-w-xs" dir="ltr" title={pageUrl}>
          {pageUrl}
        </span>
      </div>

      {/* Completeness / Historical Warning */}
      {bundle && bundle.completeness.status !== 'complete' && (
        <div className="flex items-start gap-2 rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
          <FileWarning className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <strong>
              {bundle.completeness.status === 'unavailable'
                ? isRTL
                  ? 'أدلة تقنية غير متوفرة'
                  : 'Technical Evidence Unavailable'
                : bundle.completeness.isHistoricalFallback
                  ? isRTL
                    ? 'أدلة تقنية جزئية (فحص تاريخي)'
                    : 'Partial Technical Evidence (Historical Scan)'
                  : isRTL
                    ? 'تحقق جزئي — حساب مشتق من DOM'
                    : 'Partial Verification — DOM-Derived Computation'}
              :
            </strong>{' '}
            {bundle.completeness.unavailableReasons.join(' • ')}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-border pb-2" role="tablist">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded px-2.5 py-1 text-[11px] font-medium transition ${
              activeTab === tab.id
                ? 'bg-primary text-primary-foreground'
                : 'bg-background border border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="rounded border border-border bg-background p-3 space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-primary" />
              {isRTL ? 'التشخيص' : 'Diagnosis'}
            </div>
            <p className="text-foreground leading-relaxed">{diagnostic}</p>
            <div className="pt-1 text-[11px] text-muted-foreground">
              {bundle?.sourceMapping?.reason ||
                (isRTL ? 'خريطة الكود المصدري الأصلي غير متوفرة' : 'Original application source mapping unavailable')}
            </div>
          </div>

          <div className="rounded border border-border bg-background p-3 space-y-1.5">
            <div className="font-semibold flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-primary" />
                {bundle?.accessibilityEvidence?.computedBy === 'browser-accessibility-tree'
                  ? isRTL
                    ? 'شجرة إمكانية الوصول في المتصفح'
                    : 'Browser Accessibility Tree'
                  : isRTL
                    ? 'خصائص إمكانية الوصول (مشتقة من DOM)'
                    : 'Accessibility Properties (DOM-Derived)'}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {bundle?.accessibilityEvidence
                  ? provenanceBadgeLabel('computed', isRTL)
                  : isRTL
                    ? 'غير متوفر'
                    : 'Unavailable'}
              </span>
            </div>
            {bundle?.accessibilityEvidence ? (
              <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-[11px]">
                <dt className="text-muted-foreground">{isRTL ? 'الدور المحسوب:' : 'Computed Role:'}</dt>
                <dd className="font-mono" dir="ltr">{bundle.accessibilityEvidence.role || '—'}</dd>
                <dt className="text-muted-foreground">{isRTL ? 'الاسم الميسر:' : 'Accessible Name:'}</dt>
                <dd className="font-mono" dir="ltr">
                  {bundle.accessibilityEvidence.accessibleName
                    ? `"${bundle.accessibilityEvidence.accessibleName}"`
                    : '(empty)'}
                </dd>
                <dt className="text-muted-foreground">{isRTL ? 'آلية التسمية:' : 'Naming Mechanism:'}</dt>
                <dd className="font-mono" dir="ltr">{bundle.accessibilityEvidence.namingMechanism || '—'}</dd>
                <dt className="text-muted-foreground">{isRTL ? 'طريقة الحساب:' : 'Computed By:'}</dt>
                <dd className="font-mono" dir="ltr">{bundle.accessibilityEvidence.computedBy}</dd>
                <dt className="text-muted-foreground">{isRTL ? 'حالة التحقق:' : 'Verification:'}</dt>
                <dd className="text-foreground">
                  {bundle.accessibilityEvidence.verificationNote ||
                    (bundle.accessibilityEvidence.computedBy === 'computed-dom'
                      ? isRTL
                        ? 'حساب الاسم الميسر مشتق من DOM — تحقق جزئي'
                        : 'DOM-derived accessible-name computation — partial verification'
                      : bundle.accessibilityEvidence.verificationStatus)}
                </dd>
              </dl>
            ) : (
              <p className="text-muted-foreground">
                {isRTL
                  ? 'بيانات شجرة إمكانية الوصول غير متوفرة لهذه النتيجة.'
                  : 'Browser accessibility properties not applicable or unavailable for this finding.'}
              </p>
            )}
          </div>
        </div>
      )}

      {activeTab === 'dom' && (
        <div className="rounded border border-border bg-background p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5">
              <Code2 className="w-3.5 h-3.5 text-primary" />
              {isRTL
                ? 'أدلة DOM المرصودة (وقت تشغيل المتصفح — وليس الكود المصدري الأصلي)'
                : 'Rendered DOM Evidence (Runtime Browser DOM — Not Original Application Source)'}
            </span>
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-muted-foreground">{provenanceBadgeLabel('observed', isRTL)}</span>
              {bundle?.domEvidence?.renderedHtmlSnippet && (
                <CopyBtn
                  idKey="dom-snip"
                  val={bundle.domEvidence.renderedHtmlSnippet}
                  label={isRTL ? 'نسخ المقتطف' : 'Copy Snippet'}
                />
              )}
            </div>
          </div>
          {bundle?.domEvidence?.renderedHtmlSnippet ? (
            <pre
              dir="ltr"
              className="rounded bg-muted p-2.5 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap break-all text-foreground"
            >
              {bundle.domEvidence.renderedHtmlSnippet}
            </pre>
          ) : (
            <p className="text-muted-foreground">
              {isRTL ? 'مقتطف DOM غير متوفر.' : 'Rendered DOM snippet unavailable for this occurrence.'}
            </p>
          )}
          {bundle?.domEvidence?.domPath && (
            <div className="text-[11px] text-muted-foreground" dir="ltr">
              DOM Path: <code className="font-mono">{bundle.domEvidence.domPath}</code>
            </div>
          )}
        </div>
      )}

      {activeTab === 'styles' && (
        <div className="rounded border border-border bg-background p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-primary" />
              {isRTL ? 'الأنماط المحسوبة والقياسات' : 'Computed Styles & Measurements'}
            </span>
            <span className="text-[10px] text-muted-foreground">{provenanceBadgeLabel('measured', isRTL)}</span>
          </div>
          {bundle?.measurementEvidence && (
            <div className="rounded border border-border bg-muted/30 p-2.5 grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
              <div>
                <div className="text-muted-foreground">{isRTL ? 'المقياس' : 'Metric'}</div>
                <div className="font-semibold">{bundle.measurementEvidence.metric}</div>
              </div>
              <div>
                <div className="text-muted-foreground">{isRTL ? 'القيمة المقاسة' : 'Measured'}</div>
                <div className="font-mono font-bold" dir="ltr">
                  {bundle.measurementEvidence.actualValue !== undefined
                    ? `${bundle.measurementEvidence.actualValue}${bundle.measurementEvidence.unit || ''}`
                    : 'Undetermined'}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">{isRTL ? 'المطلوب' : 'Required'}</div>
                <div className="font-mono" dir="ltr">
                  {bundle.measurementEvidence.requiredValue !== undefined
                    ? `${bundle.measurementEvidence.requiredValue}${bundle.measurementEvidence.unit || ''}`
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground">{isRTL ? 'النتيجة' : 'Result'}</div>
                <div className="font-semibold uppercase">{bundle.measurementEvidence.result}</div>
              </div>
            </div>
          )}
          {bundle?.computedStyleEvidence?.properties?.length ? (
            <div className="divide-y divide-border border border-border rounded" dir="ltr">
              {bundle.computedStyleEvidence.properties.map((p) => (
                <div key={p.property} className="flex items-center justify-between px-2.5 py-1.5 font-mono text-[11px]">
                  <span className="text-muted-foreground">{p.property}</span>
                  <span>{p.value}</span>
                </div>
              ))}
            </div>
          ) : (
            !bundle?.measurementEvidence && (
              <p className="text-muted-foreground">
                {isRTL ? 'لا توجد قياسات أنماط محسوبة لهذه النتيجة.' : 'No computed style measurements recorded for this occurrence.'}
              </p>
            )
          )}
        </div>
      )}

      {activeTab === 'trace' && (
        <div className="rounded border border-border bg-background p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-primary" />
              {isRTL ? 'سجل التفاعل والتقييم الفعلي' : 'Interaction & Evaluation Trace'}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {provenanceBadgeLabel('interaction-tested', isRTL)}
            </span>
          </div>
          {bundle?.interactionTrace?.steps?.length ? (
            <ol className="space-y-2">
              {bundle.interactionTrace.steps.map((s) => (
                <li key={s.order} className="rounded border border-border bg-muted/20 p-2 space-y-1 text-[11px]">
                  <div className="flex items-center justify-between font-semibold">
                    <span>
                      #{s.order} — {s.action}
                    </span>
                    <span className="uppercase">{s.result}</span>
                  </div>
                  {s.expected && (
                    <div className="text-muted-foreground">
                      <strong>{isRTL ? 'المتوقع:' : 'Expected:'}</strong> {s.expected}
                    </div>
                  )}
                  {s.observed && (
                    <div>
                      <strong>{isRTL ? 'المرصود:' : 'Observed:'}</strong> {s.observed}
                    </div>
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted-foreground">
              {isRTL ? 'لم يتم تسجيل خطوات تفاعل لهذه القاعدة.' : 'No browser interaction steps recorded for this rule.'}
            </p>
          )}
        </div>
      )}

      {activeTab === 'remediation' && (
        <div className="rounded border border-border bg-background p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 text-emerald-600" />
              {isRTL ? 'التصحيح التوضيحي المقترح' : 'Illustrative Remediation Recommendation'}
            </span>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
              {provenanceBadgeLabel('recommended', isRTL)}
            </span>
          </div>
          {bundle?.remediation ? (
            <div className="space-y-2 text-[11px]">
              <p>{bundle.remediation.explanation}</p>
              <p>
                <strong>{isRTL ? 'النهج الموصى به:' : 'Recommended Approach:'}</strong>{' '}
                {bundle.remediation.recommendedApproach}
              </p>
              {bundle.remediation.exampleCode && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-medium text-amber-700 dark:text-amber-300">
                      {isRTL
                        ? 'مثال توضيحي مقترح — وليس الكود المصدري الأصلي للموقع'
                        : bundle.remediation.exampleCode.disclaimer}
                    </span>
                    <CopyBtn
                      idKey="rem-code"
                      val={bundle.remediation.exampleCode.code}
                      label={isRTL ? 'نسخ المثال' : 'Copy Example'}
                    />
                  </div>
                  <pre
                    dir="ltr"
                    className="rounded bg-muted p-2.5 font-mono text-[11px] overflow-x-auto whitespace-pre-wrap"
                  >
                    {bundle.remediation.exampleCode.code}
                  </pre>
                </div>
              )}
              {bundle.remediation.verificationSteps?.length ? (
                <div>
                  <strong>{isRTL ? 'خطوات التحقق:' : 'Verification Steps:'}</strong>
                  <ul className="list-disc ps-4 mt-1 space-y-0.5 text-muted-foreground">
                    {bundle.remediation.verificationSteps.map((vs, idx) => (
                      <li key={idx}>{vs}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-muted-foreground">
              {isRTL ? 'لا تتوفر توصية تفصيلية.' : 'Detailed remediation guidance unavailable.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
