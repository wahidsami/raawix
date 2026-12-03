import type { UnifiedBoundingBox } from './unified-report.js';

export type EvidenceProvenanceCategory =
  | 'observed'
  | 'computed'
  | 'measured'
  | 'interaction-tested'
  | 'inferred'
  | 'recommended'
  | 'source-mapped';

export interface EvidenceProvenance {
  section:
    | 'visual'
    | 'dom'
    | 'accessibility'
    | 'computed-style'
    | 'measurement'
    | 'interaction'
    | 'remediation'
    | 'source-mapping';
  category: EvidenceProvenanceCategory;
  method: string;
  note?: string;
}

export interface DOMEvidence {
  targetSelector?: string;
  domPath?: string;
  elementTag?: string;
  renderedHtmlSnippet?: string;
  surroundingHtmlSnippet?: string;
  attributes?: Record<string, string | null>;
  parentContext?: {
    tag?: string;
    id?: string;
    classes?: string[];
    relevantText?: string;
  };
  sourceType: 'runtime-dom';
  captureTimestamp: string;
}

export interface AccessibilityEvidence {
  role?: string;
  accessibleName?: string;
  accessibleDescription?: string;
  focusable?: boolean;
  states?: Record<string, boolean | string | number>;
  properties?: Record<string, string | boolean | number>;
  namingMechanism?: string;
  evaluatedMechanisms?: string[];
  relatedLabelIds?: string[];
  computedBy: 'browser-accessibility-tree' | 'computed-dom' | 'rule-engine';
  verificationStatus: 'verified' | 'partial' | 'unavailable';
  verificationNote?: string;
}

export interface ComputedStyleEvidence {
  properties: Array<{
    property: string;
    value: string;
    source?: {
      stylesheet?: string;
      selector?: string;
      lineNumber?: number;
      sourceType: 'computed-only' | 'matched-css-rule' | 'source-mapped';
    };
  }>;
  foregroundColor?: string;
  backgroundColor?: string;
  effectiveBackgroundColor?: string;
  fontSize?: string;
  fontWeight?: string;
  boundingBox?: UnifiedBoundingBox;
}

export interface MeasurementEvidence {
  metric: string;
  actualValue?: number;
  requiredValue?: number;
  unit?: string;
  comparison?: 'below' | 'above' | 'equal' | 'meets';
  calculationMethod?: string;
  inputValues?: Record<string, string | number>;
  result: 'pass' | 'fail' | 'needs_review' | 'undetermined';
}

export interface InteractionTraceStep {
  order: number;
  action: string;
  targetSelector?: string;
  expected?: string;
  observed?: string;
  result: 'pass' | 'fail' | 'needs_review' | 'not_executed';
  screenshotEvidenceId?: string;
  timestamp: string;
}

export interface InteractionTrace {
  traceId: string;
  steps: InteractionTraceStep[];
}

export interface RemediationEvidence {
  explanation: string;
  recommendedApproach: string;
  exampleCode?: {
    language: string;
    code: string;
    exampleType: 'illustrative-fix' | 'alternative-implementation';
    disclaimer: string;
  };
  applicableConditions?: string[];
  verificationSteps?: string[];
}

export interface SourceMappingEvidence {
  available: boolean;
  reason: string;
  repository?: string;
  filePath?: string;
  componentName?: string;
  lineNumber?: number;
  sourceExcerpt?: string;
  revisionSha?: string;
}

export interface TechnicalEvidenceBundle {
  evidenceBundleId: string;
  occurrenceId: string;
  findingId: string;
  scanId: string;
  pageId: string;
  capturedAt: string;
  captureContext: {
    pageUrl: string;
    browserName?: string;
    browserVersion?: string;
    viewportWidth?: number;
    viewportHeight?: number;
    deviceScaleFactor?: number;
    interactionState?: string;
  };
  domEvidence?: DOMEvidence;
  accessibilityEvidence?: AccessibilityEvidence;
  computedStyleEvidence?: ComputedStyleEvidence;
  measurementEvidence?: MeasurementEvidence;
  interactionTrace?: InteractionTrace;
  remediation?: RemediationEvidence;
  sourceMapping: SourceMappingEvidence;
  provenance: EvidenceProvenance[];
  completeness: {
    status: 'complete' | 'partial' | 'unavailable';
    unavailableReasons: string[];
    isHistoricalFallback?: boolean;
    optionalUnavailable?: string[];
  };
}

