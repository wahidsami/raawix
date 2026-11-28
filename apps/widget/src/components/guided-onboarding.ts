/**
 * Guided Accessibility Onboarding Component for Raawi X (Mission 04.2-C)
 * 
 * Provides a self-explanatory first-run setup experience usable without
 * visual inspection:
 * 1. What Raawi is and how to navigate.
 * 2. Mode selection: Option A (No screen reader -> Reader Mode) vs Option B (Yes screen reader -> Companion Mode).
 * 3. How to activate voice control (Ctrl + F10) and toggle widget (Ctrl + F9).
 * 4. Audio-narrated step-by-step navigation with Previous, Next, Repeat, and Exit.
 */

import { StateManager } from '../core/state';
import { I18nManager } from '../core/i18n';
import { SpeechReader } from '../core/speech-reader';
import { ReaderModeManager } from '../core/reader-mode';

export class GuidedOnboarding {
  private state: StateManager;
  private i18n: I18nManager;
  private speechReader: SpeechReader;
  private readerModeManager: ReaderModeManager | null = null;
  private currentStep: number = 1;
  private totalSteps: number = 4;
  private isShowing: boolean = false;
  private element: HTMLElement;
  private onCompleteCallback?: () => void;

  constructor(
    state: StateManager,
    i18n: I18nManager,
    speechReader: SpeechReader,
    readerModeManager?: ReaderModeManager,
    onComplete?: () => void
  ) {
    this.state = state;
    this.i18n = i18n;
    this.speechReader = speechReader;
    this.readerModeManager = readerModeManager || null;
    this.onCompleteCallback = onComplete;

    this.element = document.createElement('div');
    this.element.id = 'raawi-onboarding-modal';
    this.element.className = 'raawi-onboarding-container';
    this.element.setAttribute('role', 'region');
    this.element.setAttribute('aria-label', this.i18n.getLocale() === 'ar' ? 'جولة التعريف براوي إكس' : 'Raawi X Onboarding');
  }

  public getElement(): HTMLElement {
    return this.element;
  }

  public isActive(): boolean {
    return this.isShowing;
  }

  public isOpen(): boolean {
    return this.isShowing;
  }

  public start(): void {
    this.isShowing = true;
    this.currentStep = 1;
    this.render();
    this.speakCurrentStep();
  }

  public close(): void {
    this.isShowing = false;
    this.element.style.display = 'none';
    this.speechReader.stop();
    if (this.onCompleteCallback) {
      this.onCompleteCallback();
    }
  }

  public destroy(): void {
    this.close();
  }

  public goToStep(step: number): void {
    if (step < 1 || step > this.totalSteps) return;
    this.currentStep = step;
    this.render();
    this.speakCurrentStep();
  }

  public nextStep(): void {
    if (this.currentStep < this.totalSteps) {
      this.goToStep(this.currentStep + 1);
    }
  }

  public prevStep(): void {
    if (this.currentStep > 1) {
      this.goToStep(this.currentStep - 1);
    }
  }

  public setReaderModeManager(mgr: ReaderModeManager): void {
    this.readerModeManager = mgr;
  }

