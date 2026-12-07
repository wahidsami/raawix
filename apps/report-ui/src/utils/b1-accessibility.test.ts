import test from 'node:test';
import assert from 'node:assert/strict';
import { getRouteTitle, getDocumentTitle } from './route-titles.ts';

function isArabicLocale(lang?: string | null): boolean {
  if (!lang) return false;
  const normalized = lang.trim().toLowerCase().replace(/_/g, '-');
  return normalized === 'ar' || normalized.startsWith('ar-');
}

test('isArabicLocale detects standard and regional Arabic locales', () => {
  assert.equal(isArabicLocale('ar'), true);
  assert.equal(isArabicLocale('ar-SA'), true);
  assert.equal(isArabicLocale('ar_EG'), true);
  assert.equal(isArabicLocale('AR-AE'), true);
  assert.equal(isArabicLocale('en'), false);
  assert.equal(isArabicLocale('en-US'), false);
  assert.equal(isArabicLocale(null), false);
  assert.equal(isArabicLocale(undefined), false);
});

test('getRouteTitle and getDocumentTitle return localized titles for all core and standalone routes', () => {
  assert.equal(getRouteTitle('/scans/new', 'en'), 'New On-the-fly Scan');
  assert.equal(getRouteTitle('/scans/new', 'ar'), 'فحص فوري جديد');
  assert.equal(getRouteTitle('/evidence', 'en'), 'Evidence Viewer');
  assert.equal(getRouteTitle('/evidence', 'ar'), 'عارض الأدلة');
  assert.equal(getRouteTitle('/login', 'en'), 'Sign In');
  assert.equal(getRouteTitle('/legacy-scan', 'en'), 'Legacy Scanner');
  assert.equal(getDocumentTitle('/scans', 'en'), 'On-the-fly Scans — Raawi X');
  assert.equal(getDocumentTitle('/scans', 'ar'), 'الفحوصات الفورية — راوي إكس');
});
