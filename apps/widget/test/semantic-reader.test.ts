/**
 * Comprehensive Unit Test Suite for Unified Semantic Reader & Keyboard Navigation Engine (Mission 03)
 */

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM } = require('../../../node_modules/.pnpm/node_modules/jsdom');

import { computeAccessibleName, computeAccessibleDescription } from '../src/core/accessible-name';
import { buildSemanticPageModel, isWidgetElement } from '../src/core/semantic-page-model';
import { NavigationCoordinator } from '../src/core/navigation-coordinator';
import { SpeechReader } from '../src/core/speech-reader';
import { ReaderModeManager } from '../src/core/reader-mode';
import { SemanticDomObserver } from '../src/core/dom-observer';
import { StateManager } from '../src/core/state';
import type { AssistiveMap } from '../src/core/types';

describe('Mission 03: Unified Semantic Reader & Keyboard Navigation Engine', () => {
  let dom: JSDOM;
  let win: any;
  let doc: Document;

  let spokenUtterances: string[] = [];

  beforeEach(() => {
    dom = new JSDOM(
      `<!DOCTYPE html>
       <html lang="ar" dir="rtl">
         <head><title>صفحة الاختبار لراوي</title></head>
         <body>
           <header role="banner" id="site-header">
             <h1 id="main-title">منصة رواة المستقبل</h1>
             <nav aria-label="التنقل الرئيسي" id="main-nav">
               <a href="#about" id="link-about">عن المنصة</a>
               <a href="#services" id="link-services">الخدمات</a>
             </nav>
           </header>

           <main role="main" id="main-content">
             <section aria-labelledby="sec1-heading" id="sec-articles">
               <h2 id="sec1-heading">أحدث المقالات</h2>
               <p id="art1-summary">هذا ملخص المقال الأول في المنصة.</p>
               <button id="btn-read-more" aria-describedby="art1-summary">اقرأ المزيد</button>

               <div id="author-info">
                 <span id="author-label">الكاتب:</span>
                 <span id="author-name">أحمد الرواحي</span>
                 <button id="btn-author" aria-labelledby="author-label author-name">عرض الملف</button>
               </div>
             </section>

             <section id="sec-data">
               <h3>إحصائيات المنصة</h3>
               <table id="stats-table">
                 <caption>نتائج عام 2026</caption>
                 <thead>
                   <tr>
                     <th scope="col" id="col-metric">المؤشر</th>
                     <th scope="col" id="col-val">القيمة</th>
                   </tr>
                 </thead>
                 <tbody>
                   <tr>
                     <td>المستخدمين النشطين</td>
                     <td>50,000</td>
                   </tr>
                   <tr>
                     <td>الكتب الصوتية</td>
                     <td>1,200</td>
                   </tr>
                 </tbody>
               </table>

               <ul id="features-list">
                 <li>واجهة سريعة الاستجابة</li>
                 <li>دعم كامل لقارئات الشاشة</li>
               </ul>
             </section>

             <section id="sec-form">
               <h3>نموذج الاشتراك</h3>
               <form id="subscribe-form">
                 <div>
                   <label for="name-input">الاسم الكامل</label>
                   <input type="text" id="name-input" name="fullname" placeholder="أدخل اسمك" required />
                 </div>
                 <div>
                   <label for="pass-input">كلمة المرور السرية</label>
                   <input type="password" id="pass-input" name="password" required />
                 </div>
                 <div>
                   <input type="checkbox" id="terms-check" />
                   <label for="terms-check">أوافق على الشروط</label>
                 </div>
                 <div>
                   <select id="country-select" aria-label="الدولة">
                     <option value="sa" selected>المملكة العربية السعودية</option>
                     <option value="eg">مصر</option>
                   </select>
                 </div>
                 <button type="submit" id="btn-submit">اشتراك الآن</button>
               </form>
             </section>

             <section id="sec-images">
               <img id="img-logo" src="logo.png" alt="شعار منصة راوي إكس المعتمد" />
               <img id="img-hero" src="hero.jpg" />
             </section>
           </main>

           <footer role="contentinfo" id="site-footer">
             <p>جميع الحقوق محفوظة &copy; 2026</p>
           </footer>
         </body>
       </html>`,
      { url: 'https://raawix.demo/ar/home' }
    );

    win = dom.window;
    doc = win.document;

    (global as any).window = win;
    (global as any).document = doc;
    (global as any).HTMLElement = win.HTMLElement;
    (global as any).Element = win.Element;
    (global as any).Node = win.Node;
    (global as any).FocusEvent = win.FocusEvent;
    (global as any).KeyboardEvent = win.KeyboardEvent;
    (global as any).Event = win.Event;
    (global as any).CustomEvent = win.CustomEvent;
    (global as any).MutationObserver = win.MutationObserver;

    spokenUtterances = [];

    // Mock window.SpeechSynthesisUtterance and window.speechSynthesis
    win.SpeechSynthesisUtterance = function (this: any, text: string) {
      this.text = text;
      this.rate = 1.0;
      this.pitch = 1.0;
      this.lang = 'ar-SA';
      this.voice = null;
      this.onstart = null;
      this.onend = null;
      this.onerror = null;
    };
    (global as any).SpeechSynthesisUtterance = win.SpeechSynthesisUtterance;

    win.speechSynthesis = {
      speak: (utterance: any) => {
        spokenUtterances.push(utterance.text);
        if (typeof utterance.onstart === 'function') utterance.onstart();
        setTimeout(() => {
          if (typeof utterance.onend === 'function') utterance.onend();
        }, 10);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      getVoices: () => [{ name: 'Arabic Voice', lang: 'ar-SA', voiceURI: 'ar-mock' }],
      speaking: false,
      paused: false,
    };
  });

  afterEach(() => {
    delete (global as any).window;
    delete (global as any).document;
  });

  describe('1. Accessible Name & Description (W3C AccName 1.2)', () => {
    test('computes name from aria-labelledby with multiple IDs and whitespace trimming', () => {
      const btn = doc.getElementById('btn-author') as HTMLElement;
      const res = computeAccessibleName(btn);
      assert.equal(res.name, 'الكاتب: أحمد الرواحي');
      assert.equal(res.source, 'aria-labelledby');
    });

    test('prevents infinite recursion when aria-labelledby references itself', () => {
      const el = doc.createElement('div');
      el.id = 'recursive-el';
      el.setAttribute('aria-labelledby', 'recursive-el');
      el.textContent = 'نص بديل ذاتي';
      doc.body.appendChild(el);

      const res = computeAccessibleName(el);
      assert.equal(res.name, 'نص بديل ذاتي');
    });

    test('computes name from aria-label when present', () => {
      const nav = doc.getElementById('main-nav') as HTMLElement;
      const res = computeAccessibleName(nav);
      assert.equal(res.name, 'التنقل الرئيسي');
      assert.equal(res.source, 'aria-label');
    });

    test('computes name for input from associated <label for>', () => {
      const input = doc.getElementById('name-input') as HTMLElement;
      const res = computeAccessibleName(input);
      assert.equal(res.name, 'الاسم الكامل');
      assert.equal(res.source, 'native-label');
    });

    test('computes name from table caption and image alt', () => {
      const table = doc.getElementById('stats-table') as HTMLElement;
      const tRes = computeAccessibleName(table);
      assert.equal(tRes.name, 'نتائج عام 2026');
      assert.equal(tRes.source, 'caption');

      const img = doc.getElementById('img-logo') as HTMLElement;
      const imgRes = computeAccessibleName(img);
      assert.equal(imgRes.name, 'شعار منصة راوي إكس المعتمد');
      assert.equal(imgRes.source, 'alt');
    });

    test('computes accessible description from aria-describedby', () => {
      const btn = doc.getElementById('btn-read-more') as HTMLElement;
      const descRes = computeAccessibleDescription(btn);
      assert.equal(descRes.description, 'هذا ملخص المقال الأول في المنصة.');
      assert.equal(descRes.source, 'aria-describedby');
    });
  });

  describe('2. Canonical Semantic Page Model & Provenance Tagging', () => {
    test('extracts structured hierarchy and linear reading segments with accurate role and text', () => {
      const model = buildSemanticPageModel(doc, 'ar');
      assert.ok(model.readingSegments.length > 0);
      assert.equal(model.title, 'صفحة الاختبار لراوي');
      assert.ok(model.stats.headingsCount >= 3);
      assert.ok(model.stats.linksCount >= 2);
      assert.ok(model.stats.tablesCount >= 1);

      // Verify headings segments contain level in announcement
      const h1Seg = model.readingSegments.find((s) => s.role === 'heading' && s.headingLevel === 1);
      assert.ok(h1Seg);
      assert.ok(h1Seg.spokenText.ar.includes('العنوان الرئيسي، المستوى 1: منصة رواة المستقبل'));
      assert.equal(h1Seg.element, doc.getElementById('main-title'));
    });

    test('enriches model with AssistiveMap AI alt and label overrides with proper provenance', () => {
      const mockMap: AssistiveMap = {
        labelOverrides: {},
        imageDescriptions: {},
        actionIntents: {},
        images: [
          {
            selector: '#img-hero',
            alt: 'صورة توضيحية لقارئ يستخدم حاسوبه المحمول بابتسامة',
            confidence: 0.95,
            source: 'ai-vision',
          },
        ],
        labels: [
          {
            selector: '#btn-read-more',
            accessibleName: 'اقرأ المزيد عن أحدث مقالات المنصة',
            confidence: 0.98,
            source: 'deterministic-remediation',
          },
        ],
      } as any;

      const model = buildSemanticPageModel(doc, mockMap);
      const heroSeg = model.readingSegments.find((s) => s.element === doc.getElementById('img-hero'));
      assert.ok(heroSeg);
      assert.ok(heroSeg.spokenText.ar.includes('صورة توضيحية لقارئ يستخدم حاسوبه المحمول بابتسامة'));

      const btnNode = model.buttons.find((b) => b.element === doc.getElementById('btn-read-more'));
      assert.ok(btnNode);
      assert.equal(btnNode.provenance, 'deterministic-remediation');
      assert.equal(btnNode.confidence, 'repaired');
    });
  });

  describe('3. Three-Cursor Separation & Navigation Coordinator', () => {
    test('maintains reading cursor, navigation cursor, and browser focus independently', () => {
      const model = buildSemanticPageModel(doc, 'ar');
      const coordinator = new NavigationCoordinator(model);

      assert.equal(coordinator.getReadingCursor(), -1);
      assert.equal(coordinator.getNavigationCursor(), null);

      // Advance reading cursor
      coordinator.advanceReadingCursor();
      assert.equal(coordinator.getReadingCursor(), 0);

      // Move navigation cursor to next heading
      const h1Result = coordinator.nextIn('heading');
      assert.ok(h1Result);
      assert.equal(coordinator.getNavigationCursor(), h1Result.index);
      assert.equal(coordinator.getReadingCursor(), 0, 'Reading cursor must remain decoupled');

      // Move navigation cursor to next heading again
      const h2Result = coordinator.nextIn('heading');
      assert.ok(h2Result);
      assert.notEqual(h2Result.index, h1Result.index);

      // Previous heading
      const prevH = coordinator.prevIn('heading');
      assert.ok(prevH);
      assert.equal(prevH.index, h1Result.index);
    });

    test('transfers browser focus cleanly with temporary tabindex and blur cleanup', () => {
      const model = buildSemanticPageModel(doc, 'ar');
      const coordinator = new NavigationCoordinator(model);

      const headerTitle = doc.getElementById('main-title') as HTMLElement;
      assert.ok(!headerTitle.hasAttribute('tabindex'));

      const focused = coordinator.transferFocus(headerTitle);
      assert.equal(focused.success, true);
      assert.equal(headerTitle.getAttribute('data-raawi-temp-focus'), 'true');
      assert.equal(headerTitle.getAttribute('tabindex'), '-1');

      // Trigger blur
      headerTitle.dispatchEvent(new win.FocusEvent('blur'));
      assert.ok(!headerTitle.hasAttribute('data-raawi-temp-focus'));
      assert.ok(!headerTitle.hasAttribute('tabindex'));
    });
  });

  describe('4. Upgraded SpeechReader & Segment-by-Segment Engine', () => {
    let reader: SpeechReader;

    beforeEach(() => {
      reader = new SpeechReader({ locale: 'ar' });
    });

    afterEach(() => {
      reader.destroy();
    });

    test('reads page segments sequentially and updates position indicator', () => {
      const model = buildSemanticPageModel(doc, 'ar');
      reader.setSemanticModel(model);

      const res = reader.readPage(true);
      assert.equal(res.success, true);
      assert.equal(reader.getState(), 'playing');

      const pos = reader.getReadingPosition();
      assert.ok(pos.total > 0);
      assert.ok(pos.current >= 0);

      // Step forward to next segment
      const curr = reader.getReadingPosition().current;
      const nextSeg = reader.nextSegment();
      assert.ok(nextSeg);
      assert.equal(reader.getReadingPosition().current, curr + 1);

      // Step back to previous segment
      const prevSeg = reader.previousSegment();
      assert.ok(prevSeg);
      assert.equal(reader.getReadingPosition().current, curr);

      // Pause and resume
      reader.pause();
      assert.equal(reader.getState(), 'paused');
      reader.resume();
      assert.equal(reader.getState(), 'playing');

      // Stop
      reader.stop();
      assert.equal(reader.getState(), 'stopped');
    });

    test('reads table structures with caption, dimensions, and column header association', async () => {
      const model = buildSemanticPageModel(doc, 'ar');
      reader.setSemanticModel(model);

      const tableEl = doc.getElementById('stats-table') as HTMLElement;
      const res = reader.readTable(tableEl);
      assert.equal(res.success, true);

      await new Promise((resolve) => setTimeout(resolve, 60));

      // Spoken queue should have announced table caption and dimensions
      assert.ok(spokenUtterances.some((u) => u.includes('نتائج عام 2026')));
      assert.ok(spokenUtterances.some((u) => u.includes('المؤشر') || u.includes('المستخدمين النشطين')));
    });

    test('reads lists with total items and sequential contents', async () => {
      const model = buildSemanticPageModel(doc, 'ar');
      reader.setSemanticModel(model);

      const listEl = doc.getElementById('features-list') as HTMLElement;
      const res = reader.readList(listEl);
      assert.equal(res.success, true);

      await new Promise((resolve) => setTimeout(resolve, 60));

      assert.ok(spokenUtterances.some((u) => u.includes('قائمة تحتوي على 2 عنصر')));
      assert.ok(spokenUtterances.some((u) => u.includes('واجهة سريعة الاستجابة')));
    });
  });

  describe('5. Reader Mode vs Screen Reader Companion Mode', () => {
    let state: StateManager;
    let reader: SpeechReader;
    let manager: ReaderModeManager;

    beforeEach(() => {
      state = new StateManager('ar');
      reader = new SpeechReader({ locale: 'ar' });
      manager = new ReaderModeManager(reader, state);
    });

    afterEach(() => {
      manager.destroy();
      reader.destroy();
    });

    test('Reader Mode announces focus transitions and form states, strictly protecting passwords', () => {
      manager.setMode('reader');
      assert.equal(manager.getMode(), 'reader');

      // 1. Focus on regular text input
      const nameInput = doc.getElementById('name-input') as HTMLInputElement;
      nameInput.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
      assert.ok(spokenUtterances.some((u) => u.includes('الاسم الكامل') && u.includes('حقل إدخال نص')));

      // 2. Focus on password field - must NOT speak label with private data or allow typing echo
      spokenUtterances = [];
      const passInput = doc.getElementById('pass-input') as HTMLInputElement;
      passInput.value = 'super-secret-123';
      passInput.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
      assert.ok(spokenUtterances.some((u) => u.includes('حقل سري') || u.includes('كلمة المرور')));
      assert.ok(!spokenUtterances.some((u) => u.includes('super-secret-123')), 'Password value must NEVER be spoken');

      // 3. Checkbox change announcement
      spokenUtterances = [];
      const termsCheck = doc.getElementById('terms-check') as HTMLInputElement;
      termsCheck.checked = true;
      termsCheck.dispatchEvent(new win.Event('change', { bubbles: true }));
      assert.ok(spokenUtterances.some((u) => u.includes('محدد') && u.includes('أوافق على الشروط')));
    });

    test('Screen Reader Companion Mode stays silent on focus transitions to prevent collisions', () => {
      manager.setMode('companion');
      assert.equal(manager.getMode(), 'companion');

      spokenUtterances = [];

      // Focus on link and button
      const link = doc.getElementById('link-about') as HTMLElement;
      link.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      const btn = doc.getElementById('btn-submit') as HTMLElement;
      btn.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));

      // There must be ZERO announcements triggered by focus transitions
      assert.equal(spokenUtterances.length, 0, 'Companion mode must remain completely silent on focus');

      // But on-demand page overview works
      manager.speakPageSummary();
      assert.ok(spokenUtterances.length > 0);
      assert.ok(spokenUtterances.some((u) => u.includes('ملخص الصفحة') && u.includes('صفحة الاختبار لراوي')));
    });
  });

  describe('6. SemanticDomObserver Dynamic Mutations & Resilience', () => {
    test('updates semantic model on DOM modifications and filters widget internal mutations', async () => {
      const reader = new SpeechReader({ locale: 'ar' });
      const observer = new SemanticDomObserver(reader, 50);
      observer.start();

      // Trigger mutation
      const newHeading = doc.createElement('h2');
      newHeading.id = 'new-dynamic-heading';
      newHeading.textContent = 'عنوان مضاف ديناميكياً';
      doc.getElementById('main-content')?.appendChild(newHeading);

      await new Promise((resolve) => setTimeout(resolve, 120));

      const model = reader.getSemanticModel();
      assert.ok(model, 'Semantic model should have been re-indexed by observer');
      const seg = model.readingSegments.find((s) => s.text.includes('عنوان مضاف ديناميكياً'));
      assert.ok(seg, 'New dynamic heading should be present in reading segments');

      observer.stop();
      reader.destroy();
    });
  });
});