  private render(): void {
    const isAr = this.state.getLocale() === 'ar';
    const isRtl = this.state.getDirection() === 'rtl';
    this.element.style.display = 'block';
    this.element.setAttribute('dir', isRtl ? 'rtl' : 'ltr');

    let stepHtml = '';

    if (this.currentStep === 1) {
      stepHtml = `
        <div class="raawi-onboarding-card">
          <div class="raawi-onboarding-header">
            <h3>${isAr ? '👋 مرحباً بك في راوي إكس' : '👋 Welcome to Raawi X'}</h3>
            <span class="raawi-badge">${isAr ? `الخطوة 1 من ${this.totalSteps}` : `Step 1 of ${this.totalSteps}`}</span>
          </div>
          <p class="raawi-onboarding-text">
            ${
              isAr
                ? 'راوي إكس هو مساعدك الذكي لإمكانية الوصول. يساعدك على قراءة وتصفح أي موقع إلكتروني باستخدام لوحة المفاتيح أو الأوامر الصوتية.'
                : 'Raawi X is your intelligent accessibility assistant. It helps you read and navigate any website using your keyboard or voice commands.'
            }
          </p>
          <div class="raawi-onboarding-actions">
            <button type="button" class="btn raawi-btn-primary" id="raawi-onboarding-next-btn">
              ${isAr ? 'التالي: اختيار نمط القراءة ←' : 'Next: Choose Reading Mode →'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-repeat-btn">
              ${isAr ? '🔊 إعادة الاستماع' : '🔊 Repeat'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-exit-btn">
              ${isAr ? 'تخطي الجولة' : 'Skip Tour'}
            </button>
          </div>
        </div>
      `;
    } else if (this.currentStep === 2) {
      stepHtml = `
        <div class="raawi-onboarding-card">
          <div class="raawi-onboarding-header">
            <h3>${isAr ? '🎧 إعداد قارئ الشاشة' : '🎧 Screen Reader Setup'}</h3>
            <span class="raawi-badge">${isAr ? `الخطوة 2 من ${this.totalSteps}` : `Step 2 of ${this.totalSteps}`}</span>
          </div>
          <p class="raawi-onboarding-question" style="font-weight: 600; font-size: 1rem; color: #0f172a; margin-bottom: 12px;">
            ${
              isAr
                ? 'هل تستخدم قارئ شاشة آخر مثل NVDA أو JAWS أو VoiceOver؟'
                : 'Do you already use another screen reader such as NVDA, JAWS, or VoiceOver?'
            }
          </p>
          <div class="raawi-onboarding-options" style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px;">
            <button type="button" class="btn raawi-btn-secondary" id="raawi-btn-choose-reader" data-testid="raawi-btn-choose-reader" style="text-align: ${isRtl ? 'right' : 'left'}; padding: 12px; border: 2px solid #0d9488;">
              <div style="font-weight: 700; color: #0d9488;">${isAr ? 'الخيار أ — لا، لا أستخدم قارئ شاشة آخر' : 'Option A — No, I do not use another screen reader'}</div>
              <div style="font-size: 0.85rem; color: #475569; margin-top: 4px;">
                ${isAr ? 'تفعيل وضع القارئ المساعد: سينطق راوي محتوى الصفحة وحركة التركيز.' : 'Activate Reader Mode: Raawi will speak page content and focus changes.'}
              </div>
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-btn-choose-companion" data-testid="raawi-btn-choose-companion" style="text-align: ${isRtl ? 'right' : 'left'}; padding: 12px; border: 2px solid #64748b;">
              <div style="font-weight: 700; color: #334155;">${isAr ? 'الخيار ب — نعم، أستخدم قارئ شاشة بالفعل' : 'Option B — Yes, I already use a screen reader'}</div>
              <div style="font-size: 0.85rem; color: #475569; margin-top: 4px;">
                ${isAr ? 'تفعيل وضع القارئ المصاحب: لن يقاطع راوي قارئ الشاشة الخاص بك.' : 'Activate Companion Mode: Raawi remains silent on focus changes.'}
              </div>
            </button>
          </div>
          <div class="raawi-onboarding-actions">
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-prev-btn">
              ${isAr ? '← السابق' : '← Previous'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-repeat-btn">
              ${isAr ? '🔊 إعادة السؤال' : '🔊 Repeat Question'}
            </button>
          </div>
        </div>
      `;
    } else if (this.currentStep === 3) {
      stepHtml = `
        <div class="raawi-onboarding-card">
          <div class="raawi-onboarding-header">
            <h3>${isAr ? '🎙️ تصفح المحتوى والمساعد الصوتي اللاسلكي' : '🎙️ Semantic Browsing & Push-to-Talk'}</h3>
            <span class="raawi-badge">${isAr ? `الخطوة 3 من ${this.totalSteps}` : `Step 3 of ${this.totalSteps}`}</span>
          </div>
          <p class="raawi-onboarding-text">
            ${
              isAr
                ? 'يمكنك قراءة وتصفح أي بطاقة أو نص أو عنوان باستخدام الأسهم (السهم لأسفل للتالي، والسهم لأعلى للسابق). وللتحدث مع راوي، اضغط باستمرار على زر التحدث للتحدث وارفع يدك للإرسال.'
                : 'Navigate through headings, text, and cards using Arrow keys (Down for next, Up for previous). To talk with Raawi, press and hold the talk button, then release to send.'
            }
          </p>
          <!-- Interactive Local Push-to-Talk Practice Button -->
          <div style="margin: 14px 0; display: flex; flex-direction: column; align-items: center; gap: 6px;">
            <button
              type="button"
              id="raawi-onboarding-practice-talk-btn"
              data-testid="raawi-onboarding-practice-talk-btn"
              class="btn raawi-btn-primary"
              style="padding: 12px 20px; font-weight: 700; width: 100%; max-width: 320px;"
            >
              🎙️ ${isAr ? 'تجربة التحدث: اضغط للتجربة' : 'Practice Talk: Hold or Click'}
            </button>
            <span id="raawi-onboarding-practice-feedback" style="font-size: 0.82rem; color: #0d9488; font-weight: 600; min-height: 18px;"></span>
          </div>
          <div class="raawi-onboarding-actions" style="margin-top: 14px;">
            <button type="button" class="btn raawi-btn-primary" id="raawi-onboarding-next-btn">
              ${isAr ? 'التالي: الأسئلة الحوارية الذكية ←' : 'Next: Conversational Intelligence →'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-finish-btn">
              ${isAr ? '🚀 ابدأ الاستخدام الآن' : '🚀 Start Using Raawi'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-prev-btn">
              ${isAr ? '← السابق' : '← Previous'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-repeat-btn">
              ${isAr ? '🔊 إعادة الاستماع' : '🔊 Repeat'}
            </button>
          </div>
        </div>
      `;
    } else if (this.currentStep === 4) {
      stepHtml = `
        <div class="raawi-onboarding-card">
          <div class="raawi-onboarding-header">
            <h3>${isAr ? '💡 الأسئلة الذكية وتصفح الموقع' : '💡 Conversational Website Intelligence'}</h3>
            <span class="raawi-badge">${isAr ? `الخطوة 4 من ${this.totalSteps}` : `Step 4 of ${this.totalSteps}`}</span>
          </div>
          <p class="raawi-onboarding-text">
            ${
              isAr
                ? 'يمكنك سؤال راوي عن أي معلومة في الموقع: "أين سياسة الاسترجاع؟"، "ما الحقول المطلوبة؟"، أو "اشرح البطاقة الثانية". وسيجيبك راوي بصوته وينقلك إليها مباشرة!'
                : 'You can ask Raawi anything about the website in plain language: "Where is the refund policy?", "What are the required fields?", or "Explain the second card". Raawi finds the content, speaks the answer, and scrolls to it.'
            }
          </p>
          <ul class="raawi-onboarding-list" style="margin: 12px 0; padding-${isRtl ? 'right' : 'left'}: 20px; color: #334155; font-size: 0.88rem; line-height: 1.6;">
            <li><b>Ctrl + F9:</b> ${isAr ? 'فتح وإغلاق أدوات راوي.' : 'Open or close Raawi accessibility panel.'}</li>
            <li><b>Ctrl + F10:</b> ${isAr ? 'بدء المساعد الصوتي للتحدث باللاسلكي.' : 'Open Push-to-Talk voice assistant.'}</li>
            <li><b>Escape:</b> ${isAr ? 'إغلاق أي نافذة أو الخروج من قراءة المحتوى.' : 'Close any dialog or exit browsing.'}</li>
          </ul>
          <div class="raawi-onboarding-actions" style="margin-top: 16px;">
            <button type="button" class="btn raawi-btn-primary" id="raawi-onboarding-finish-btn">
              ${isAr ? '🚀 ابدأ استخدام راوي إكس' : '🚀 Start Using Raawi X'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-prev-btn">
              ${isAr ? '← السابق' : '← Previous'}
            </button>
            <button type="button" class="btn raawi-btn-secondary" id="raawi-onboarding-repeat-btn">
              ${isAr ? '🔊 إعادة الاستماع' : '🔊 Repeat'}
            </button>
          </div>
        </div>
      `;
    }

    this.element.innerHTML = stepHtml;
    this.bindStepEvents();
  }

