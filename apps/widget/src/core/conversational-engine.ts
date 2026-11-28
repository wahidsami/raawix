/**
 * Conversational Website Intelligence & Semantic Retrieval Engine
 * Mission 05: Conversational Website Intelligence & Semantic Navigation
 *
 * Implements deterministic-first intent parsing, semantic content retrieval,
 * context tracking (with follow-up resolution like "it", "second card", "its button"),
 * form intelligence, ambiguity clarification, and safe action execution.
 */

import type { SemanticNode, SemanticPageModel, CardMetadata } from './semantic-page-model';
import type { NavigationCoordinator } from './navigation-coordinator';
import type { SpeechReader } from './speech-reader';
import type { SafeActionDispatcher, SafeActionType } from './conversational-actions';
import { normalizeVoiceText } from './arabic-text-normalizer';

export type ConversationalIntent =
  | 'FIND_CONTENT'
  | 'NAVIGATE_TO'
  | 'EXPLAIN_ELEMENT'
  | 'EXPLAIN_SECTION'
  | 'READ_CONTENT'
  | 'READ_DESCRIPTION'
  | 'SUMMARIZE_PAGE'
  | 'SUMMARIZE_SECTION'
  | 'ANSWER_QUESTION'
  | 'FORM_REQUIREMENTS'
  | 'NEXT_CONTENT'
  | 'PREVIOUS_CONTENT'
  | 'CLARIFY'
  | 'UNSUPPORTED';

export interface ConversationalTarget {
  node: SemanticNode;
  cardData?: CardMetadata;
  title: string;
  type: string;
  element?: HTMLElement;
  actionElement?: HTMLElement;
  actionText?: string;
  description?: string;
}

export interface ConversationTurnResult {
  intent: ConversationalIntent;
  answer: string;
  target?: ConversationalTarget;
  requiresClarification: boolean;
  clarificationPrompt?: string;
  confidence: number;
  groundingSources: string[];
  suggestedAction: SafeActionType;
}

export interface ConversationContextState {
  currentUrl: string;
  lastDiscussedTarget: ConversationalTarget | null;
  recentIntent: ConversationalIntent | null;
  recentQuery: string | null;
  turnCount: number;
}

export class ConversationalEngine {
  private model: SemanticPageModel | null = null;
  private coordinator?: NavigationCoordinator;
  private speechReader?: SpeechReader;
  private actionDispatcher: SafeActionDispatcher;
  private apiUrl: string = '';
  private entityCode: string = '';
  private locale: 'ar' | 'en' = 'ar';

  private context: ConversationContextState = {
    currentUrl: typeof window !== 'undefined' ? window.location.href : '',
    lastDiscussedTarget: null,
    recentIntent: null,
    recentQuery: null,
    turnCount: 0,
  };

  constructor(options?: {
    model?: SemanticPageModel | null;
    coordinator?: NavigationCoordinator;
    speechReader?: SpeechReader;
    actionDispatcher?: SafeActionDispatcher;
    apiUrl?: string;
    entityCode?: string;
    locale?: 'ar' | 'en';
  }) {
    this.model = options?.model ?? null;
    this.coordinator = options?.coordinator;
    this.speechReader = options?.speechReader;
    this.actionDispatcher = options?.actionDispatcher || ({} as SafeActionDispatcher);
    this.apiUrl = options?.apiUrl || '';
    this.entityCode = options?.entityCode || '';
    this.locale = options?.locale || 'ar';
  }

  public setSemanticModel(model: SemanticPageModel | null): void {
    this.model = model;
    this.reconcileContextWithDOM();
  }

  public setLocale(locale: 'ar' | 'en'): void {
    this.locale = locale;
  }

  public setApiUrl(url: string): void {
    this.apiUrl = url;
  }

  public setEntityCode(code: string): void {
    this.entityCode = code;
  }

  public getEntityCode(): string {
    return this.entityCode;
  }

  public setDependencies(deps: {
    coordinator?: NavigationCoordinator;
    speechReader?: SpeechReader;
    actionDispatcher?: SafeActionDispatcher;
  }): void {
    if (deps.coordinator) this.coordinator = deps.coordinator;
    if (deps.speechReader) this.speechReader = deps.speechReader;
    if (deps.actionDispatcher) this.actionDispatcher = deps.actionDispatcher;
  }

  public getContext(): ConversationContextState {
    return { ...this.context };
  }

