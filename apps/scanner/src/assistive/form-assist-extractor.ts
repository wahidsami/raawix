import { JSDOM } from 'jsdom';
import { createHash } from 'node:crypto';
import type { VisionFinding } from '@raawi-x/core';
import { config } from '../config.js';
import { StructuredLogger } from '../utils/logger.js';
import { GeminiVisionProvider } from '../vision/gemini-provider.js';
import { OpenAIVisionProvider } from '../vision/openai-vision-provider.js';
import type { IVisionProvider } from '../vision/vision-provider.interface.js';
import type { PageArtifact } from '@raawi-x/core';
import { sanitizeAccessibleName } from './label-sanitizer.js';

/**
 * Form Assist Plan - Structured form metadata for widget guidance
 */
export interface FormAssistPlan {
  formId: string;
  stepIndex?: number;
  stepTitle?: { en?: string; ar?: string };
  scopeSelector?: string; // container for the step/form
  fields: FormField[];
  uploads: FormUpload[];
  actions: FormAction[];
}

export interface FormField {
  key: string; // stable id (hash of selector + label)
  selector: string; // CSS selector to focus/fill
  tag: 'input' | 'select' | 'textarea' | 'button';
  inputType?: string; // text/email/tel/number/password/date/...
  role?: string;
  required: boolean;
  inferredRequired?: boolean; // Mission 05.10-B: Visual requirement observation without altering DOM required
  disabled?: boolean;
  label: { en?: string; ar?: string }; // best label
  candidateLabel?: string; // Mission 05.10-B: Clean candidate accessible name
  remediationEligible?: boolean; // Mission 05.10-B: Flag if safe for auto-remediation
  labelSource: 'dom' | 'aria' | 'vision' | 'gemini' | 'openai' | 'override';
  hint?: { en?: string; ar?: string }; // placeholder/help text summarized
  validation?: {
    pattern?: string;
    min?: number;
    max?: number;
    minLength?: number;
    maxLength?: number;
  };
}

export interface FormUpload {
  key: string;
  selector: string; // input[type=file]
  required?: boolean;
  label: { en?: string; ar?: string };
  acceptedTypes?: string; // accept attr
  hint?: { en?: string; ar?: string }; // e.g., "Upload ID copy"
}

export interface FormAction {
  key: string;
  selector: string;
  type: 'next' | 'back' | 'save' | 'submit' | 'login' | 'verify';
  label: { en?: string; ar?: string };
  intent?: { en?: string; ar?: string }; // e.g., "Proceed to next step"
}

/**
 * Extract form assist plans from DOM (Layer 1)
 * Optionally enriched with Vision (Layer 2) and Gemini/OpenAI (Layer 3)
 */
export class FormAssistExtractor {
  private logger: StructuredLogger;
  private visionProvider?: IVisionProvider;
  private scanId?: string;

  constructor(scanId?: string, provider?: IVisionProvider) {
    this.logger = new StructuredLogger(scanId);
    this.scanId = scanId;

    if (provider) {
      this.visionProvider = provider;
      return;
    }

    const providerSelection = config.aiProvider;
    if (providerSelection === 'openai') {
      if (OpenAIVisionProvider.isEnabled()) {
        this.visionProvider = new OpenAIVisionProvider(undefined, this.scanId);
      }
    } else if (providerSelection === 'gemini') {
      if (GeminiVisionProvider.isEnabled()) {
        this.visionProvider = new GeminiVisionProvider(this.scanId);
      }
    } else {
      // Legacy fallback
      if (GeminiVisionProvider.isEnabled()) {
        this.visionProvider = new GeminiVisionProvider(this.scanId);
      } else if (OpenAIVisionProvider.isEnabled()) {
        this.visionProvider = new OpenAIVisionProvider(undefined, this.scanId);
      }
    }
  }