  private bindStepEvents(): void {
    const isAr = this.state.getLocale() === 'ar';

    // Next
    const nextBtn = this.element.querySelector('#raawi-onboarding-next-btn');
    nextBtn?.addEventListener('click', () => {
      this.currentStep = Math.min(this.totalSteps, this.currentStep + 1);
      this.render();
      this.speakCurrentStep();
    });

    // Prev
    const prevBtn = this.element.querySelector('#raawi-onboarding-prev-btn');
    prevBtn?.addEventListener('click', () => {
      this.currentStep = Math.max(1, this.currentStep - 1);
      this.render();
      this.speakCurrentStep();
    });

    // Repeat
    const repeatBtn = this.element.querySelector('#raawi-onboarding-repeat-btn');
    repeatBtn?.addEventListener('click', () => {
      this.speakCurrentStep();
    });

    // Practice Talk Button (Step 3 - 100% local, zero AI cost)
    const practiceBtn = this.element.querySelector('#raawi-onboarding-practice-talk-btn') as HTMLElement | null;
    const practiceFeedback = this.element.querySelector('#raawi-onboarding-practice-feedback');
    if (practiceBtn) {
      const handlePracticeSuccess = () => {
        if (practiceFeedback) {
          practiceFeedback.textContent = isAr ? '✓ تم التدريب بنجاح! راوي سمعك بوضوح.' : '✓ Practice successful! Raawi heard you loud and clear.';
        }
        const confirmMsg = isAr ? 'تم التدريب بنجاح! راوي سمعك بوضوح.' : 'Practice successful! Raawi heard you loud and clear.';
        this.speechReader.speak(confirmMsg, isAr ? 'ar-SA' : 'en-US');
      };

      practiceBtn.addEventListener('click', (e) => {
        e.preventDefault();
        handlePracticeSuccess();
      });
    }

    // Exit / Skip
    const exitBtn = this.element.querySelector('#raawi-onboarding-exit-btn');
    exitBtn?.addEventListener('click', () => {
      this.state.updateSetting('onboardingCompleted', true);
      const msg = isAr ? 'تم إنهاء جولة التعريف. يمكنك إعادتها دائماً من تبويب المساعدة.' : 'Onboarding skipped. You can replay it anytime from the Assist tab.';
      this.speechReader.speak(msg, isAr ? 'ar-SA' : 'en-US', () => {
        this.close();
      });
    });

    // Option A: Reader Mode
    const optReader = this.element.querySelector('#raawi-btn-choose-reader, #raawi-onboarding-opt-reader');
    optReader?.addEventListener('click', () => {
      if (this.readerModeManager) {
        this.readerModeManager.setMode('reader');
      } else {
        this.state.updateSetting('readerMode', 'reader');
      }
      this.currentStep = 3;
      this.render();
      const msg = isAr
        ? 'تم تفعيل وضع القارئ المساعد. يمكنك الآن متابعة الخطوة التالية.'
        : 'Reader Mode activated. Advancing to the next step.';
      this.speechReader.speak(msg, isAr ? 'ar-SA' : 'en-US', () => {
        this.speakCurrentStep();
      });
    });

    // Option B: Companion Mode
    const optCompanion = this.element.querySelector('#raawi-btn-choose-companion, #raawi-onboarding-opt-companion');
    optCompanion?.addEventListener('click', () => {
      if (this.readerModeManager) {
        this.readerModeManager.setMode('companion');
      } else {
        this.state.updateSetting('readerMode', 'companion');
      }
      this.currentStep = 3;
      this.render();
      const msg = isAr
        ? 'تم تفعيل وضع القارئ المصاحب. لن يتم مقاطعة قارئ الشاشة الخاص بك.'
        : 'Companion Mode activated. Your screen reader will not be interrupted.';
      this.speechReader.speak(msg, isAr ? 'ar-SA' : 'en-US', () => {
        this.speakCurrentStep();
      });
    });

    // Finish
    const finishBtns = this.element.querySelectorAll('#raawi-onboarding-finish-btn');
    finishBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.state.updateSetting('onboardingCompleted', true);
        const msg = isAr
          ? 'اكتملت الجولة التعريفية بنجاح! راوي جاهز الآن للاستخدام.'
          : 'Onboarding completed successfully! Raawi is now ready to use.';
        this.close();
        this.speechReader.speak(msg, isAr ? 'ar-SA' : 'en-US');
      });
    });
  }

  public speakCurrentStep(): void {
    const isAr = this.state.getLocale() === 'ar';
    let text = '';

    if (this.currentStep === 1) {
      text = isAr
        ? 'الخطوة الأولى: مرحباً بك في راوي إكس. راوي هو مساعدك لإمكانية الوصول إلى المواقع. يمكنك التحكم فيه باستخدام لوحة المفاتيح أو الأوامر الصوتية. اضغط زر التالي لاختيار نمط القراءة.'
        : 'Step 1: Welcome to Raawi X. Raawi is your web accessibility assistant. You can control it using your keyboard or voice commands. Press Next to choose your reading mode.';
    } else if (this.currentStep === 2) {
      text = isAr
        ? 'الخطوة الثانية: هل تستخدم قارئ شاشة آخر مثل NVDA أو JAWS؟ الخيار الأول: لا، لا أستخدم قارئ شاشة آخر، لتفعيل وضع القارئ المساعد. الخيار الثاني: نعم، أستخدم قارئ شاشة بالفعل، لتفعيل وضع القارئ المصاحب.'
        : 'Step 2: Do you already use another screen reader such as NVDA or JAWS? Option 1: No, I do not use another screen reader, to activate Reader Mode. Option 2: Yes, I already use a screen reader, to activate Companion Mode.';
    } else if (this.currentStep === 3) {
      text = isAr
        ? 'الخطوة الثالثة: تصفح محتوى الصفحة بالأسهم والتحدث اللاسلكي. استخدم السهم لأسفل ولأعلى لقراءة نصوص وبطاقات الصفحة. اضغط باستمرار على زر التحدث للتحدث ثم ارفع يدك للإرسال.'
        : 'Step 3: Semantic browsing and Push-to-Talk. Use Down and Up Arrow keys to read through cards and page text. Hold the talk button to speak, then release to send.';
    } else if (this.currentStep === 4) {
      text = isAr
        ? 'الخطوة الرابعة: الأسئلة الحوارية الذكية. يمكنك سؤال راوي عن أي شيء في الموقع وسيجيبك بصوته وينقلك مباشرة إلى المعلومة. اضغط زر إنهاء لبدء التصفح.'
        : 'Step 4: Conversational Web Intelligence. You can ask Raawi anything about the website and it will answer by voice and scroll directly to it. Press Finish to start browsing.';
    }

    if (text) {
      this.speechReader.speak(text, isAr ? 'ar-SA' : 'en-US');
    }
  }
}