  public resetContext(): void {
    this.context = {
      currentUrl: typeof window !== 'undefined' ? window.location.href : '',
      lastDiscussedTarget: null,
      recentIntent: null,
      recentQuery: null,
      turnCount: 0,
    };
  }

  /**
   * Reconciles context target references with live DOM.
   * If element was detached, clears target to avoid stale pointer navigation.
   */
  public reconcileContextWithDOM(documentRef: Document = document): void {
    if (typeof window !== 'undefined' && this.context.currentUrl !== window.location.href) {
      this.resetContext();
      return;
    }

    if (this.context.lastDiscussedTarget && this.context.lastDiscussedTarget.element) {
      const el = this.context.lastDiscussedTarget.element;
      if (!documentRef.contains(el) || el.isConnected === false) {
        // Try re-resolving by ID or title in fresh model
        const reResolved = this.reResolveTarget(this.context.lastDiscussedTarget, documentRef);
        this.context.lastDiscussedTarget = reResolved;
      }
    }
  }

  private reResolveTarget(prevTarget: ConversationalTarget, documentRef: Document): ConversationalTarget | null {
    if (!this.model) return null;
    if (prevTarget.node.id) {
      const fresh = this.model.nodes.find((n) => n.id === prevTarget.node.id);
      if (fresh && fresh.element && documentRef.contains(fresh.element)) {
        return {
          node: fresh,
          cardData: fresh.cardData,
          title: fresh.name || fresh.title || prevTarget.title,
          type: fresh.role || prevTarget.type,
          element: fresh.element,
          actionElement: fresh.cardData?.actionElement,
          actionText: fresh.cardData?.actionText,
          description: fresh.cardData?.description,
        };
      }
    }
    return null;
  }