  /**
   * Extract form assist plans from page
   */
  async extractForms(
    document: Document,
    visionFindings: VisionFinding[],
    artifact: PageArtifact
  ): Promise<FormAssistPlan[]> {
    const forms: FormAssistPlan[] = [];
    const seenFieldSelectors = new Set<string>();

    // 1. Detect <form> elements
    const formElements = document.querySelectorAll('form');
    for (const form of Array.from(formElements)) {
      const formPlan = await this.extractFormPlan(form, document, visionFindings, artifact);
      if (formPlan) {
        forms.push(formPlan);
        for (const field of formPlan.fields) {
          seenFieldSelectors.add(field.selector);
        }
      }
    }

    // 2. Detect form-like containers (>=3 orphan inputs within semantic container)
    const formLikeContainers = this.findFormLikeContainers(document);
    for (const container of formLikeContainers) {
      // Skip if already inside a form
      if (container.closest('form')) continue;

      const formPlan = await this.extractFormPlanFromContainer(
        container,
        document,
        visionFindings,
        artifact
      );
      if (formPlan) {
        // Discard fields that were already captured in native forms
        formPlan.fields = formPlan.fields.filter(f => !seenFieldSelectors.has(f.selector));
        if (formPlan.fields.length > 0 || formPlan.uploads.length > 0) {
          forms.push(formPlan);
          for (const field of formPlan.fields) {
            seenFieldSelectors.add(field.selector);
          }
        }
      }
    }

    return forms;
  }

  /**
   * Extract form plan from <form> element
   */
  private async extractFormPlan(
    form: HTMLFormElement,
    document: Document,
    visionFindings: VisionFinding[],
    artifact: PageArtifact
  ): Promise<FormAssistPlan | null> {
    const formId = this.generateFormId(form);
    const scopeSelector = this.generateSelector(form);

    // Detect stepper UI
    const stepInfo = this.detectStepper(form);

    // Extract fields
    const fields = await this.extractFields(form, document, visionFindings, artifact);

    // Extract uploads
    const uploads = this.extractUploads(form, document);

    // Extract actions
    const actions = this.extractActions(form, document);

    if (fields.length === 0 && uploads.length === 0) {
      return null; // Skip empty forms
    }

    return {
      formId,
      stepIndex: stepInfo?.stepIndex,
      stepTitle: stepInfo?.stepTitle,
      scopeSelector,
      fields,
      uploads,
      actions,
    };
  }

  /**
   * Extract form plan from form-like container
   */
  private async extractFormPlanFromContainer(
    container: HTMLElement,
    document: Document,
    visionFindings: VisionFinding[],
    artifact: PageArtifact
  ): Promise<FormAssistPlan | null> {
    const formId = this.generateFormId(container);
    const scopeSelector = this.generateSelector(container);

    // Detect stepper UI
    const stepInfo = this.detectStepper(container);

    // Extract fields
    const fields = await this.extractFields(container, document, visionFindings, artifact);

    // Extract uploads
    const uploads = this.extractUploads(container, document);

    // Extract actions (including nearby buttons)
    const actions = this.extractActions(container, document);

    if (fields.length === 0 && uploads.length === 0) {
      return null; // Skip empty containers
    }

    return {
      formId,
      stepIndex: stepInfo?.stepIndex,
      stepTitle: stepInfo?.stepTitle,
      scopeSelector,
      fields,
      uploads,
      actions,
    };
  }

  /**
   * Find form-like containers (>=3 orphan inputs within semantic container)
   * Excludes containers enclosing native <form> elements and deduplicates nested containers.
   */
  private findFormLikeContainers(document: Document): HTMLElement[] {
    const semanticContainers = Array.from(document.querySelectorAll(
      'div, section, article, main, [role="form"], [role="application"]'
    )) as HTMLElement[];

    // Candidate containers must contain >= 3 inputs that are NOT inside a native <form>
    const candidates: HTMLElement[] = [];
    for (const container of semanticContainers) {
      // If container contains any <form>, skip it because native form takes precedence
      if (container.querySelector('form')) continue;
      // Skip if container itself is inside a form
      if (container.closest('form')) continue;

      const orphanInputs = Array.from(container.querySelectorAll('input, textarea, select'))
        .filter((input) => {
          const type = (input as HTMLInputElement).type?.toLowerCase();
          return type !== 'submit' && type !== 'button' && type !== 'hidden' && type !== 'reset';
        });

      if (orphanInputs.length >= 3) {
        candidates.push(container);
      }
    }

    // Deduplicate nested containers: if container A contains container B and both are candidates,
    // keep only the innermost container B (most specific scope)
    const deduplicated: HTMLElement[] = [];
    for (const cand of candidates) {
      const hasDeeperDescendantCandidate = candidates.some((other) => other !== cand && cand.contains(other));
      if (!hasDeeperDescendantCandidate) {
        deduplicated.push(cand);
      }
    }

    return deduplicated;
  }

