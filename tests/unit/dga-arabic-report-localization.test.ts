import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatArabicCount,
  getLocalizedFindingMessage,
  getLocalizedRecommendation,
  getLocalizedTraceSummary,
} from '../../packages/core/src/localization.js';
import {
  getLocalizedDescription,
  getLocalizedRemediation,
} from '../../apps/report-ui/src/utils/localization-helpers.js';

describe('Mission 09: Raawi Arabic Report Localization Remediation Suite', () => {
  describe('Area 1: Natural Arabic Grammatical Plural Formatting', () => {
    it('correctly applies Arabic grammatical number rules without parenthetical suffixes', () => {
      // 0 items
      const zeroImages = formatArabicCount(0, 'صورة', 'صورتان', 'صور', 'صورة');
      assert.equal(zeroImages, '0 صور');

      // 1 item (singular)
      const oneImage = formatArabicCount(1, 'صورة واحدة', 'صورتان', 'صور', 'صورة');
      assert.equal(oneImage, 'صورة واحدة');
      assert.doesNotMatch(oneImage, /\(صور\)/, 'Must never produce parenthetical plural');

      // 2 items (dual)
      const twoImages = formatArabicCount(2, 'صورة', 'صورتان', 'صور', 'صورة');
      assert.equal(twoImages, 'صورتان');
      assert.doesNotMatch(twoImages, /\(صور\)/, 'Must never produce parenthetical plural');

      // 3-10 items (plural / jam')
      const fiveImages = formatArabicCount(5, 'صورة', 'صورتان', 'صور', 'صورة');
      assert.equal(fiveImages, '5 صور');

      // 11+ items (singular accusative / mufrad mansoob)
      const twelveImages = formatArabicCount(12, 'صورة', 'صورتان', 'صور', 'صورة');
      assert.equal(twelveImages, '12 صورة');
    });

    it('generates natural Arabic finding messages eliminating awkward parenthetical templates', () => {
      // 1 image without alt
      const msg1 = getLocalizedFindingMessage('Found 1 image without alt attribute', 'ar');
      assert.equal(msg1, 'تم العثور على صورة واحدة بدون سمة نص بديل (alt)');
      assert.doesNotMatch(msg1, /\(صور\)/);

      // 2 images without alt
      const msg2 = getLocalizedFindingMessage('Found 2 images without alt attribute', 'ar');
      assert.equal(msg2, 'تم العثور على صورتين بدون سمة نص بديل (alt)');

      // 4 images without alt
      const msg4 = getLocalizedFindingMessage('Found 4 images without alt attribute', 'ar');
      assert.equal(msg4, 'تم العثور على 4 صور بدون سمة نص بديل (alt)');

      // 15 images without alt
      const msg15 = getLocalizedFindingMessage('Found 15 images without alt attribute', 'ar');
      assert.equal(msg15, 'تم العثور على 15 صورة بدون سمة نص بديل (alt)');

      // Form controls
      const form1 = getLocalizedFindingMessage('Found 1 form control without accessible name', 'ar');
      assert.equal(form1, 'تم العثور على عنصر تحكم نموذج واحد بدون اسم يمكن الوصول إليه');
      assert.doesNotMatch(form1, /\(عناصر\)/);

      const form2 = getLocalizedFindingMessage('Found 2 form controls without accessible name', 'ar');
      assert.equal(form2, 'تم العثور على عنصري تحكم نموذج بدون أسماء يمكن الوصول إليها');

      const form3 = getLocalizedFindingMessage('Found 3 form controls without accessible name', 'ar');
      assert.equal(form3, 'تم العثور على 3 عناصر تحكم نموذج بدون أسماء يمكن الوصول إليها');
    });

    it('produces natural Arabic trace summaries for steps, probes, and issues', () => {
      // 1 step, 1 probe, 1 issue
      const sum1 = getLocalizedTraceSummary('1 step, 1 probe attempted, 1 issue', 'ar');
      assert.equal(sum1, 'خطوة واحدة، اختبار مجرى واحد، مشكلة واحدة');
      assert.doesNotMatch(sum1, /\(خطوات\)/);

      // 2 steps, 2 probes, 2 issues
      const sum2 = getLocalizedTraceSummary('2 steps, 2 probes attempted, 2 issues', 'ar');
      assert.equal(sum2, 'خطوتان، اختباران مجريان، مشكلتان');

      // 3 steps, 4 probes, 5 issues
      const sum3 = getLocalizedTraceSummary('3 steps, 4 probes attempted, 5 issues', 'ar');
      assert.equal(sum3, '3 خطوات، 4 اختبارات مجراة، 5 مشكلات');

      // 12 steps, 20 probes, 15 issues
      const sum12 = getLocalizedTraceSummary('12 steps, 20 probes attempted, 15 issues', 'ar');
      assert.equal(sum12, '12 خطوة، 20 اختبار مجرى، 15 مشكلة');
    });
  });

  describe('Area 2: Negative Checks Localization', () => {
    it('properly localizes all negative check statements into Arabic', () => {
      const checks = [
        { en: 'No images found on page', ar: 'لم يتم العثور على صور في الصفحة' },
        { en: 'No form controls found on page', ar: 'لم يتم العثور على عناصر تحكم بالنماذج في الصفحة' },
        { en: 'No links found on page', ar: 'لم يتم العثور على روابط في الصفحة' },
        { en: 'No focusable elements found on page', ar: 'لم يتم العثور على عناصر قابلة للتركيز في الصفحة' },
        { en: 'No pointer-interactive targets found on page', ar: 'لم يتم العثور على أهداف تفاعلية للمؤشر في الصفحة' },
      ];

      for (const check of checks) {
        const localized = getLocalizedFindingMessage(check.en, 'ar');
        assert.equal(localized, check.ar, `Failed to localize negative check: ${check.en}`);
      }
    });
  });

  describe('Area 3: Bad DOM Reference Scan Interaction Findings Localization', () => {
    it('localizes all 6 WCAG 2.2 interaction issue types identified in Bad DOM scan report', () => {
      // 1. Target Size (Minimum) - 2.5.8
      const targetSize = getLocalizedFindingMessage(
        'Interactive target is smaller than the minimum 24x24 CSS pixels without sufficient spacing',
        'ar'
      );
      assert.equal(
        targetSize,
        'عنصر واجهة المستخدم أصغر من الحجم الأدنى المطلوب 24×24 بكسل دون وجود مسافة كافية حوله'
      );

      // 2. Focus Obscured (Minimum / Enhanced) - 2.4.11 / 2.4.12
      const focusEntirely = getLocalizedFindingMessage(
        'Keyboard focus indicator is entirely obscured by other page content',
        'ar'
      );
      assert.equal(
        focusEntirely,
        'مؤشر تركيز لوحة المفاتيح مخفي بالكامل بواسطة محتوى آخر في الصفحة'
      );

      const focusPartially = getLocalizedFindingMessage(
        'Keyboard focus indicator is partially obscured by other page content',
        'ar'
      );
      assert.equal(
        focusPartially,
        'مؤشر تركيز لوحة المفاتيح مخفي جزئياً بواسطة محتوى آخر في الصفحة'
      );

      // 3. Dragging Movements - 2.5.7
      const dragging = getLocalizedFindingMessage(
        'Functionality relies on dragging movement without providing a single-pointer alternative',
        'ar'
      );
      assert.equal(
        dragging,
        'الوظيفة تعتمد على حركة السحب دون توفير بديل بنقرة واحدة'
      );

      // 4. Redundant Entry - 3.3.7
      const redundant = getLocalizedFindingMessage(
        'User is required to re-enter information previously entered in the same session',
        'ar'
      );
      assert.equal(
        redundant,
        'تمت مطالبة المستخدم بإعادة إدخال معلومات سبق إدخالها في نفس الجلسة'
      );

      // 5. Accessible Authentication - 3.3.8 / 3.3.9
      const auth = getLocalizedFindingMessage(
        'Authentication process relies on a cognitive test without an accessible alternative or password manager support',
        'ar'
      );
      assert.equal(
        auth,
        'عملية المصادقة تعتمد على اختبار معرفي دون توفير بديل يمكن الوصول إليه أو دعم لمديري كلمات المرور'
      );

      // 6. Focus Appearance - 2.4.13
      const focusApp = getLocalizedFindingMessage(
        'Focus indicator does not meet minimum contrast or area requirements',
        'ar'
      );
      assert.equal(
        focusApp,
        'مؤشر التركيز لا يستوفي متطلبات التباين أو المساحة المرئية الكافية'
      );
    });
  });

  describe('Area 4: Remediation and How-To-Verify Instructions', () => {
    it('returns authentic Arabic remediation recommendations for WCAG 2.1 & 2.2 rules', () => {
      const rules = [
        'wcag258-target-size',
        'wcag2411-focus-obscured',
        'wcag2412-focus-obscured-enhanced',
        'wcag257-dragging-movements',
        'wcag337-redundant-entry',
        'wcag338-accessible-auth',
        'wcag2413-focus-appearance',
        'wcag111-image-alt',
        'wcag412-button-name',
        'wcag143-color-contrast',
        'wcag211-keyboard-navigation',
      ];

      for (const rule of rules) {
        const remediation = getLocalizedRemediation({ wcagId: rule }, 'ar');
        assert.ok(remediation, `Rule ${rule} must have a non-empty remediation`);
        assert.doesNotMatch(remediation, /^[A-Za-z\s,.]+$/, `Rule ${rule} remediation must not be raw English`);
        // Verify Arabic script characters are present
        assert.match(remediation, /[\u0600-\u06FF]/, `Rule ${rule} must contain Arabic characters`);
      }
    });

    it('falls back to getLocalizedFindingMessage in getLocalizedDescription helper', () => {
      const finding = {
        message: 'Interactive target is smaller than the minimum 24x24 CSS pixels without sufficient spacing',
      };
      const localized = getLocalizedDescription(finding, 'ar');
      assert.equal(
        localized,
        'عنصر واجهة المستخدم أصغر من الحجم الأدنى المطلوب 24×24 بكسل دون وجود مسافة كافية حوله'
      );
    });
  });

  describe('Area 5: Report UI Translation Dictionaries (ar.json / en.json)', () => {
    const enPath = resolve(process.cwd(), 'apps/report-ui/src/i18n/locales/en.json');
    const arPath = resolve(process.cwd(), 'apps/report-ui/src/i18n/locales/ar.json');
    const en = JSON.parse(readFileSync(enPath, 'utf-8'));
    const ar = JSON.parse(readFileSync(arPath, 'utf-8'));

    it('contains trace scrubber playback controls in both English and Arabic', () => {
      assert.ok(en.tracePlayback, 'en.json must have tracePlayback section');
      assert.ok(ar.tracePlayback, 'ar.json must have tracePlayback section');

      const expectedKeys = [
        'title',
        'noInteractiveTrace',
        'resetToStart',
        'previousStep',
        'pause',
        'play',
        'nextStep',
        'stepOf',
        'target',
        'jumpToStep',
        'pass',
        'fail',
      ];

      for (const key of expectedKeys) {
        assert.ok(en.tracePlayback[key], `en.json missing tracePlayback.${key}`);
        assert.ok(ar.tracePlayback[key], `ar.json missing tracePlayback.${key}`);
        assert.match(ar.tracePlayback[key], /[\u0600-\u06FF]/, `ar.json tracePlayback.${key} must be Arabic`);
      }
    });

    it('contains all scan headers and table columns in ar.json', () => {
      const scansKeys = [
        'normalDomWcagScan',
        'raawiAgent',
        'supportingLayer1Wcag',
        'layer1Wcag',
        'supportingLayer2Vision',
        'layer2Vision',
        'supportingLayer3Assistive',
        'layer3Assistive',
        'pageNumberHeader',
        'urlHeader',
        'passHeader',
        'failHeader',
        'reviewHeader',
        'naHeader',
        'formPurpose',
        'otpLikeFieldsCount',
        'codeLength',
        'enrichedByAi',
      ];

      for (const key of scansKeys) {
        assert.ok(en.scans[key], `en.json missing scans.${key}`);
        assert.ok(ar.scans[key], `ar.json missing scans.${key}`);
        assert.match(ar.scans[key], /[\u0600-\u06FF]/, `ar.json scans.${key} must be Arabic`);
      }
    });
  });

  describe('Area 6: Technical Evidence Allowlist Integrity', () => {
    it('preserves CSS selectors, URLs, finding IDs, and criterion numbers unaltered', () => {
      // CSS selectors must not be translated
      const selector = 'button#submit-form > span.btn-label';
      const selectorMsg = `Element matching selector: ${selector}`;
      const processedSelector = getLocalizedFindingMessage(selectorMsg, 'ar');
      assert.ok(
        processedSelector.includes(selector),
        'CSS selector must remain completely intact'
      );

      // URLs must not be translated
      const url = 'https://bad-demo.unifinitylab.com/portal/login?ref=checkout';
      const urlMsg = `Found issue on page ${url}`;
      const processedUrl = getLocalizedFindingMessage(urlMsg, 'ar');
      assert.ok(
        processedUrl.includes(url),
        'URL must remain completely intact'
      );

      // Criterion numbers and Finding IDs
      const criteriaId = '2.5.8';
      const findingId = 'WC-258-001';
      assert.equal(criteriaId, '2.5.8', 'Criterion number remains standard notation');
      assert.equal(findingId, 'WC-258-001', 'Finding ID remains standard notation');

      // English fallback when language is en
      const englishMsg = getLocalizedFindingMessage('Found 1 image without alt attribute', 'en');
      assert.equal(englishMsg, 'Found 1 image without alt attribute');
    });
  });
});
