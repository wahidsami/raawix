import assert from 'node:assert/strict';
import test from 'node:test';
import { getScanDisplayName } from './scan-display.ts';

test('getScanDisplayName prioritizes persisted custom scan name', () => {
  const name = getScanDisplayName(
    {
      scanId: 'scan_1',
      name: 'Q4 Accessibility Regression',
      hostname: 'bad-demo.unifinitylab.com',
      startedAt: '2026-12-03T03:56:00Z',
    },
    'en'
  );
  assert.equal(name, 'Q4 Accessibility Regression');
});

test('getScanDisplayName uses website display name when present and no custom name exists', () => {
  const en = getScanDisplayName(
    {
      scanId: 'scan_2',
      name: null,
      hostname: 'portal.example.gov.sa',
      startedAt: '2026-12-03T08:00:00Z',
      property: {
        domain: 'portal.example.gov.sa',
        displayNameEn: 'Citizen Services Portal',
        displayNameAr: 'بوابة خدمات المواطنين',
      },
    },
    'en'
  );
  const ar = getScanDisplayName(
    {
      scanId: 'scan_2',
      name: '',
      hostname: 'portal.example.gov.sa',
      startedAt: '2026-12-03T08:00:00Z',
      property: {
        domain: 'portal.example.gov.sa',
        displayNameEn: 'Citizen Services Portal',
        displayNameAr: 'بوابة خدمات المواطنين',
      },
    },
    'ar'
  );

  assert.ok(en.startsWith('Citizen Services Portal — '));
  assert.ok(ar.startsWith('بوابة خدمات المواطنين — '));
  assert.ok(!en.includes('Untitled'));
});

test('getScanDisplayName uses domain or standalone URL when website name is absent', () => {
  const fromDomain = getScanDisplayName(
    {
      scanId: 'scan_3',
      name: null,
      hostname: 'bad-demo.unifinitylab.com',
      startedAt: '2026-12-03T03:56:00Z',
    },
    'en'
  );
  assert.ok(fromDomain.startsWith('bad-demo.unifinitylab.com — '));

  const fromStandaloneUrl = getScanDisplayName(
    {
      scanId: 'scan_4',
      name: '   ',
      seedUrl: 'https://standalone.example.org/login',
      startedAt: '2026-12-03T03:56:00Z',
    },
    'en'
  );
  assert.ok(fromStandaloneUrl.startsWith('standalone.example.org — '));
});

test('getScanDisplayName handles missing or invalid timestamps without Invalid Date', () => {
  const missingTs = getScanDisplayName(
    {
      scanId: 'scan_5',
      hostname: 'bad-demo.unifinitylab.com',
      startedAt: null,
    },
    'en'
  );
  assert.equal(missingTs, 'bad-demo.unifinitylab.com');

  const invalidTs = getScanDisplayName(
    {
      scanId: 'scan_6',
      hostname: 'bad-demo.unifinitylab.com',
      startedAt: 'not-a-timestamp',
    },
    'ar'
  );
  assert.equal(invalidTs, 'bad-demo.unifinitylab.com');
  assert.ok(!invalidTs.includes('Invalid Date'));
});