  /**
   * Detect stepper UI (multi-step forms)
   */
  private detectStepper(element: Element): { stepIndex?: number; stepTitle?: { en?: string; ar?: string } } | null {
    // Check for aria-current="step"
    const currentStep = element.querySelector('[aria-current="step"]');
    if (currentStep) {
      const stepText = currentStep.textContent?.trim() || '';
      const stepMatch = stepText.match(/(\d+)/);
      const stepIndex = stepMatch ? parseInt(stepMatch[1], 10) : undefined;

      return {
        stepIndex,
        stepTitle: stepText ? { en: stepText } : undefined,
      };
    }

    // Check for step/progress/wizard classes
    const stepClasses = ['step', 'progress', 'wizard', 'stepper'];
    for (const className of stepClasses) {
      const stepElement = element.querySelector(`[class*="${className}"]`);
      if (stepElement) {
        const stepText = stepElement.textContent?.trim() || '';
        const stepMatch = stepText.match(/(\d+)/);
        const stepIndex = stepMatch ? parseInt(stepMatch[1], 10) : undefined;

        return {
          stepIndex,
          stepTitle: stepText ? { en: stepText } : undefined,
        };
      }
    }

    return null;
  }

  /**
   * Extract fields from form/container
   */
  private async extractFields(
    container: Element,
    document: Document,
    visionFindings: VisionFinding[],
    artifact: PageArtifact
  ): Promise<FormField[]> {
    const fields: FormField[] = [];
    const inputs = container.querySelectorAll('input, select, textarea');

    for (const input of Array.from(inputs)) {
      const tag = input.tagName.toLowerCase() as 'input' | 'select' | 'textarea' | 'button';
      const type = (input as HTMLInputElement).type || '';

      // Skip submit, button, hidden, reset
      if (type === 'submit' || type === 'button' || type === 'hidden' || type === 'reset') {
        continue;
      }

      const selector = this.generateSelector(input);

      // Determine strictly DOM required
      const required = this.isRequired(input);

      // Determine disabled
      const disabled = input.hasAttribute('disabled') ||
        input.getAttribute('aria-disabled') === 'true';

      // Check if control already has an authored accessible name
      const hasAuthored = this.hasAuthoredAccessibleName(input, document);

      // Extract label (priority: label[for] > aria-label > aria-labelledby > nearest label > placeholder)
      let label: { en?: string; ar?: string } | undefined;
      let labelSource: 'dom' | 'aria' | 'vision' | 'gemini' | 'openai' | 'override' = 'dom';
      let rawCandidateForInference = '';

      // Priority 1: <label for=...>
      if (input.id) {
        const labelElement = document.querySelector(`label[for="${input.id}"]`);
        if (labelElement && labelElement.textContent) {
          label = { en: labelElement.textContent.trim() };
          labelSource = 'dom';
          rawCandidateForInference = label.en || '';
        }
      }

      // Priority 2: aria-label
      if (!label) {
        const ariaLabel = input.getAttribute('aria-label');
        if (ariaLabel && ariaLabel.trim()) {
          label = { en: ariaLabel.trim() };
          labelSource = 'aria';
          rawCandidateForInference = label.en || '';
        }
      }

      // Priority 3: aria-labelledby
      if (!label) {
        const ariaLabelledBy = input.getAttribute('aria-labelledby');
        if (ariaLabelledBy) {
          const labelElement = document.getElementById(ariaLabelledBy);
          if (labelElement && labelElement.textContent) {
            label = { en: labelElement.textContent.trim() };
            labelSource = 'aria';
            rawCandidateForInference = label.en || '';
          }
        }
      }

      // Priority 4: Nearest label-like element
      if (!label) {
        const nearestLabel = this.findNearestLabel(input);
        if (nearestLabel) {
          rawCandidateForInference = nearestLabel;
          const sanitized = sanitizeAccessibleName(nearestLabel);
          label = { en: sanitized || nearestLabel };
          labelSource = 'dom';
        }
      }

      // Priority 5: Placeholder (weak label)
      if (!label && (input as HTMLInputElement).placeholder) {
        const ph = (input as HTMLInputElement).placeholder;
        rawCandidateForInference = ph;
        label = { en: ph };
        labelSource = 'dom';
      }

      // Vision enrichment (if label missing or garbage)
      if ((!label || !label.en || label.en.length < 2) && visionFindings.length > 0) {
        const visionLabel = this.findVisionLabel(input, visionFindings);
        if (visionLabel) {
          rawCandidateForInference = visionLabel;
          const sanitized = sanitizeAccessibleName(visionLabel);
          label = { en: sanitized || visionLabel };
          labelSource = 'vision';
        }
      }

      // AI Vision enrichment (if still missing and Vision Provider enabled)
      if ((!label || !label.en || label.en.length < 2) && this.visionProvider && artifact.screenshotPath) {
        try {
          const aiLabel = await this.enrichFieldLabelWithVision(input, artifact);
          if (aiLabel) {
            rawCandidateForInference = aiLabel.en || '';
            const sanitizedEn = aiLabel.en ? sanitizeAccessibleName(aiLabel.en) : undefined;
            label = {
              en: sanitizedEn || aiLabel.en,
              ar: aiLabel.ar,
            };
            labelSource = this.visionProvider.providerName === 'openai' ? 'openai' : 'gemini';
          }
        } catch (error) {
          this.logger.warn('AI field label enrichment failed', {
            selector,
            error: error instanceof Error ? error.message : 'Unknown error',
          });
        }
      }

      // Infer required status from visual cues (asterisks) without altering DOM required
      const inferredRequired = this.inferRequired(input, rawCandidateForInference);

      // Clean candidate label for remediation
      const candidateLabel = label?.en ? sanitizeAccessibleName(label.en) : undefined;

      // Safe for auto-remediation if it genuinely lacks an authored accessible name
      // and has a valid, clean candidate label of >= 2 characters
      const remediationEligible = !hasAuthored && Boolean(candidateLabel && candidateLabel.length >= 2);

      // Extract hint (placeholder or help text)
      let hint: { en?: string; ar?: string } | undefined;
      const placeholder = (input as HTMLInputElement).placeholder;
      if (placeholder && placeholder !== label?.en) {
        hint = { en: placeholder };
      }

      // Extract validation
      const validation: FormField['validation'] = {};
      const pattern = input.getAttribute('pattern');
      if (pattern) validation.pattern = pattern;

      const min = input.getAttribute('min');
      if (min) validation.min = parseFloat(min);

      const max = input.getAttribute('max');
      if (max) validation.max = parseFloat(max);

      const minLength = input.getAttribute('minlength');
      if (minLength) validation.minLength = parseInt(minLength, 10);

      const maxLength = input.getAttribute('maxlength');
      if (maxLength) validation.maxLength = parseInt(maxLength, 10);

      // Generate stable key
      const key = this.generateFieldKey(selector, label?.en || '');

      fields.push({
        key,
        selector,
        tag,
        inputType: type || undefined,
        role: input.getAttribute('role') || undefined,
        required,
        inferredRequired: inferredRequired || undefined,
        candidateLabel,
        remediationEligible,
        disabled,
        label: label || { en: 'Unlabeled field' },
        labelSource,
        hint,
        validation: Object.keys(validation).length > 0 ? validation : undefined,
      });
    }

    return fields;
  }

