import assert from 'node:assert/strict';
import test from 'node:test';
import { apiClient } from './api.ts';

test('startEntityPropertyScan posts to entity property scan endpoint (ENTITY_PROPERTY context)', async () => {
  const calls: Array<{ url: string; method?: string; body?: string }> = [];
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;

  globalThis.localStorage = {
    getItem: () => 'test-token',
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return new Response(
      JSON.stringify({
        scanId: 'scan_entity_123',
        scanContext: 'ENTITY_PROPERTY',
        entityId: 'entity-1',
        propertyId: 'prop-1',
        status: 'accepted',
        message: 'Entity property scan job queued',
      }),
      { status: 202, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const res = await apiClient.startEntityPropertyScan('entity-1', 'prop-1', {
      seedUrl: 'https://portal.example.gov.sa',
      maxPages: 100,
      maxDepth: 5,
      scanMode: 'domain',
    });

    assert.equal(calls.length, 1);
    assert.equal(
      calls[0].url,
      'http://localhost:3001/api/entities/entity-1/properties/prop-1/scans/start'
    );
    assert.equal(calls[0].method, 'POST');
    assert.deepEqual(JSON.parse(calls[0].body || '{}'), {
      seedUrl: 'https://portal.example.gov.sa',
      maxPages: 100,
      maxDepth: 5,
      scanMode: 'domain',
    });
    assert.equal(res.scanId, 'scan_entity_123');
    assert.equal(res.scanContext, 'ENTITY_PROPERTY');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
  }
});

test('startScan posts to on-the-fly scan endpoint (ON_THE_FLY context)', async () => {
  const calls: Array<{ url: string; method?: string; body?: string }> = [];
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;

  globalThis.localStorage = {
    getItem: () => 'test-token',
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  };

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method,
      body: typeof init?.body === 'string' ? init.body : undefined,
    });
    return new Response(
      JSON.stringify({
        scanId: 'scan_onthefly_456',
        scanContext: 'ON_THE_FLY',
        status: 'accepted',
        message: 'Scan job queued',
      }),
      { status: 202, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const res = await apiClient.startScan({
      seedUrl: 'https://example.com',
      maxPages: 25,
      maxDepth: 2,
    });

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://localhost:3001/api/scans/start');
    assert.equal(calls[0].method, 'POST');
    assert.equal(res.scanId, 'scan_onthefly_456');
    assert.equal(res.scanContext, 'ON_THE_FLY');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
  }
});

test('concurrent identical getScanDetail calls deduplicate to a single fetch', async () => {
  let fetchCount = 0;
  const originalFetch = globalThis.fetch;
  const originalLocalStorage = globalThis.localStorage;

  globalThis.localStorage = {
    getItem: () => 'test-token',
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  };

  globalThis.fetch = (async () => {
    fetchCount += 1;
    await new Promise((r) => setTimeout(r, 15));
    return new Response(
      JSON.stringify({ scanId: 'scan_dedup_1', status: 'running' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const [a, b, c] = await Promise.all([
      apiClient.getScanDetail('scan_dedup_1'),
      apiClient.getScanDetail('scan_dedup_1'),
      apiClient.getScanDetail('scan_dedup_1'),
    ]);
    assert.equal(fetchCount, 1);
    assert.equal(a.scanId, 'scan_dedup_1');
    assert.equal(b.scanId, 'scan_dedup_1');
    assert.equal(c.scanId, 'scan_dedup_1');
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.localStorage = originalLocalStorage;
  }
});