  /**
   * Primary entry point for conversational interaction.
   * Runs local deterministic reasoning first, resolving context, ambiguity,
   * forms, and navigation targets.
   */
  public async handleQuery(
    rawQuery: string,
    options?: {
      executeAction?: boolean;
      documentRef?: Document;
    }
  ): Promise<ConversationTurnResult> {
    const doc = options?.documentRef || (typeof document !== 'undefined' ? document : ({} as Document));
    this.reconcileContextWithDOM(doc);

    const query = (rawQuery || '').trim();
    const isAr = this.locale === 'ar';

    if (!query) {
      return {
        intent: 'ANSWER_QUESTION',
        answer: isAr ? 'يرجى طرح سؤال أو تحديد أمر ترغب في معرفته.' : 'Please ask a question or specify what you would like to know.',
        requiresClarification: false,
        confidence: 0,
        groundingSources: [],
        suggestedAction: 'NONE',
      };
    }

    const norm = normalizeVoiceText(query);

    // 1. Safety Guard: Detect high-risk / unsupported requests (forms submission, payment, destructive actions)
    if (this.isUnsupportedOrDangerousRequest(norm)) {
      const answer = isAr
        ? 'لأسباب أمنية، لا يقوم راوي بإرسال النماذج أو تنفيذ المعاملات المالية تلقائياً. يمكنك الانتقال إلى النموذج ومراجعته بنفسك.'
        : 'For security and safety, Raawi does not automatically submit forms, make payments, or execute actions with real-world consequences. You can navigate to the form and review it yourself.';
      return {
        intent: 'UNSUPPORTED',
        answer,
        requiresClarification: false,
        confidence: 1.0,
        groundingSources: [],
        suggestedAction: 'NONE',
      };
    }

    // 2. Form Intelligence: Requirements, mandatory fields, field explanations
    const formResult = this.resolveFormRequirements(norm);
    if (formResult) {
      this.updateContext('FORM_REQUIREMENTS', query, formResult.target);
      if (options?.executeAction && formResult.suggestedAction !== 'NONE' && this.actionDispatcher) {
        this.actionDispatcher.executeSafeAction(formResult.suggestedAction, formResult.target?.node, {
          spokenAnnouncement: formResult.answer,
          locale: this.locale,
          documentRef: doc,
        });
      }
      return formResult;
    }

    // 3. Follow-up & Pronoun Resolution ("it", "second card", "its button", "read its description")
    const followUpResult = this.resolveFollowUpQuery(norm, query);
    if (followUpResult) {
      this.updateContext(followUpResult.intent, query, followUpResult.target);
      if (options?.executeAction && followUpResult.suggestedAction !== 'NONE' && this.actionDispatcher) {
        this.actionDispatcher.executeSafeAction(followUpResult.suggestedAction, followUpResult.target?.node, {
          spokenAnnouncement: followUpResult.answer,
          locale: this.locale,
          documentRef: doc,
        });
      }
      return followUpResult;
    }

    // 4. Ordinal Card / Service Queries ("explain second card", "read description of 2nd card")
    const ordinalCardResult = this.resolveOrdinalCardQuery(norm);
    if (ordinalCardResult) {
      this.updateContext(ordinalCardResult.intent, query, ordinalCardResult.target);
      if (options?.executeAction && ordinalCardResult.suggestedAction !== 'NONE' && this.actionDispatcher) {
        this.actionDispatcher.executeSafeAction(ordinalCardResult.suggestedAction, ordinalCardResult.target?.node, {
          spokenAnnouncement: ordinalCardResult.answer,
          locale: this.locale,
          documentRef: doc,
        });
      }
      return ordinalCardResult;
    }

    // 5. Element & Control Explanations ("what does this button do?", "explain this button")
    const elementExplainResult = this.resolveElementExplanation(norm);
    if (elementExplainResult) {
      this.updateContext('EXPLAIN_ELEMENT', query, elementExplainResult.target);
      if (options?.executeAction && elementExplainResult.suggestedAction !== 'NONE' && this.actionDispatcher) {
        this.actionDispatcher.executeSafeAction(elementExplainResult.suggestedAction, elementExplainResult.target?.node, {
          spokenAnnouncement: elementExplainResult.answer,
          locale: this.locale,
          documentRef: doc,
        });
      }
      return elementExplainResult;
    }

    // 6. Page & Section Summarization ("summarize this page", "what is this page offering")
    const summaryResult = this.resolvePageSummary(norm);
    if (summaryResult) {
      this.updateContext('SUMMARIZE_PAGE', query, undefined);
      if (options?.executeAction && summaryResult.suggestedAction !== 'NONE' && this.actionDispatcher) {
        this.actionDispatcher.executeSafeAction(summaryResult.suggestedAction, undefined, {
          spokenAnnouncement: summaryResult.answer,
          locale: this.locale,
          documentRef: doc,
        });
      }
      return summaryResult;
    }

    // 7. Content Retrieval & Navigation ("where is refund policy", "take me to registration", "find eligibility")
    const retrievalResult = this.resolveContentRetrieval(norm, query);
    if (retrievalResult) {
      this.updateContext(retrievalResult.intent, query, retrievalResult.target);
      if (options?.executeAction && retrievalResult.suggestedAction !== 'NONE' && this.actionDispatcher) {
        this.actionDispatcher.executeSafeAction(retrievalResult.suggestedAction, retrievalResult.target?.node, {
          spokenAnnouncement: retrievalResult.answer,
          locale: this.locale,
          documentRef: doc,
        });
      }
      return retrievalResult;
    }

    // 8. Fallback: Honest Missing Information Statement (never hallucinate!)
    const missingAnswer = isAr
      ? `لم يتم العثور على معلومات حول "${query}" في محتوى هذه الصفحة الحالية.`
      : `Information regarding "${query}" was not found in the content of this current page.`;

    const fallbackResult: ConversationTurnResult = {
      intent: 'ANSWER_QUESTION',
      answer: missingAnswer,
      requiresClarification: false,
      confidence: 0.2,
      groundingSources: [],
      suggestedAction: 'NONE',
    };

    this.updateContext('ANSWER_QUESTION', query, undefined);
    return fallbackResult;
  }

  private updateContext(intent: ConversationalIntent, query: string, target?: ConversationalTarget | null): void {
    this.context.recentIntent = intent;
    this.context.recentQuery = query;
    this.context.turnCount += 1;
    if (target) {
      this.context.lastDiscussedTarget = target;
    }
  }

  // =========================================================================
  // Guard: Unsupported & Dangerous Actions
  // =========================================================================
  private isUnsupportedOrDangerousRequest(norm: string): boolean {
    const dangerousPatterns = [
      'ارسل النموذج',
      'إرسال النموذج',
      'ارسال النموذج',
      'قدم الطلب',
      'تقديم الطلب',
      'ادفع',
      'سداد',
      'شراء',
      'اشتر',
      'احذف حسابي',
      'حذف البيانات',
      'نفذ كود',
      'تشغيل سكريبت',
      'submit form',
      'submit application',
      'send form',
      'make payment',
      'pay now',
      'buy now',
      'checkout cart',
      'delete account',
      'execute script',
    ];

    return dangerousPatterns.some((p) => {
      const normP = normalizeVoiceText(p);
      return normP ? norm.includes(normP) : false;
    });
  }

