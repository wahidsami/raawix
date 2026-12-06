import assert from 'node:assert/strict';
import test from 'node:test';
import { ANALYTICS_COPY, ANALYTICS_TABS } from './analyticsCopy.ts';

test('all 8 analytics tabs have non-empty English and Arabic translations', () => {
  assert.equal(ANALYTICS_TABS.length, 8);
  for (const tab of ANALYTICS_TABS) {
    assert.ok(ANALYTICS_COPY.en.tabs[tab].trim().length > 0, `Missing EN label for ${tab}`);
    assert.ok(ANALYTICS_COPY.ar.tabs[tab].trim().length > 0, `Missing AR label for ${tab}`);
  }
});

test('all attention reason codes and score bands are localized in EN and AR', () => {
  const enBands = Object.keys(ANALYTICS_COPY.en.bands);
  const arBands = Object.keys(ANALYTICS_COPY.ar.bands);
  assert.deepEqual(enBands, arBands);

  const enReasons = Object.keys(ANALYTICS_COPY.en.reasons);
  const arReasons = Object.keys(ANALYTICS_COPY.ar.reasons);
  assert.deepEqual(enReasons, arReasons);
});
