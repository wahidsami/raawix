import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDate, formatDateTime } from './date-format.ts';

test('formatDateTime formats valid ISO UTC and timezone-offset timestamps in EN and AR', () => {
  const utc = '2026-12-01T10:00:00Z';
  const offset = '2026-12-03T08:00:00+02:00';

  const enUtc = formatDateTime(utc, 'en');
  const arUtc = formatDateTime(utc, 'ar');
  const enOffset = formatDateTime(offset, 'en');
  const arOffset = formatDateTime(offset, 'ar');

  for (const out of [enUtc, arUtc, enOffset, arOffset]) {
    assert.ok(out.length > 0);
    assert.ok(!out.includes('Invalid Date'));
    assert.ok(!out.includes('NaN'));
  }

  assert.match(enUtc, /2026/);
  assert.match(enOffset, /2026/);
});

test('formatDateTime returns localized fallback for null, undefined, empty string, and malformed timestamps', () => {
  const invalidInputs = [null, undefined, '', '   ', 'not-a-date', '2026-99-99T99:99:99Z', NaN];

  for (const input of invalidInputs) {
    const enOut = formatDateTime(input, 'en', 'Start time unavailable');
    const arOut = formatDateTime(input, 'ar', 'وقت البدء غير متاح');

    assert.equal(enOut, 'Start time unavailable');
    assert.equal(arOut, 'وقت البدء غير متاح');
    assert.ok(!enOut.includes('Invalid Date'));
    assert.ok(!arOut.includes('Invalid Date'));
  }
});

test('formatDate formats valid timestamps and falls back safely on invalid inputs', () => {
  const validEn = formatDate('2026-12-01T10:00:00Z', 'en');
  const validAr = formatDate('2026-12-01T10:00:00Z', 'ar');
  assert.match(validEn, /2026/);
  assert.ok(validAr.length > 0 && !validAr.includes('Invalid Date'));

  assert.equal(formatDate(null, 'en', 'Date unavailable'), 'Date unavailable');
  assert.equal(formatDate('', 'ar', 'التاريخ غير متاح'), 'التاريخ غير متاح');
});