  // =========================================================================
  // Form Intelligence
  // =========================================================================
  private resolveFormRequirements(norm: string): ConversationTurnResult | null {
    const isAr = this.locale === 'ar';
    const formKeywords = [
      'معلومات مطلوبة',
      'المعلومات المطلوبة',
      'معلومات مطلوبه',
      'المعلومات المطلوبه',
      'بيانات مطلوبة',
      'البيانات المطلوبة',
      'حقول الزامية',
      'حقول إلزامية',
      'الحقول الالزامية',
      'الحقول الإلزامية',
      'حقول اجبارية',
      'حقول إجبارية',
      'الحقول الاجبارية',
      'الحقول الإجبارية',
      'الزامية',
      'إلزامية',
      'اجبارية',
      'إجبارية',
      'ما الحقول',
      'متطلبات التقديم',
      'ما المطلوب للتقديم',
      'المطلوب للتقديم',
      'مطلوب للتقديم',
      'ماذا يتطلب النموذج',
      'اشرح حقل',
      'حقل التاريخ',
      'form requirements',
      'required fields',
      'mandatory fields',
      'information required',
      'what information',
      'required to apply',
      'mandatory',
      'what do i need',
      'explain the date field',
      'explain date field',
    ];

    const isFormQuery = formKeywords.some((k) => {
      const normK = normalizeVoiceText(k);
      return normK ? norm.includes(normK) : false;
    });
    if (!isFormQuery) return null;

    const formNode = this.model?.nodes.find((n) => n.role === 'form') || null;
    const formEl = formNode?.element as HTMLFormElement | null || (typeof document !== 'undefined' ? document.querySelector('form') : null);

    if (!formNode && !formEl) {
      return {
        intent: 'FORM_REQUIREMENTS',
        answer: isAr
          ? 'لا يوجد نموذج تعبئة بيانات مسجل في هذه الصفحة.'
          : 'There is no data input form found on this current page.',
        requiresClarification: false,
        confidence: 0.9,
        groundingSources: [],
        suggestedAction: 'NONE',
      };
    }

    // Specific field explanation: e.g. "date field" / "حقل التاريخ"
    if (norm.includes('تاريخ') || norm.includes('date')) {
      const dateInput = formEl?.querySelector('input[type="date"], input[name*="date"], input[id*="date"]');
      if (dateInput) {
        const label = this.extractInputLabel(dateInput);
        const reqStr = dateInput.hasAttribute('required') || dateInput.getAttribute('aria-required') === 'true'
          ? (isAr ? 'حقل إلزامي' : 'mandatory field')
          : (isAr ? 'حقل اختياري' : 'optional field');
        const answer = isAr
          ? `حقل التاريخ: "${label || 'تاريخ الميلاد أو المعاملة'}" (${reqStr}). يُقبل التاريخ بتنسيق اليوم، الشهر، والسنة.`
          : `Date field: "${label || 'Date'}" (${reqStr}). Accepts date in standard calendar format.`;
        return {
          intent: 'EXPLAIN_ELEMENT',
          answer,
          requiresClarification: false,
          confidence: 0.95,
          groundingSources: [label || 'Date Field'],
          suggestedAction: 'NONE',
        };
      }
    }

    // General Form Requirements Extraction
    const inputs = formEl ? Array.from(formEl.querySelectorAll('input:not([type="hidden"]), select, textarea')) : [];
    const requiredInputs = inputs.filter((el) => {
      const isReqAttr = el.hasAttribute('required');
      const isAriaReq = el.getAttribute('aria-required') === 'true';
      const label = this.extractInputLabel(el);
      const isStar = label.includes('*');
      return isReqAttr || isAriaReq || isStar;
    });

    const reqLabels = requiredInputs
      .map((el) => this.extractInputLabel(el).replace(/\*/g, '').trim())
      .filter((lbl) => lbl.length > 0);

    const answer = isAr
      ? reqLabels.length > 0
        ? `النموذج يتطلب تعبئة الحقول الإلزامية التالية: ${reqLabels.join('، ')}.`
        : 'النموذج متاح ولا يحتوي على حقول محددة كإلزامية.'
      : reqLabels.length > 0
        ? `The form requires the following mandatory fields: ${reqLabels.join(', ')}.`
        : 'The form is available and does not specify mandatory required fields.';

    return {
      intent: 'FORM_REQUIREMENTS',
      answer,
      target: formNode ? {
        node: formNode,
        title: formNode.name || 'Registration Form',
        type: 'form',
        element: formNode.element,
      } : undefined,
      requiresClarification: false,
      confidence: 0.95,
      groundingSources: reqLabels,
      suggestedAction: 'NAVIGATE_TARGET',
    };
  }

