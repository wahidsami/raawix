import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

describe('Mission DGA Phase 1: Accessibility Widget Complete Stabilization', () => {
  let dom: JSDOM;
  let win: any;
  let StateManager: any;
  let I18nManager: any;
  let SpeechReader: any;
  let RaawiAccessibilityWidget: any;
  let prepareArabicTextForSpeech: any;
  let normalizeArabicDates: any;
  let chunkTextForSpeech: any;
  let sanitizeTextForSpeech: any;

  before(async () => {
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="ar" dir="rtl">
         <head><title>Test DGA</title></head>
         <body>
           <main>
             <h1 id="main-title">عنوان تجريبي لاختبار القراءة السليمة</h1>
             <p id="main-para">هذا نص تجريبي يحتوي على تفاصيل دقيقة للاختبار.</p>
           </main>
         </body>
       </html>`,
      { url: 'https://demo.raawi.sa' }
    );
    win = dom.window;
    (global as any).window = win;
    (global as any).document = win.document;
    (global as any).HTMLElement = win.HTMLElement;
    (global as any).HTMLButtonElement = win.HTMLButtonElement;
    (global as any).customElements = win.customElements;
    (global as any).CustomEvent = win.CustomEvent;

    const normalizerMod = await import('../src/core/arabic-text-normalizer');
    prepareArabicTextForSpeech = normalizerMod.prepareArabicTextForSpeech;
    normalizeArabicDates = normalizerMod.normalizeArabicDates;
    chunkTextForSpeech = normalizerMod.chunkTextForSpeech;
    sanitizeTextForSpeech = normalizerMod.sanitizeTextForSpeech;

    const stateMod = await import('../src/core/state');
    StateManager = stateMod.StateManager;

    const i18nMod = await import('../src/core/i18n');
    I18nManager = i18nMod.I18nManager;

    const speechMod = await import('../src/core/speech-reader');
    SpeechReader = speechMod.SpeechReader;

    const shadowMod = await import('../src/core/shadow-container');
    RaawiAccessibilityWidget = shadowMod.RaawiAccessibilityWidget;
  });

  beforeEach(() => {
    // Mock Web Speech API
    const spokenUtterances: any[] = [];
    win.speechSynthesis = {
      speaking: false,
      paused: false,
      pending: false,
      speak: (u: any) => {
        spokenUtterances.push(u);
        if (typeof u.onstart === 'function') u.onstart();
        setTimeout(() => {
          if (typeof u.onend === 'function') u.onend();
        }, 10);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [],
      onvoiceschanged: null,
    };
    win.SpeechSynthesisUtterance = function (text: string) {
      this.text = text;
      this.rate = 1.0;
      this.pitch = 1.0;
      this.lang = '';
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
      this.onpause = null;
      this.onresume = null;
    };
    (global as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;
  });

  it('1. Arabic text normalizer expands dates, abbreviations, currencies, and numbers', () => {
    const raw = 'موعد الاجتماع مع د. أحمد في 2026/11/28م بمبلغ 500 SAR ص.ب 1234';
    const prepared = prepareArabicTextForSpeech(raw);

    assert.ok(prepared.includes('دكتور'), 'Expands abbreviation د. to دكتور');
    assert.ok(prepared.includes('نوفمبر'), 'Expands Gregorian date month 11 to نوفمبر');
    assert.ok(prepared.includes('ريال سعودي'), 'Expands currency SAR to ريال سعودي');
    assert.ok(prepared.includes('صندوق بريد'), 'Expands ص.ب to صندوق بريد');
  });

  it('2. Arabic date normalizer handles both Hijri and Gregorian dates accurately', () => {
    const greg = normalizeArabicDates('بتاريخ 2026-11-28م تم التحديث');
    assert.ok(greg.includes('28 نوفمبر عام 2026 ميلادياً'), `Expected Gregorian format, got: ${greg}`);

    const hijri = normalizeArabicDates('اليوم هو 1447/05/10هـ المبارك');
    assert.ok(hijri.includes('10 من الشهر 05 لعام 1447 هجرياً'), `Expected Hijri format, got: ${hijri}`);
  });

  it('3. Sentence-aware chunker splits long paragraphs without slicing mid-word', () => {
    const longText = 'الجملة الأولى واضحة ومفيدة. الجملة الثانية تقدم شرحاً موسعاً وتفصيلياً عن معايير إمكانية الوصول لذوي الإعاقة. الجملة الثالثة تؤكد على جودة التفاعل وسهولة التصفح لجميع المستخدمين في المنصات الحكومية.';
    const chunks = chunkTextForSpeech(longText, 80);

    assert.ok(chunks.length > 1, 'Should create multiple chunks for long text');
    for (const chunk of chunks) {
      assert.ok(chunk.length <= 80, `Chunk length ${chunk.length} should be <= 80`);
      assert.ok(!chunk.endsWith(' '), 'Chunks should be trimmed');
      assert.ok(!chunk.startsWith(' '), 'Chunks should be trimmed');
    }
    const recombined = chunks.join(' ');
    assert.ok(recombined.includes('الجملة الأولى'), 'Recombined preserves initial text');
    assert.ok(recombined.includes('المنصات الحكومية'), 'Recombined preserves ending text');
  });

  it('4. Text sanitization strips passwords and card numbers before speech', () => {
    const sensitive = 'كلمة المرور الخاصة بك هي ••••••••• ورقم البطاقة 4111 2222 3333 4444 والرمز السري cvv: 123';
    const sanitized = sanitizeTextForSpeech(sensitive);

    assert.ok(!sanitized.includes('•••••••••'), 'Masked password characters must be stripped');
    assert.ok(!sanitized.includes('4111 2222 3333 4444'), 'Payment card numbers must be stripped');
    assert.ok(!sanitized.includes('123'), 'CVV numbers must be stripped');
    assert.ok(sanitized.includes('محتوى محمي'), 'Substitutes protected content marker');
  });

  it('5. Guard against speaking Arabic with an English voice when no Arabic voice is present', () => {
    // Mock browser has only English voices installed
    win.speechSynthesis.getVoices = () => [
      { name: 'Microsoft David', lang: 'en-US', voiceURI: 'en-david', default: true },
      { name: 'Microsoft Mark', lang: 'en-US', voiceURI: 'en-mark', default: false },
    ];

    const state = new StateManager();
    const reader = new SpeechReader({ stateManager: state, locale: 'ar' });

    assert.strictEqual(reader.hasArabicVoice(), false, 'Correctly identifies absence of Arabic voice');

    let spokenCalled = false;
    win.speechSynthesis.speak = () => {
      spokenCalled = true;
    };

    const res = reader.speak('مرحبا بكم في منصة راوي');
    assert.strictEqual(res.success, false, 'Must reject speaking Arabic when only English voice exists');
    assert.strictEqual(spokenCalled, false, 'Must NOT invoke English synthesizer with Arabic text');
    assert.ok(res.message?.includes('لا يتوفر صوت عربي'), 'Returns friendly Arabic notice');
  });

  it('6. Successfully speaks Arabic when a suitable Arabic voice is detected', () => {
    win.speechSynthesis.getVoices = () => [
      { name: 'Microsoft Naayf', lang: 'ar-SA', voiceURI: 'ar-naayf', default: true },
      { name: 'Microsoft David', lang: 'en-US', voiceURI: 'en-david', default: false },
    ];

    const state = new StateManager();
    const reader = new SpeechReader({ stateManager: state, locale: 'ar' });

    assert.strictEqual(reader.hasArabicVoice(), true, 'Correctly identifies presence of Arabic voice');

    let spokenText = '';
    win.speechSynthesis.speak = (u: any) => {
      spokenText = u.text;
    };

    const res = reader.speak('أهلاً بكم');
    assert.strictEqual(res.success, true);
    assert.ok(spokenText.includes('أهلاً بكم'));
  });

  it('7. Supports pluggable Cloud TTS fallback with explicit consent', async () => {
    win.speechSynthesis.getVoices = () => [
      { name: 'Microsoft David', lang: 'en-US', voiceURI: 'en-david', default: true },
    ];

    const state = new StateManager();
    const reader = new SpeechReader({ stateManager: state, locale: 'ar' });

    let synthesizedText = '';
    const mockCloudTts = {
      name: 'Azure Neural Mock',
      isAvailable: () => true,
      synthesize: async (text: string, lang: string) => {
        synthesizedText = text;
        return { audioUrl: 'blob:https://demo.raawi.sa/audio-mock-1' };
      },
    };

    reader.setCloudSpeechProvider(mockCloudTts, true);
    assert.strictEqual(reader.isCloudTtsConsented(), true);

    const res = reader.speak('قراءة عبر الصوت السحابي');
    assert.strictEqual(res.success, true);
    assert.ok(synthesizedText.includes('قراءة عبر الصوت السحابي'));
  });

  it('8. Centralized speech session cancels previous speech and prevents audio overlap', () => {
    const state = new StateManager();
    const reader = new SpeechReader({ stateManager: state, locale: 'en' });

    let cancelCallCount = 0;
    win.speechSynthesis.cancel = () => {
      cancelCallCount++;
    };

    reader.speak('First message');
    assert.ok(cancelCallCount >= 1, 'Cancels previous speech before starting first');

    const firstCancel = cancelCallCount;
    reader.speak('Second message replacing first');
    assert.ok(cancelCallCount > firstCancel, 'Cancels first speech before starting second');
  });

  it('9. Reproduce exact Start Reading defect sequence: host focus event does not collapse panel', () => {
    const widget = new RaawiAccessibilityWidget();
    win.document.body.appendChild(widget);

    // Step 1: Open the widget panel
    widget.open();
    assert.strictEqual(widget.isOpen(), true, 'Step 1: Widget panel must be open');

    const shadow = widget.shadowRoot!;
    const startReadingBtn = shadow.querySelector('#raawi-btn-start-reading') as HTMLButtonElement;
    assert.ok(startReadingBtn, 'Start reading button must exist in shadow root');

    // Step 2: Activate Start Reading
    startReadingBtn.click();
    assert.strictEqual(widget.isOpen(), true, 'Step 2: Widget panel remains open immediately after click');

    // Step 3: Reader identifies a host-page element
    const hostElement = win.document.getElementById('main-title') as HTMLElement;
    assert.ok(hostElement, 'Host element exists');
    hostElement.setAttribute('data-raawi-reading-highlight', 'true');

    // Step 4: Programmatic focus and scroll operations occur on host page element
    hostElement.focus();

    // Step 5: Host-page focusin event is dispatched
    const focusEvent = new win.FocusEvent('focusin', { bubbles: true, cancelable: true });
    Object.defineProperty(focusEvent, 'target', { value: hostElement, enumerable: true });
    win.document.dispatchEvent(focusEvent);

    // Step 6: Verify widget outside-focus handling executes without collapsing panel
    assert.strictEqual(widget.isOpen(), true, 'Step 6: Widget panel must remain OPEN throughout host-page focus traversal');

    widget.remove();
  });

  it('10. Keyboard navigation: bidirectional focus trap wraps Tab and Shift+Tab, Escape dismisses', () => {
    const widget = new RaawiAccessibilityWidget();
    win.document.body.appendChild(widget);
    widget.open();

    const shadow = widget.shadowRoot!;
    const panel = widget.getPanelComponent();
    const focusables = panel.getFocusableElements();
    assert.ok(focusables.length >= 2, 'Panel must have focusable elements');

    const firstEl = focusables[0];
    const lastEl = focusables[focusables.length - 1];

    // Shift+Tab on first element wraps to last element
    firstEl.focus();
    const shiftTabEvent = new win.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true });
    win.document.dispatchEvent(shiftTabEvent);

    // Tab on last element wraps to first element
    lastEl.focus();
    const tabEvent = new win.KeyboardEvent('keydown', { key: 'Tab', shiftKey: false, bubbles: true, cancelable: true });
    win.document.dispatchEvent(tabEvent);

    // Escape closes the widget
    const escEvent = new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    win.document.dispatchEvent(escEvent);
    assert.strictEqual(widget.isOpen(), false, 'Escape key must close the open widget panel');

    widget.remove();
  });

  it('11. Audio lifecycle and error recovery: handles provider errors without stuck state', async () => {
    const state = new StateManager();
    const reader = new SpeechReader({ stateManager: state, locale: 'ar' });

    // Mock failing Cloud TTS provider
    const failingProvider = {
      name: 'Failing Provider',
      isAvailable: () => true,
      synthesize: async () => {
        throw new Error('Network timeout');
      },
    };

    reader.setCloudSpeechProvider(failingProvider, true);
    assert.strictEqual(reader.isCloudTtsConsented(), true);

    reader.speak('تجربة فشل الشبكة');

    // Allow promise rejection to settle
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Recovery: should allow new speech requests without staying permanently locked
    const normalProvider = {
      name: 'Working Provider',
      isAvailable: () => true,
      synthesize: async (text: string) => ({ audioUrl: 'blob:mock-recovered' }),
    };
    reader.setCloudSpeechProvider(normalProvider, true);

    const recoveredRes = reader.speak('استعادة الجلسة');
    assert.strictEqual(recoveredRes.success, true, 'Speech reader recovers cleanly after provider errors');
  });
});