  /**
   * Extract uploads from form/container
   */
  private extractUploads(container: Element, document: Document): FormUpload[] {
    const uploads: FormUpload[] = [];
    const fileInputs = container.querySelectorAll('input[type="file"]');

    for (const input of Array.from(fileInputs)) {
      const selector = this.generateSelector(input);
      const required = this.isRequired(input);
      const acceptedTypes = input.getAttribute('accept') || undefined;

      // Extract label
      let label: { en?: string; ar?: string } | undefined;

      if (input.id) {
        const labelElement = document.querySelector(`label[for="${input.id}"]`);
        if (labelElement && labelElement.textContent) {
          label = { en: labelElement.textContent.trim() };
        }
      }

      if (!label) {
        const ariaLabel = input.getAttribute('aria-label');
        if (ariaLabel && ariaLabel.trim()) {
          label = { en: ariaLabel.trim() };
        }
      }

      if (!label) {
        const nearestLabel = this.findNearestLabel(input);
        if (nearestLabel) {
          label = { en: nearestLabel };
        }
      }

      // Extract hint (nearby text)
      const hint = this.findUploadHint(input);

      const key = this.generateFieldKey(selector, label?.en || '');

      uploads.push({
        key,
        selector,
        required,
        label: label || { en: 'File upload' },
        acceptedTypes,
        hint,
      });
    }

    return uploads;
  }