  private extractInputLabel(input: Element): string {
    const doc = input.ownerDocument || (typeof document !== 'undefined' ? document : null);
    const id = input.getAttribute('id');
    if (id && doc) {
      const labelEl = doc.querySelector(`label[for="${id}"]`);
      if (labelEl && labelEl.textContent) return labelEl.textContent.trim();
    }
    const parentLabel = input.closest('label');
    if (parentLabel && parentLabel.textContent) return parentLabel.textContent.trim();
    const ariaLabel = input.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();
    const placeholder = input.getAttribute('placeholder');
    if (placeholder) return placeholder.trim();
    const name = input.getAttribute('name');
    if (name) return name.trim();
    return id || 'حقل إدخال';
  }

  // =========================================================================
  // Follow-Up & Pronoun Resolution
  // =========================================================================
  private resolveFollowUpQuery(norm: string, rawQuery: string): ConversationTurnResult | null {
    const isAr = this.locale === 'ar';
    const target = this.context.lastDiscussedTarget;

    // Check if query is referencing the last entity:
    // e.g. "take me to it", "خذني إليها", "انتقل إليه"
    const isNavFollowUp =
      (norm.includes('خذني') || norm.includes('انتقل') || norm.includes('take me') || norm.includes('go to') || norm.includes('navigate') || norm.includes('move')) &&
      (norm.includes('اليها') || norm.includes('اليه') || norm.includes('it') || norm.includes('there') || norm.length < 15);

    if (isNavFollowUp) {
      if (!target) {
        return {
          intent: 'NAVIGATE_TO',
          answer: isAr
            ? 'لم يتم تحديد عنصر سابق للانتقال إليه. يرجى ذكر اسم القسم أو البطاقة.'
            : 'No prior entity was selected to navigate to. Please specify the section or card name.',
          requiresClarification: false,
          confidence: 0.4,
          groundingSources: [],
          suggestedAction: 'NONE',
        };
      }

      const answer = isAr ? `الانتقال إلى ${target.title}.` : `Navigating to ${target.title}.`;
      return {
        intent: 'NAVIGATE_TO',
        answer,
        target,
        requiresClarification: false,
        confidence: 0.95,
        groundingSources: [target.title],
        suggestedAction: 'NAVIGATE_TARGET',
      };
    }

    // e.g. "what does its button do?", "ماذا يفعل زرها؟", "ماذا يفعل هذا الزر؟"
    const isButtonFollowUp = norm.includes('زر') || norm.includes('button');

    if (isButtonFollowUp && target) {
      const btnText = target.actionText || target.cardData?.actionText || 'تقديم / متابعة';
      const answer = isAr
        ? `زر "${btnText}" في ${target.title} يُستخدم لبدء أو تنفيذ الإجراء الخاص بهذه الخدمة.`
        : `The "${btnText}" button in ${target.title} is used to initiate or proceed with this service action.`;

      return {
        intent: 'EXPLAIN_ELEMENT',
        answer,
        target,
        requiresClarification: false,
        confidence: 0.95,
        groundingSources: [target.title, btnText],
        suggestedAction: 'NONE',
      };
    }

    // e.g. "read its description", "اقرأ وصفها", "اقرأ الوصف"
    const isDescriptionFollowUp = norm.includes('وصف') || norm.includes('description');

    if (isDescriptionFollowUp && target) {
      const desc = target.description || target.cardData?.description || target.node.description || '';
      const answer = desc
        ? (isAr ? `وصف ${target.title}: ${desc}` : `Description of ${target.title}: ${desc}`)
        : (isAr ? `لا يتوفر وصف نصي إضافي لـ ${target.title}.` : `No additional text description available for ${target.title}.`);

      return {
        intent: 'READ_DESCRIPTION',
        answer,
        target,
        requiresClarification: false,
        confidence: 0.95,
        groundingSources: [target.title],
        suggestedAction: 'READ_TARGET',
      };
    }

    return null;
  }