const SENSITIVE_ATTR_PATTERN =
  /^(?:value|data-(?:token|secret|auth|key|password|otp|pin|session|email|phone|user|name)|authorization)$/i;
const SENSITIVE_QUERY_PARAM_PATTERN =
  /^(?:token|auth|secret|key|api[_-]?key|apikey|password|passwd|pwd|otp|pin|session|sid|code|email|e-mail|phone|tel|mobile|name|full[_-]?name|user|username|bearer|jwt|sig|signature|access[_-]?token|refresh[_-]?token)$/i;
const NON_PII_INPUT_BUTTON_TYPES = /\btype\s*=\s*["']?(?:submit|button|reset|image)["']?/i;
const EMAIL_PATTERN = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}/g;

/**
 * Redacts sensitive query parameter values (tokens, emails, names, phones, OTPs, etc.) from URLs.
 */
export function redactSensitiveUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  try {
    const isRelative = !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
    const parsed = new URL(trimmed, 'https://redaction.invalid');
    let changed = false;
    for (const [key, val] of parsed.searchParams.entries()) {
      if (
        SENSITIVE_QUERY_PARAM_PATTERN.test(key) ||
        EMAIL_PATTERN.test(val) ||
        /^Bearer\s+/i.test(val)
      ) {
        parsed.searchParams.set(key, '[REDACTED]');
        changed = true;
      }
      EMAIL_PATTERN.lastIndex = 0;
    }
    if (!changed) return trimmed;
    if (isRelative) {
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
    return parsed.toString();
  } catch {
    return trimmed.replace(
      /([?&])(token|auth|secret|key|api[_-]?key|password|otp|pin|session|code|email|phone|name|user)=([^&#]*)/gi,
      '$1$2=[REDACTED]'
    );
  }
}

/**
 * Redacts personal/sensitive tokens (emails, Bearer tokens, URL query secrets) from free text.
 */
export function redactSensitiveText(text: string | null | undefined): string {
  if (!text || typeof text !== 'string') return '';
  let out = text.replace(EMAIL_PATTERN, '[REDACTED_EMAIL]');
  EMAIL_PATTERN.lastIndex = 0;
  out = out.replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]');
  out = out.replace(/https?:\/\/[^\s"'<>]+/gi, (m) => redactSensitiveUrl(m));
  return out;
}

/**
 * Redacts user-entered values, PII, textarea contents, selected option values,
 * passwords, OTPs, query params, and auth tokens from runtime HTML snippets
 * while preserving structural attributes needed for accessibility diagnostics.
 */
export function redactSensitiveHtmlSnippet(snippet: string | null | undefined): string | null {
  if (!snippet || typeof snippet !== 'string') return null;
  let cleaned = snippet.trim();
  if (!cleaned) return null;

  const isActionButtonInput =
    /^<input\b/i.test(cleaned) && NON_PII_INPUT_BUTTON_TYPES.test(cleaned);

  if (!isActionButtonInput) {
    cleaned = cleaned.replace(
      /\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
      (_match, dq, sq, uq) => {
        const rawVal = dq ?? sq ?? uq ?? '';
        return rawVal === '' ? 'value=""' : 'value="[REDACTED]"';
      }
    );
  }

  // Redact <textarea> inner text
  cleaned = cleaned.replace(
    /(<textarea\b[^>]*>)([\s\S]*?)(<\/textarea>)/gi,
    (_m, open, inner, close) => `${open}${String(inner).trim() ? '[REDACTED]' : ''}${close}`
  );

  // Redact <option> inner text inside <select>/<option> snippets
  cleaned = cleaned.replace(
    /(<option\b[^>]*>)([\s\S]*?)(<\/option>)/gi,
    (_m, open, inner, close) => `${open}${String(inner).trim() ? '[REDACTED]' : ''}${close}`
  );

  // Redact sensitive data-* and authorization attributes
  cleaned = cleaned.replace(
    /\b(data-(?:token|secret|auth|key|password|otp|pin|session|email|phone|user|name)|authorization)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi,
    '$1="[REDACTED]"'
  );

  // Redact sensitive query parameters in href/src/action attributes
  cleaned = cleaned.replace(
    /\b(href|src|action)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (_m, attr, dq, sq) => {
      const val = dq ?? sq ?? '';
      return `${attr}="${redactSensitiveUrl(val)}"`;
    }
  );

  cleaned = redactSensitiveText(cleaned);

  return cleaned.slice(0, 400);
}

/**
 * Extracts structural HTML attributes from an element snippet with sensitive values redacted.
 */
export function extractSafeAttributes(snippet: string | null | undefined): Record<string, string | null> {
  const attrs: Record<string, string | null> = {};
  if (!snippet) return attrs;
  const openTagMatch = snippet.match(/^<[a-zA-Z0-9-]+\s+([^>]+)>/);
  if (!openTagMatch) return attrs;
  const attrStr = openTagMatch[1];
  const isActionButtonInput =
    /^<input\b/i.test(snippet.trim()) && NON_PII_INPUT_BUTTON_TYPES.test(snippet);

  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrStr)) !== null) {
    const name = m[1];
    const val = m[2] ?? m[3] ?? m[4] ?? null;
    const lower = name.toLowerCase();
    if (SENSITIVE_ATTR_PATTERN.test(name) && (lower !== 'value' || !isActionButtonInput)) {
      attrs[name] = val !== null && val !== '' ? '[REDACTED]' : val;
    } else if ((lower === 'href' || lower === 'src' || lower === 'action') && val !== null) {
      attrs[name] = redactSensitiveUrl(val);
    } else if (val !== null) {
      attrs[name] = redactSensitiveText(val);
    } else {
      attrs[name] = val;
    }
  }
  return attrs;
}