  /**
   * Extract actions (buttons) from form/container
   */
  private extractActions(container: Element, document: Document): FormAction[] {
    const actions: FormAction[] = [];

    // Find submit buttons in form
    const submitButtons = container.querySelectorAll('button[type="submit"], input[type="submit"]');

    // Also find nearby primary CTA buttons
    const nearbyButtons = this.findNearbyActionButtons(container);

    const allButtons = new Set([...Array.from(submitButtons), ...nearbyButtons]);

    for (const button of allButtons) {
      const selector = this.generateSelector(button);
      const tag = button.tagName.toLowerCase();
      const type = (button as HTMLInputElement).type || '';
      const role = button.getAttribute('role');

      // Determine action type
      let actionType: FormAction['type'] = 'submit';
      if (type === 'submit' || tag === 'button' && button.textContent?.toLowerCase().includes('submit')) {
        actionType = 'submit';
      } else if (button.textContent?.toLowerCase().includes('next') ||
        button.getAttribute('aria-label')?.toLowerCase().includes('next')) {
        actionType = 'next';
      } else if (button.textContent?.toLowerCase().includes('back') ||
        button.getAttribute('aria-label')?.toLowerCase().includes('back')) {
        actionType = 'back';
      } else if (button.textContent?.toLowerCase().includes('save')) {
        actionType = 'save';
      } else if (button.textContent?.toLowerCase().includes('login') ||
        button.textContent?.toLowerCase().includes('sign in')) {
        actionType = 'login';
      } else if (button.textContent?.toLowerCase().includes('verify')) {
        actionType = 'verify';
      }

      // Extract label
      const label = this.getAccessibleName(button);
      const intent = this.inferActionIntent(button, label);

      const key = this.generateFieldKey(selector, label);

      actions.push({
        key,
        selector,
        type: actionType,
        label: { en: label },
        intent: intent ? { en: intent } : undefined,
      });
    }

    return actions;
  }

  /**
   * Find nearest label-like element (handling checkboxes, fake-labels, sibling spans)
   */
  private findNearestLabel(element: Element): string | null {
    // Check parent label
    const parentLabel = element.closest('label');
    if (parentLabel && parentLabel.textContent) {
      const text = parentLabel.textContent.trim();
      if (text) return text;
    }

    const type = (element as HTMLInputElement).type?.toLowerCase() || '';

    // Checkbox and radio buttons typically have their label text in the NEXT sibling
    if (type === 'checkbox' || type === 'radio') {
      let next = element.nextElementSibling;
      while (next) {
        const nextTag = next.tagName.toLowerCase();
        if (
          nextTag === 'label' ||
          nextTag === 'span' ||
          nextTag === 'p' ||
          nextTag === 'div' ||
          next.hasAttribute('data-i18n') ||
          next.classList.contains('fake-label') ||
          next.classList.contains('label')
        ) {
          const text = next.textContent?.trim();
          if (text && text.length > 0) {
            return text;
          }
        }
        next = next.nextElementSibling;
      }
    }

    // For standard inputs/selects/textareas: check preceding siblings
    let sibling = element.previousElementSibling;
    while (sibling) {
      const sibTag = sibling.tagName.toLowerCase();
      if (
        sibTag === 'label' ||
        sibTag === 'span' ||
        sibTag === 'p' ||
        sibling.classList.contains('fake-label') ||
        sibling.classList.contains('label') ||
        sibling.classList.contains('form-label')
      ) {
        const text = sibling.textContent?.trim();
        if (text && text.length > 0) {
          return text;
        }
      }
      sibling = sibling.previousElementSibling;
    }

    // Check parent's previous sibling
    const parent = element.parentElement;
    if (parent) {
      let parentSibling = parent.previousElementSibling;
      while (parentSibling) {
        const label = parentSibling.querySelector('label, .fake-label, .form-label, [class*="label"]');
        if (label && label.textContent) {
          const text = label.textContent.trim();
          if (text) return text;
        }
        parentSibling = parentSibling.previousElementSibling;
      }
    }

    return null;
  }

