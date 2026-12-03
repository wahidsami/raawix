import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPageDiscoveryTree, flattenPageTree } from './scan-tree.ts';

test('buildPageDiscoveryTree links children strictly via explicit parentUrl', () => {
  const roots = buildPageDiscoveryTree([
    {
      type: 'crawl_discovered',
      url: 'https://example.com/',
      depth: 0,
      timestamp: '2026-12-03T10:00:00Z',
      metadata: { source: 'seed' },
    },
    {
      type: 'crawl_discovered',
      url: 'https://example.com/about',
      parentUrl: 'https://example.com/',
      depth: 1,
      timestamp: '2026-12-03T10:00:01Z',
      metadata: { source: 'crawl' },
    },
    {
      type: 'page_done',
      url: 'https://example.com/about',
      pageNumber: 2,
      timestamp: '2026-12-03T10:00:05Z',
      summary: { findingsCount: 3, visionCount: 1 },
    },
  ]);

  assert.equal(roots.length, 1);
  assert.equal(roots[0].url, 'https://example.com/');
  assert.equal(roots[0].children.length, 1);
  assert.equal(roots[0].children[0].url, 'https://example.com/about');
  assert.equal(roots[0].children[0].status, 'completed');
  assert.equal(roots[0].children[0].findingsCount, 3);
});

test('buildPageDiscoveryTree does NOT infer parent/child from URL path similarity alone', () => {
  const roots = buildPageDiscoveryTree([], [
    { pageNumber: 1, url: 'https://example.com/', title: 'Home' },
    { pageNumber: 2, url: 'https://example.com/products/widget', title: 'Widget' },
  ]);

  // Without explicit parentUrl from crawl_discovered, both remain root nodes
  assert.equal(roots.length, 2);
  assert.equal(roots[0].children.length, 0);
  assert.equal(roots[1].children.length, 0);
  assert.equal(flattenPageTree(roots).length, 2);
});