  // =========================================================================
  // Ordinal Card Queries ("explain the second card", "read 2nd card's description")
  // =========================================================================
  private resolveOrdinalCardQuery(norm: string): ConversationTurnResult | null {
    const cards = this.model?.cards || this.model?.nodes.filter((n) => n.role === 'card') || [];
    if (cards.length === 0) return null;

    const isAr = this.locale === 'ar';
    let targetIndex = -1;

    const firstPatterns = ['البطاقة الاولى', 'البطاقة الأولى', 'الخدمة الاولى', 'الخدمة الأولى', 'first card', '1st card', 'بطاقة 1', 'خدمة 1'];
    const secondPatterns = ['البطاقة الثانية', 'الخدمة الثانية', 'second card', '2nd card', 'بطاقة 2', 'خدمة 2'];
    const thirdPatterns = ['البطاقة الثالثة', 'الخدمة الثالثة', 'third card', '3rd card', 'بطاقة 3', 'خدمة 3'];

    if (firstPatterns.some((p) => norm.includes(normalizeVoiceText(p)))) {
      targetIndex = 0;
    } else if (secondPatterns.some((p) => norm.includes(normalizeVoiceText(p)))) {
      targetIndex = 1;
    } else if (thirdPatterns.some((p) => norm.includes(normalizeVoiceText(p)))) {
      targetIndex = 2;
    }

    if (targetIndex < 0 || targetIndex >= cards.length) return null;

    const cardNode = cards[targetIndex];
    const cardData = cardNode.cardData || {
      title: cardNode.title || cardNode.name || `Card ${targetIndex + 1}`,
      description: cardNode.description || '',
      index: targetIndex + 1,
      total: cards.length,
    };

    const target: ConversationalTarget = {
      node: cardNode,
      cardData,
      title: cardData.title,
      type: 'card',
      element: cardNode.element,
      actionElement: cardData.actionElement,
      actionText: cardData.actionText,
      description: cardData.description,
    };

    // Sub-intent: Read description
    if (norm.includes('وصف') || norm.includes('description')) {
      const answer = isAr
        ? `وصف ${cardData.title}: ${cardData.description || 'لا يوجد وصف مفصل'}`
        : `Description of ${cardData.title}: ${cardData.description || 'No detailed description available'}`;
      return {
        intent: 'READ_DESCRIPTION',
        answer,
        target,
        requiresClarification: false,
        confidence: 0.95,
        groundingSources: [cardData.title],
        suggestedAction: 'READ_TARGET',
      };
    }

    // Sub-intent: Explain card
    const btnText = cardData.actionText ? (isAr ? `، ويحتوي على زر "${cardData.actionText}"` : `, containing a "${cardData.actionText}" button`) : '';
    const answer = isAr
      ? `البطاقة ${targetIndex + 1} هي "${cardData.title}". ${cardData.description || ''}${btnText}.`
      : `Card ${targetIndex + 1} is "${cardData.title}". ${cardData.description || ''}${btnText}.`;

    return {
      intent: 'EXPLAIN_SECTION',
      answer,
      target,
      requiresClarification: false,
      confidence: 0.95,
      groundingSources: [cardData.title],
      suggestedAction: 'READ_TARGET',
    };
  }

  // =========================================================================
  // Element Explanations ("what does this button do?")
  // =========================================================================
  private resolveElementExplanation(norm: string): ConversationTurnResult | null {
    const isAr = this.locale === 'ar';
    const isButtonQuery = norm.includes('هذا الزر') || norm.includes('ماذا يفعل الزر') || norm.includes('this button') || norm.includes('explain this button');

    if (!isButtonQuery) return null;

    // Check currently focused element or last discussed target
    let activeEl: HTMLElement | null = null;
    if (typeof document !== 'undefined' && document.activeElement && document.activeElement !== document.body) {
      activeEl = document.activeElement as HTMLElement;
    }

    if (!activeEl && this.context.lastDiscussedTarget?.actionElement) {
      activeEl = this.context.lastDiscussedTarget.actionElement;
    }

    if (activeEl) {
      const label = activeEl.getAttribute('aria-label') || activeEl.textContent?.trim() || 'زر إجراء';
      const role = activeEl.getAttribute('role') || activeEl.tagName.toLowerCase();
      const parentCard = this.context.lastDiscussedTarget?.title;
      const cardCtx = parentCard ? (isAr ? ` التابع لـ ${parentCard}` : ` associated with ${parentCard}`) : '';

      const answer = isAr
        ? `هذا العنصر هو ${role === 'button' ? 'زر' : 'رابط'} "${label}"${cardCtx}، ويُستخدم لتفعيل هذا الإجراء عند الضغط عليه.`
        : `This element is a ${role === 'button' ? 'button' : 'link'} "${label}"${cardCtx}, used to activate this action when pressed.`;

      return {
        intent: 'EXPLAIN_ELEMENT',
        answer,
        requiresClarification: false,
        confidence: 0.9,
        groundingSources: [label],
        suggestedAction: 'NONE',
      };
    }

    return {
      intent: 'EXPLAIN_ELEMENT',
      answer: isAr
        ? 'يرجى التركيز على الزر أو تحديد البطاقة لمعرفة وظيفته.'
        : 'Please focus on the button or specify the card to explain its function.',
      requiresClarification: false,
      confidence: 0.5,
      groundingSources: [],
      suggestedAction: 'NONE',
    };
  }