  /**
   * Find vision label for field
   */
  private findVisionLabel(element: Element, visionFindings: VisionFinding[]): string | null {
    const selector = this.generateSelector(element);

    for (const finding of visionFindings) {
      if (finding.correlatedSelector === selector && finding.detectedText) {
        return finding.detectedText;
      }
    }

    return null;
  }

  /**
   * Enrich field label with Vision AI (for unlabeled/ambiguous fields)
   */
  private async enrichFieldLabelWithVision(
    element: Element,
    artifact: PageArtifact
  ): Promise<{ en?: string; ar?: string } | null> {
    if (!this.visionProvider || !artifact.screenshotPath) {
      return null;
    }

    try {
      // Get nearby context
      const context = this.getFieldContext(element);
      const inputType = (element as HTMLInputElement).type || element.tagName.toLowerCase();

      // Call Vision provider with minimal context
      const prompt = `Analyze this form field and provide a clear, neutral label in English and Arabic.
Field type: ${inputType}
Nearby context: ${context}
Provide only the label text, no explanations. Format: "English label | Arabic label"`;

      // For MVP, use full screenshot (in production, crop to field region)
      const result = await this.visionProvider.describeElement(
        artifact.screenshotPath,
        'form_field',
        context
      );

      if (result.description) {
        // Parse "English | Arabic" format
        const parts = result.description.split('|').map(s => s.trim());
        return {
          en: parts[0] || result.description,
          ar: parts[1],
        };
      }
    } catch (error) {
      // Non-fatal - return null
    }

    return null;
  }

  /**
   * Get field context (nearby text, container heading)
   */
  private getFieldContext(element: Element): string {
    const contextParts: string[] = [];

    // Find nearest heading
    let current: Element | null = element.parentElement;
    while (current && current !== element.ownerDocument.body) {
      const heading = current.querySelector('h1, h2, h3, h4, h5, h6');
      if (heading && heading.textContent) {
        contextParts.push(heading.textContent.trim());
        break;
      }
      current = current.parentElement;
    }

    // Find container label
    const container = element.closest('[role="group"], .form-group, .field-group');
    if (container) {
      const label = container.querySelector('label, .label, [class*="label"]');
      if (label && label.textContent) {
        contextParts.push(label.textContent.trim());
      }
    }

    return contextParts.join(' - ');
  }

  /**
   * Find upload hint (nearby text)
   */
  private findUploadHint(element: Element): { en?: string; ar?: string } | undefined {
    // Check for aria-describedby
    const describedBy = element.getAttribute('aria-describedby');
    if (describedBy) {
      const descElement = element.ownerDocument.getElementById(describedBy);
      if (descElement && descElement.textContent) {
        return { en: descElement.textContent.trim() };
      }
    }

    // Check for nearby help text
    const helpText = element.parentElement?.querySelector('.help-text, .hint, [class*="help"]');
    if (helpText && helpText.textContent) {
      return { en: helpText.textContent.trim() };
    }

    return undefined;
  }

  /**
   * Find nearby action buttons
   */
  private findNearbyActionButtons(container: Element): Element[] {
    const buttons: Element[] = [];

    // Check next sibling
    let sibling = container.nextElementSibling;
    if (sibling) {
      const submitBtn = sibling.querySelector('button[type="submit"], button.primary, button[class*="submit"]');
      if (submitBtn) {
        buttons.push(submitBtn);
      }
    }

    // Check parent's next sibling
    const parent = container.parentElement;
    if (parent) {
      let parentSibling = parent.nextElementSibling;
      if (parentSibling) {
        const submitBtn = parentSibling.querySelector('button[type="submit"], button.primary, button[class*="submit"]');
        if (submitBtn) {
          buttons.push(submitBtn);
        }
      }
    }

    return buttons;
  }

  /**
   * Check if field is strictly required in the DOM (HTML required or aria-required="true")
   */
  private isRequired(element: Element): boolean {
    if (element.hasAttribute('required')) return true;
    if (element.getAttribute('aria-required') === 'true') return true;
    return false;
  }

