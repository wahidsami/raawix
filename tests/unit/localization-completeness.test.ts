import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { wcagRulesMap, getWCAGRule, getWCAGRuleTitle, getWCAGRuleDescription } from '../../packages/core/src/wcag-metadata.js';
import { pdfTranslations, getPDFTranslation } from '../../apps/scanner/src/utils/pdf-i18n.js';
import { getLocalizedIssueTitle, getLocalizedRemediation, getLocalizedDescription } from '../../apps/report-ui/src/utils/localization-helpers.js';

describe('Arabic Localization Completeness Suite', () => {
  it('guarantees 100% key parity between en.json and ar.json in report-ui', () => {
    const enPath = resolve('apps/report-ui/src/i18n/locales/en.json');
    const arPath = resolve('apps/report-ui/src/i18n/locales/ar.json');

    const en = JSON.parse(readFileSync(enPath, 'utf-8'));
    const ar = JSON.parse(readFileSync(arPath, 'utf-8'));

    function getKeys(obj: any, prefix = ''): string[] {
      return Object.keys(obj).flatMap((k) => {
        const next = prefix ? `${prefix}.${k}` : k;
        return typeof obj[k] === 'object' && obj[k] !== null && !Array.isArray(obj[k])
          ? getKeys(obj[k], next)
          : [next];
      });
    }

    const enKeys = new Set(getKeys(en));
    const arKeys = new Set(getKeys(ar));

    const missingInAr = [...enKeys].filter((k) => !arKeys.has(k));
    const missingInEn = [...arKeys].filter((k) => !enKeys.has(k));

    assert.equal(missingInAr.length, 0, `Keys present in en.json but missing in ar.json: ${missingInAr.join(', ')}`);
    assert.equal(missingInEn.length, 0, `Keys present in ar.json but missing in en.json: ${missingInEn.join(', ')}`);
  });

  it('guarantees all registered WCAG criteria have non-empty Arabic titles and descriptions', () => {
    const wcagIds = Object.keys(wcagRulesMap);
    assert.ok(wcagIds.length >= 19, 'Must have at least 19 registered criteria');

    for (const id of wcagIds) {
      const rule = wcagRulesMap[id];
      assert.ok(rule.title.ar, `Missing Arabic title for WCAG ${id}`);
      assert.ok(rule.title.en, `Missing English title for WCAG ${id}`);
      assert.ok(rule.description.ar, `Missing Arabic description for WCAG ${id}`);
      assert.ok(rule.description.en, `Missing English description for WCAG ${id}`);

      // Verify helper functions
      assert.equal(getWCAGRuleTitle(id, 'ar'), rule.title.ar);
      assert.equal(getWCAGRuleTitle(id, 'en'), rule.title.en);
      assert.equal(getWCAGRuleDescription(id, 'ar'), rule.description.ar);
      assert.equal(getWCAGRuleDescription(id, 'en'), rule.description.en);
    }
  });

  it('guarantees 100% key parity in PDF export translations', () => {
    const enKeys = Object.keys(pdfTranslations.en) as Array<keyof typeof pdfTranslations.en>;
    const arKeys = Object.keys(pdfTranslations.ar) as Array<keyof typeof pdfTranslations.ar>;

    assert.equal(enKeys.length, arKeys.length);
    for (const key of enKeys) {
      assert.ok(pdfTranslations.ar[key], `Missing Arabic PDF translation for key: ${key}`);
      assert.equal(typeof pdfTranslations.ar[key], 'string');
      assert.ok(pdfTranslations.ar[key].trim().length > 0);
    }
  });

  it('verifies report-ui localization-helpers pull localized titles and descriptions directly from metadata', () => {
    // 1. WCAG rule 1.1.1
    const localizedTitleAr = getLocalizedIssueTitle({ wcagId: '1.1.1', source: 'dom' }, (k, d) => d, 'ar');
    assert.equal(localizedTitleAr, 'المحتوى غير النصي - نص بديل');

    const localizedTitleEn = getLocalizedIssueTitle({ wcagId: '1.1.1', source: 'dom' }, (k, d) => d, 'en');
    assert.equal(localizedTitleEn, 'Non-text Content - Alt Text');

    // 2. WCAG 2.2 rule 2.5.8
    const localized258Ar = getLocalizedIssueTitle({ wcagId: '2.5.8', source: 'dom' }, (k, d) => d, 'ar');
    assert.ok(localized258Ar.includes('هدف') || localized258Ar.includes('مؤشر'));

    // 3. Remediation and description helpers
    const remediationAr = getLocalizedRemediation({ wcagId: '1.1.1' }, 'ar');
    assert.ok(remediationAr.includes('الصور'));

    const descriptionAr = getLocalizedDescription({ wcagId: '1.1.1' }, 'ar');
    assert.ok(descriptionAr.includes('الصور'));
  });
});