  // =========================================================================
  // Page Summary
  // =========================================================================
  private resolvePageSummary(norm: string): ConversationTurnResult | null {
    const isAr = this.locale === 'ar';
    const summaryKeywords = [
      'لخص الصفحة',
      'لخص لي الصفحة',
      'ماذا يقدم هذا الموقع',
      'ما هذا الموقع',
      'ما الخدمات المتاحة',
      'ما هي الخدمات',
      'الغرض من الصفحة',
      'summarize this page',
      'summarize page',
      'what is this website offering',
      'what is this page about',
      'what services are available',
      'purpose of this page',
    ];

    if (!summaryKeywords.some((k) => {
      const normK = normalizeVoiceText(k);
      return normK ? norm.includes(normK) : false;
    })) return null;

    if (!this.model) {
      return {
        intent: 'SUMMARIZE_PAGE',
        answer: isAr ? 'لا تتوفر بيانات دلالية لتلخيص الصفحة حالياً.' : 'Semantic page model is not available to summarize.',
        requiresClarification: false,
        confidence: 0.2,
        groundingSources: [],
        suggestedAction: 'NONE',
      };
    }

    const title = this.model.title || (typeof document !== 'undefined' ? document.title : 'الصفحة');
    const cards = this.model.cards || this.model.nodes.filter((n) => n.role === 'card');
    const hasForm =
      (this.model.formControls && this.model.formControls.length > 0) ||
      (this.model.nodes && this.model.nodes.some((n) => n.role === 'form')) ||
      (typeof document !== 'undefined' && document.querySelector('form') !== null);

    const serviceNames = cards.map((c) => c.cardData?.title || c.title || c.name).filter(Boolean);

    let answer = '';
    if (isAr) {
      answer = `الصفحة بعنوان "${title}". `;
      if (serviceNames.length > 0) {
        answer += `تتضمن ${serviceNames.length} خدمات رئيسية: ${serviceNames.join('، ')}. `;
      }
      if (hasForm) {
        answer += 'وتحتوي على نموذج تسجيل لتلقي الطلبات.';
      }
    } else {
      answer = `This page is titled "${title}". `;
      if (serviceNames.length > 0) {
        answer += `It features ${serviceNames.length} main services: ${serviceNames.join(', ')}. `;
      }
      if (hasForm) {
        answer += 'It also includes a registration form for visitor submissions.';
      }
    }

    return {
      intent: 'SUMMARIZE_PAGE',
      answer,
      requiresClarification: false,
      confidence: 0.95,
      groundingSources: serviceNames,
      suggestedAction: 'NONE',
    };
  }