  /**
   * Infer if field is visually marked as required (e.g. asterisks in label or parent)
   * without mutating the DOM required attribute.
   */
  private inferRequired(element: Element, candidateLabel?: string): boolean {
    if (this.isRequired(element)) return true;
    if (candidateLabel && candidateLabel.includes('*')) return true;
    const parent = element.parentElement;
    if (parent && parent.textContent && parent.textContent.includes('*')) return true;
    return false;
  }

  /**
   * Check if element has an authored accessible name according to DOM/WCAG rules
   */
  public hasAuthoredAccessibleName(element: Element, document: Document): boolean {
    // 1. Explicit <label for="id"> with non-empty text
    if (element.id) {
      const label = document.querySelector(`label[for="${element.id}"]`);
      if (label && label.textContent && label.textContent.trim().length > 0) {
        return true;
      }
    }

    // 2. Enclosing <label> with non-empty text
    const parentLabel = element.closest('label');
    if (parentLabel && parentLabel.textContent && parentLabel.textContent.trim().length > 0) {
      return true;
    }

    // 3. aria-label present and non-empty
    const ariaLabel = element.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim().length > 0) {
      return true;
    }

    // 4. aria-labelledby pointing to element(s) with text
    const ariaLabelledBy = element.getAttribute('aria-labelledby');
    if (ariaLabelledBy) {
      const ids = ariaLabelledBy.split(/\s+/);
      const hasReferencedText = ids.some((id) => {
        const refEl = document.getElementById(id);
        return refEl && refEl.textContent && refEl.textContent.trim().length > 0;
      });
      if (hasReferencedText) return true;
    }

    // 5. title attribute
    const title = element.getAttribute('title');
    if (title && title.trim().length > 0) {
      return true;
    }

    return false;
  }

  /**
   * Get accessible name
   */
  private getAccessibleName(element: Element): string {
    // aria-label
    const ariaLabel = element.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();

    // aria-labelledby
    const ariaLabelledBy = element.getAttribute('aria-labelledby');
    if (ariaLabelledBy) {
      const labelElement = element.ownerDocument.getElementById(ariaLabelledBy);
      if (labelElement && labelElement.textContent) {
        return labelElement.textContent.trim();
      }
    }

    // text content
    const textContent = element.textContent?.trim();
    if (textContent) return textContent;

    // title attribute
    const title = element.getAttribute('title');
    if (title && title.trim()) return title.trim();

    return 'Unlabeled';
  }

  /**
   * Infer action intent
   */
  private inferActionIntent(element: Element, accessibleName: string): string | null {
    const text = accessibleName.toLowerCase();

    if (text.includes('next') || text.includes('continue')) {
      return 'Proceed to next step';
    }
    if (text.includes('back') || text.includes('previous')) {
      return 'Go back to previous step';
    }
    if (text.includes('save')) {
      return 'Save current progress';
    }
    if (text.includes('submit') || text.includes('send')) {
      return 'Submit form';
    }
    if (text.includes('login') || text.includes('sign in')) {
      return 'Sign in to account';
    }
    if (text.includes('verify')) {
      return 'Verify information';
    }

    return null;
  }

  /**
   * Generate stable selector
   */
  private generateSelector(element: Element): string {
    // Try id first
    if (element.id) {
      return `#${element.id}`;
    }

    // Try data-testid
    const testId = element.getAttribute('data-testid');
    if (testId) {
      return `[data-testid="${testId}"]`;
    }

    // Try class names
    const classes = Array.from(element.classList).filter(c => c.length > 0);
    if (classes.length > 0) {
      return `.${classes.join('.')}`;
    }

    // Fallback to tag + position
    const tagName = element.tagName.toLowerCase();
    const parent = element.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(c => c.tagName === element.tagName);
      const index = siblings.indexOf(element);
      if (index >= 0 && siblings.length > 1) {
        return `${tagName}:nth-of-type(${index + 1})`;
      }
    }

    return tagName;
  }

  /**
   * Generate form ID
   */
  private generateFormId(element: Element): string {
    if (element.id) {
      return `form_${element.id}`;
    }

    const selector = this.generateSelector(element);
    const hash = createHash('sha256').update(selector).digest('hex').substring(0, 8);
    return `form_${hash}`;
  }

  /**
   * Generate stable field key
   */
  private generateFieldKey(selector: string, label: string): string {
    const keyStr = `${selector}:${label}`;
    return createHash('sha256').update(keyStr).digest('hex').substring(0, 16);
  }
}

