import assert from 'node:assert/strict';
import test from 'node:test';
import { formatSimpleActivityEvent, shortenUrlForDisplay } from './scan-events-i18n.ts';

test('formatSimpleActivityEvent maps known SSE events to EN and AR human-friendly labels', () => {
  const cases: Array<[string, string, string]> = [
    ['crawl_discovered', 'Page discovered', 'تم اكتشاف صفحة'],
    ['page_started', 'Scanning page', 'جارٍ فحص الصفحة'],
    ['screenshot_ready', 'Screenshot captured', 'تم التقاط لقطة الشاشة'],
    ['page_done', 'Page scanning completed', 'اكتمل فحص الصفحة'],
    ['layer_status', 'Accessibility analysis updated', 'تم تحديث تحليل إمكانية الوصول'],
    ['agent_started', 'AI analysis started', 'بدأ تحليل الذكاء الاصطناعي'],
    ['agent_done', 'AI analysis completed', 'اكتمل تحليل الذكاء الاصطناعي'],
    ['scan_done', 'Scan completed', 'اكتمل الفحص'],
    ['error', 'Scan encountered an error', 'حدث خطأ أثناء الفحص'],
  ];

  for (const [type, expectedEn, expectedAr] of cases) {
    const en = formatSimpleActivityEvent(
      { type, url: 'https://example.com/about', timestamp: '2026-12-03T10:00:00Z' },
      'en'
    );
    const ar = formatSimpleActivityEvent(
      { type, url: 'https://example.com/about', timestamp: '2026-12-03T10:00:00Z' },
      'ar'
    );
    assert.equal(en.label, expectedEn);
    assert.equal(ar.label, expectedAr);
    assert.equal(en.targetDisplay, 'example.com/about');
  }
});

test('formatSimpleActivityEvent uses page title when available and safe fallback for unknown event types', () => {
  const unknownEn = formatSimpleActivityEvent(
    { type: 'custom_internal_hook', url: 'https://example.com/', timestamp: '2026-12-03T10:00:00Z' },
    'en',
    { 'https://example.com/': 'Home Page' }
  );
  const unknownAr = formatSimpleActivityEvent(
    { type: 'custom_internal_hook', timestamp: '2026-12-03T10:00:00Z' },
    'ar'
  );

  assert.equal(unknownEn.label, 'Scanner activity updated');
  assert.equal(unknownEn.targetDisplay, 'Home Page');
  assert.equal(unknownAr.label, 'تم تحديث نشاط الفحص');
  assert.equal(unknownAr.targetDisplay, null);
});

test('shortenUrlForDisplay preserves readable domain/path and truncates long URLs cleanly', () => {
  assert.equal(shortenUrlForDisplay('https://example.com/'), 'example.com');
  const longUrl = 'https://example.com/' + 'a'.repeat(80);
  const shortened = shortenUrlForDisplay(longUrl);
  assert.ok(shortened && shortened.length <= 52 && shortened.endsWith('...'));
});