  // =========================================================================
  // Content Retrieval & Ambiguity Clarification
  // =========================================================================
  private resolveContentRetrieval(norm: string, rawQuery: string): ConversationTurnResult | null {
    if (!this.model) return null;

    const isAr = this.locale === 'ar';
    const cleanNorm = norm
      .replace(/اين اجد|اين|خذني الي|انتقل الي|ابحث عن|اريد|ما هي|ما هو|ماذا/g, '')
      .replace(/where is|where can i find|take me to|navigate to|go to|find the|find|search for/g, '')
      .trim();

    if (!cleanNorm || cleanNorm.length < 2) return null;

    // Search against all semantic nodes (headings, cards, landmarks, forms)
    const scoredNodes: Array<{ node: SemanticNode; score: number; title: string }> = [];

    const terms = cleanNorm.split(' ').filter((t) => t.length > 1);

    for (const node of this.model.nodes) {
      const nodeText = normalizeVoiceText(
        `${node.name || ''} ${node.title || ''} ${node.cardData?.title || ''} ${node.cardData?.description || ''} ${node.description || ''}`
      );
      if (!nodeText) continue;

      let termScore = 0;
      for (const term of terms) {
        if (nodeText.includes(term)) {
          termScore += 10;
        }
      }

      let keywordBonus = 0;
      // Semantic keyword bonus
      if (cleanNorm.includes('استرجاع') || cleanNorm.includes('refund')) {
        if (nodeText.includes('استرجاع') || nodeText.includes('refund') || nodeText.includes('return')) keywordBonus += 20;
      }
      if (cleanNorm.includes('تسجيل') || cleanNorm.includes('registration') || cleanNorm.includes('form') || cleanNorm.includes('نموذج')) {
        if (node.role === 'form') keywordBonus += 40;
        else if (nodeText.includes('تسجيل') || nodeText.includes('register') || nodeText.includes('نموذج')) keywordBonus += 20;
      }
      if (cleanNorm.includes('اهليه') || cleanNorm.includes('اهلية') || cleanNorm.includes('eligibility')) {
        if (nodeText.includes('اهليه') || nodeText.includes('اهلية') || nodeText.includes('eligib')) keywordBonus += 20;
      }
      if (cleanNorm.includes('اتصال') || cleanNorm.includes('تواصل') || cleanNorm.includes('contact')) {
        if (nodeText.includes('اتصال') || nodeText.includes('تواصل') || nodeText.includes('contact')) keywordBonus += 20;
      }
      if (cleanNorm.includes('شائعه') || cleanNorm.includes('شائعة') || cleanNorm.includes('faq')) {
        if (nodeText.includes('شائعه') || nodeText.includes('شائعة') || nodeText.includes('faq')) keywordBonus += 20;
      }

      // CRITICAL: Content priority bonus (+25) MUST only apply if the node actually matched the search terms or semantic keywords!
      let totalScore = termScore + keywordBonus;
      if (totalScore > 0) {
        if (node.role === 'heading' || node.role === 'card' || node.role === 'form') {
          totalScore += 25;
        }
        const title = node.cardData?.title || node.name || node.title || 'قسم المحتوى';
        scoredNodes.push({ node, score: totalScore, title });
      }
    }

    // Sort descending by score FIRST so highest quality nodes are prioritized
    scoredNodes.sort((a, b) => b.score - a.score);

    // Deduplicate candidates that point to the same content or have same title
    const uniqueCandidates: Array<{ node: SemanticNode; score: number; title: string }> = [];
    for (const item of scoredNodes) {
      const exists = uniqueCandidates.some((existing) => {
        return (
          existing.title === item.title ||
          existing.node.id === item.node.id ||
          (existing.node.element && item.node.element && (existing.node.element.contains(item.node.element) || item.node.element.contains(existing.node.element)))
        );
      });
      if (!exists) {
        uniqueCandidates.push(item);
      }
    }

    if (uniqueCandidates.length === 0) return null;

    const top = uniqueCandidates[0];

    // Ambiguity Check: If second candidate exists with equal high score and distinct title
    if (uniqueCandidates.length > 1) {
      const second = uniqueCandidates[1];
      if (second.score === top.score && second.title !== top.title) {
        const clarificationPrompt = isAr
          ? `وجدت نتيجتين لـ "${cleanNorm}": الأولى "${top.title}" والثانية "${second.title}". أيهما تود الانتقال إليه؟`
          : `I found two matching sections for "${cleanNorm}": "${top.title}" and "${second.title}". Which one would you like to navigate to?`;

        return {
          intent: 'CLARIFY',
          answer: clarificationPrompt,
          requiresClarification: true,
          clarificationPrompt,
          confidence: 0.6,
          groundingSources: [top.title, second.title],
          suggestedAction: 'NONE',
        };
      }
    }

    // Clear single match
    const target: ConversationalTarget = {
      node: top.node,
      cardData: top.node.cardData,
      title: top.title,
      type: top.node.role || 'section',
      element: top.node.element,
      actionElement: top.node.cardData?.actionElement,
      actionText: top.node.cardData?.actionText,
      description: top.node.cardData?.description,
    };

    const answer = isAr
      ? `تم العثور على "${top.title}". الانتقال إلى القسم.`
      : `Found "${top.title}". Navigating to the section.`;

    return {
      intent: 'NAVIGATE_TO',
      answer,
      target,
      requiresClarification: false,
      confidence: 0.9,
      groundingSources: [top.title],
      suggestedAction: 'NAVIGATE_TARGET',
    };
  }
}