export interface BuildTechnicalEvidenceInput {
  occurrenceId: string;
  findingId: string;
  scanId: string;
  pageNumber: number;
  pageUrl: string;
  wcagId: string | null;
  ruleId: string;
  status: 'pass' | 'fail' | 'needs_review' | 'na';
  selector: string | null;
  domPath: string | null;
  elementTag: string | null;
  accessibleName: string | null;
  domSnippet: string | null;
  diagnostic: string;
  howToVerify: string;
  recommendedAction: string;
  boundingBox: UnifiedBoundingBox | null;
  evidenceIds: string[];
  metadata?: Record<string, unknown>;
  capturedAt?: string | null;
  isHistoricalFallback?: boolean;
}

const ILLUSTRATIVE_DISCLAIMER =
  'Illustrative remediation example — not original website source code.';

function buildCriterionRemediation(input: BuildTechnicalEvidenceInput): RemediationEvidence {
  const wcag = (input.wcagId || '').trim();
  const tag = input.elementTag || 'element';
  const safeSnippet = redactSensitiveHtmlSnippet(input.domSnippet);

  if (wcag === '4.1.2') {
    const idMatch = safeSnippet?.match(/\bid\s*=\s*["']([^"']+)["']/i)?.[1];
    const targetId = idMatch || 'control-id';
    const exampleHtml =
      tag === 'select'
        ? `<label for="${targetId}">Choose an option</label>\n<select id="${targetId}" name="...">...</select>`
        : `<label for="${targetId}">Descriptive Field Label</label>\n<input id="${targetId}" type="${
            String(input.metadata?.controlType || 'text')
          }" />`;
    return {
      explanation:
        'Screen readers and assistive technologies rely on a programmatically determinable accessible name to announce what a form control does.',
      recommendedApproach:
        'Associate a visible <label for="..."> element with the control, wrap the control inside a <label>, or provide aria-label / aria-labelledby when a visible label is not feasible.',
      exampleCode: {
        language: 'html',
        code: exampleHtml,
        exampleType: 'illustrative-fix',
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      applicableConditions: [
        'Prefer native HTML <label for="..."> whenever a visible text label exists.',
        'Use aria-label only when no visible text label can be displayed.',
      ],
      verificationSteps: [
        'Inspect the control in Chrome DevTools → Accessibility pane.',
        'Confirm Computed Properties → Name is non-empty and matches the visible label.',
      ],
    };
  }

  if (wcag === '1.1.1') {
    return {
      explanation:
        'Informative images must provide a concise text alternative so non-visual users receive equivalent information.',
      recommendedApproach:
        'Add a meaningful alt="..." attribute describing the purpose or content of the image, or alt="" if the image is purely decorative.',
      exampleCode: {
        language: 'html',
        code: `<img src="..." alt="Concise description of the image's information or purpose" />`,
        exampleType: 'illustrative-fix',
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      applicableConditions: [
        'Use alt="" (empty string) only for purely decorative images.',
        'If the image is inside a link or button, describe the action/destination.',
      ],
      verificationSteps: [
        'Verify the <img> element has an explicit alt attribute matching its role in context.',
      ],
    };
  }

  if (wcag === '1.4.3') {
    const reqRatio = Number(input.metadata?.requiredRatio) || 4.5;
    return {
      explanation:
        `Text contrast below ${reqRatio}:1 reduces legibility for users with low vision or color vision deficiency.`,
      recommendedApproach:
        `Adjust the foreground text color or background color so the effective contrast ratio is at least ${reqRatio}:1 (4.5:1 for normal text, 3.0:1 for large text).`,
      exampleCode: {
        language: 'css',
        code: `/* Ensure effective foreground/background contrast >= ${reqRatio}:1 */\n${input.selector || '.target-text'} {\n  color: #0f172a; /* High-contrast dark slate on light surface */\n}`,
        exampleType: 'illustrative-fix',
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      applicableConditions: [
        'Normal text requires >= 4.5:1; large text (>= 24px or >= 18.66px bold) requires >= 3.0:1.',
      ],
      verificationSteps: [
        'Verify the composited foreground and background colors in DevTools CSS Overview / Color Picker.',
      ],
    };
  }

  if (wcag === '2.4.7' || wcag === '2.4.13') {
    return {
      explanation:
        wcag === '2.4.13'
          ? 'WCAG 2.4.13 (and W3C F78 when author CSS suppresses focus outlines) requires a visible focus indicator with >= 2px perimeter thickness and >= 3:1 contrast.'
          : 'Keyboard-only users rely on a visible focus indicator (WCAG 2.4.7) to track which interactive control currently has focus.',
      recommendedApproach:
        'Remove outline: none / outline: 0 suppression and provide a clear :focus-visible outline with >= 2px thickness and >= 3:1 contrast.',
      exampleCode: {
        language: 'css',
        code: `${input.selector || ':focus-visible'} {\n  outline: 2px solid #1d4ed8;\n  outline-offset: 2px;\n}`,
        exampleType: 'illustrative-fix',
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      applicableConditions: [
        'Use :focus-visible to show clear keyboard focus without altering pointer click aesthetics.',
      ],
      verificationSteps: [
        'Navigate to the control using the Tab key and confirm the indicator remains visible.',
      ],
    };
  }

  if (wcag === '2.4.4') {
    return {
      explanation:
        'Generic link text such as "Click here" or "Read more" does not convey link purpose when read out of context by screen readers.',
      recommendedApproach:
        'Replace generic link text with descriptive wording or add aria-label / visually hidden context describing the destination.',
      exampleCode: {
        language: 'html',
        code: `<a href="..." aria-label="Read more about Citizen Assistance Programs">Read more</a>`,
        exampleType: 'illustrative-fix',
        disclaimer: ILLUSTRATIVE_DISCLAIMER,
      },
      verificationSteps: [
        'Confirm the link accessible name uniquely identifies its destination or action.',
      ],
    };
  }

  return {
    explanation: input.diagnostic,
    recommendedApproach: input.recommendedAction,
    verificationSteps: input.howToVerify ? [input.howToVerify] : undefined,
  };
}

/**
 * Constructs a canonical TechnicalEvidenceBundle from an occurrence and its captured metadata.
 */
export function buildTechnicalEvidenceBundle(input: BuildTechnicalEvidenceInput): TechnicalEvidenceBundle {
  const capturedAt = input.capturedAt || new Date().toISOString();
  const meta = input.metadata || {};
  const wcag = (input.wcagId || '').trim();
  const safeSnippet = redactSensitiveHtmlSnippet(input.domSnippet);
  const safeAttrs = extractSafeAttributes(input.domSnippet);
  const unavailableReasons: string[] = [];
  const provenance: EvidenceProvenance[] = [];

  if (input.evidenceIds.length > 0 && !input.isHistoricalFallback) {
    provenance.push({
      section: 'visual',
      category: 'observed',
      method: 'Playwright page screenshot with document-css-pixels bounding box',
    });
  }

  const domEvidence: DOMEvidence | undefined =
    safeSnippet || input.selector || input.domPath
      ? {
          targetSelector: input.selector || undefined,
          domPath: input.domPath || undefined,
          elementTag: input.elementTag || undefined,
          renderedHtmlSnippet: safeSnippet || undefined,
          attributes: Object.keys(safeAttrs).length > 0 ? safeAttrs : undefined,
          parentContext:
            typeof meta.nearbyText === 'string'
              ? { relevantText: redactSensitiveText(meta.nearbyText) }
              : undefined,
          sourceType: 'runtime-dom',
          captureTimestamp: capturedAt,
        }
      : undefined;

  if (domEvidence) {
    provenance.push({
      section: 'dom',
      category: 'observed',
      method: 'Live runtime browser DOM snapshot (not original source code)',
    });
  } else {
    unavailableReasons.push('Rendered DOM snippet unavailable for this historical finding');
  }

  let accessibilityEvidence: AccessibilityEvidence | undefined;
  let computedStyleEvidence: ComputedStyleEvidence | undefined;
  let measurementEvidence: MeasurementEvidence | undefined;
  let interactionTrace: InteractionTrace | undefined;

  if (input.isHistoricalFallback) {
    unavailableReasons.push('Historical scan record — browser accessibility tree and style measurements unavailable');
  } else if (wcag === '4.1.2') {
    const evaluatedMechanisms = Array.isArray(meta.evaluatedMechanisms)
      ? (meta.evaluatedMechanisms as string[])
      : ['label[for]', 'wrapping <label>', 'aria-label', 'aria-labelledby', 'title'];
    const controlType = typeof meta.controlType === 'string' ? meta.controlType : input.elementTag || 'control';
    const computedBy =
      meta.computedBy === 'browser-accessibility-tree' ? 'browser-accessibility-tree' : 'computed-dom';
    const safeAccessibleName = redactSensitiveText(input.accessibleName || '');
    const verificationStatus: 'verified' | 'partial' =
      computedBy === 'browser-accessibility-tree' && input.accessibleName !== null ? 'verified' : 'partial';
    const verificationNote =
      computedBy === 'browser-accessibility-tree'
        ? 'Browser accessibility tree inspection'
        : 'DOM-derived accessible-name computation — partial verification';
    accessibilityEvidence = {
      role:
        typeof meta.computedRole === 'string'
          ? meta.computedRole
          : input.elementTag === 'select'
            ? 'combobox'
            : controlType === 'checkbox'
              ? 'checkbox'
              : controlType === 'radio'
                ? 'radio'
                : input.elementTag === 'button'
                  ? 'button'
                  : 'textbox',
      accessibleName: safeAccessibleName,
      focusable: typeof meta.focusable === 'boolean' ? meta.focusable : true,
      namingMechanism: typeof meta.namingMechanism === 'string' ? meta.namingMechanism : 'none',
      evaluatedMechanisms,
      computedBy,
      verificationStatus,
      verificationNote,
    };
    provenance.push({
      section: 'accessibility',
      category: 'computed',
      method: verificationNote,
    });
    interactionTrace = {
      traceId: `trace-${input.occurrenceId}`,
      steps: [
        {
          order: 1,
          action: 'Inspect accessible name & label associations',
          targetSelector: input.selector || undefined,
          expected: 'Non-empty accessible name via label, aria-label, or aria-labelledby',
          observed: safeAccessibleName ? `"${safeAccessibleName}"` : '(empty) — no label or ARIA name found',
          result: input.status === 'pass' ? 'pass' : input.status === 'fail' ? 'fail' : 'needs_review',
          screenshotEvidenceId: input.evidenceIds[0],
          timestamp: capturedAt,
        },
      ],
    };
    provenance.push({
      section: 'interaction',
      category: 'computed',
      method: 'Rule evaluation trace',
    });
  } else if (wcag === '1.1.1') {
    const altState = typeof meta.altState === 'string' ? meta.altState : safeAttrs.alt === undefined ? 'missing' : 'empty';
    const safeAltName = redactSensitiveText(input.accessibleName || '');
    const safeImgSrc = redactSensitiveUrl(typeof meta.src === 'string' ? meta.src : safeAttrs.src || '');
    accessibilityEvidence = {
      role: 'img',
      accessibleName: safeAltName,
      properties: {
        altState,
        decorative: Boolean(meta.decorative),
        src: safeImgSrc,
      },
      computedBy: 'computed-dom',
      verificationStatus: 'partial',
      verificationNote: 'DOM-derived accessible-name computation — partial verification',
    };
    provenance.push({
      section: 'accessibility',
      category: 'computed',
      method: 'DOM-derived image alternative attribute inspection — partial verification',
    });
  } else if (wcag === '1.4.3') {
    const fg = typeof meta.textColor === 'string' ? meta.textColor : undefined;
    const bg = typeof meta.backgroundColor === 'string' ? meta.backgroundColor : undefined;
    const ratio = typeof meta.contrastRatio === 'number' ? meta.contrastRatio : undefined;
    const req = typeof meta.requiredRatio === 'number' ? meta.requiredRatio : meta.isLargeText ? 3.0 : 4.5;
    const fontSize = typeof meta.fontSize === 'string' ? meta.fontSize : undefined;
    const fontWeight = typeof meta.fontWeight === 'string' ? meta.fontWeight : undefined;

    computedStyleEvidence = {
      properties: [
        ...(fg ? [{ property: 'color', value: fg, source: { sourceType: 'computed-only' as const } }] : []),
        ...(bg ? [{ property: 'background-color (composited)', value: bg, source: { sourceType: 'computed-only' as const } }] : []),
        ...(fontSize ? [{ property: 'font-size', value: fontSize, source: { sourceType: 'computed-only' as const } }] : []),
        ...(fontWeight ? [{ property: 'font-weight', value: fontWeight, source: { sourceType: 'computed-only' as const } }] : []),
      ],
      foregroundColor: fg,
      backgroundColor: bg,
      effectiveBackgroundColor: bg,
      fontSize,
      fontWeight,
      boundingBox: input.boundingBox || undefined,
    };
    provenance.push({
      section: 'computed-style',
      category: 'computed',
      method: 'window.getComputedStyle with ancestor alpha compositing',
    });

    measurementEvidence = {
      metric: 'WCAG 2.x Contrast Ratio',
      actualValue: ratio,
      requiredValue: req,
      unit: ':1',
      comparison: ratio !== undefined ? (ratio < req ? 'below' : 'meets') : undefined,
      calculationMethod: 'WCAG relative luminance ratio (L1 + 0.05) / (L2 + 0.05) over alpha-composited background',
      inputValues: {
        ...(fg ? { foregroundColor: fg } : {}),
        ...(bg ? { effectiveBackgroundColor: bg } : {}),
        isLargeText: Boolean(meta.isLargeText) ? 1 : 0,
      },
      result: ratio === undefined ? 'undetermined' : ratio < req ? 'fail' : 'pass',
    };
    provenance.push({
      section: 'measurement',
      category: 'measured',
      method: 'Relative luminance contrast calculation',
    });
  } else if (wcag === '2.4.7' || wcag === '2.4.13') {
    const styles = (meta.styles && typeof meta.styles === 'object' ? meta.styles : {}) as Record<string, string>;
    const methods = Array.isArray(meta.methods) ? (meta.methods as string[]) : [];
    const hasIndicator = Boolean(meta.hasVisibleIndicator);
    const f78 = Boolean(meta.f78AuthorSuppressed);

    computedStyleEvidence = {
      properties: Object.entries(styles).map(([property, value]) => ({
        property,
        value: String(value),
        source: { sourceType: 'computed-only' as const },
      })),
      boundingBox: input.boundingBox || undefined,
    };
    provenance.push({
      section: 'computed-style',
      category: 'computed',
      method: 'Unfocused vs focused window.getComputedStyle comparison',
    });

    interactionTrace = {
      traceId: `trace-${input.occurrenceId}`,
      steps: [
        {
          order: 1,
          action: 'Focus target control in Playwright Chromium',
          targetSelector: input.selector || undefined,
          expected: 'Visible focus indicator (outline, box-shadow, border, background, or color change)',
          observed: hasIndicator
            ? `Indicator observed via: ${methods.join(', ') || 'computed style'}`
            : f78
              ? 'outline: none/0 author suppression; 0px visible focus indicator (W3C F78)'
              : 'No computed focus indicator change observed',
          result: input.status === 'pass' ? 'pass' : input.status === 'fail' ? 'fail' : 'needs_review',
          screenshotEvidenceId: input.evidenceIds[0],
          timestamp: capturedAt,
        },
      ],
    };
    provenance.push({
      section: 'interaction',
      category: 'interaction-tested',
      method: 'Playwright element.focus() & computed style diff',
    });
  } else if (wcag === '2.4.4') {
    accessibilityEvidence = {
      role: 'link',
      accessibleName: redactSensitiveText(
        typeof meta.linkText === 'string' ? meta.linkText : input.accessibleName || ''
      ),
      properties: {
        href: redactSensitiveUrl(typeof meta.href === 'string' ? meta.href : safeAttrs.href || ''),
        nearbyText: redactSensitiveText(typeof meta.nearbyText === 'string' ? meta.nearbyText : ''),
      },
      computedBy: 'computed-dom',
      verificationStatus: 'partial',
      verificationNote: 'DOM-derived accessible-name computation — partial verification',
    };
    provenance.push({
      section: 'accessibility',
      category: 'computed',
      method: 'DOM-derived link text & context inspection — partial verification',
    });
  }

  const remediation = buildCriterionRemediation(input);
  provenance.push({
    section: 'remediation',
    category: 'recommended',
    method: 'Rule-based illustrative remediation guidance (not original site code)',
  });

  const sourceMapping: SourceMappingEvidence = {
    available: false,
    reason: 'Original application source mapping unavailable',
  };
  // Do not add 'source-mapped' provenance when sourceMapping.available === false.

  if (accessibilityEvidence?.verificationStatus === 'partial') {
    unavailableReasons.push(
      accessibilityEvidence.verificationNote ||
        'DOM-derived accessible-name computation — partial verification'
    );
  }

  const completenessStatus: 'complete' | 'partial' | 'unavailable' =
    input.isHistoricalFallback
      ? domEvidence
        ? 'partial'
        : 'unavailable'
      : unavailableReasons.length > 0
        ? 'partial'
        : 'complete';

  return {
    evidenceBundleId: `TEB-${input.occurrenceId}`,
    occurrenceId: input.occurrenceId,
    findingId: input.findingId,
    scanId: input.scanId,
    pageId: `page-${input.pageNumber}`,
    capturedAt,
    captureContext: {
      pageUrl: redactSensitiveUrl(input.pageUrl),
      viewportWidth: input.boundingBox?.viewportWidth,
      viewportHeight: input.boundingBox?.viewportHeight,
      deviceScaleFactor: input.boundingBox?.deviceScaleFactor,
    },
    ...(domEvidence ? { domEvidence } : {}),
    ...(accessibilityEvidence ? { accessibilityEvidence } : {}),
    ...(computedStyleEvidence ? { computedStyleEvidence } : {}),
    ...(measurementEvidence ? { measurementEvidence } : {}),
    ...(interactionTrace ? { interactionTrace } : {}),
    remediation,
    sourceMapping,
    provenance,
    completeness: {
      status: completenessStatus,
      unavailableReasons,
      isHistoricalFallback: Boolean(input.isHistoricalFallback),
      optionalUnavailable: ['Original application source mapping unavailable'],
    },
  };
}
