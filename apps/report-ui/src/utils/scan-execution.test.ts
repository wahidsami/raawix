import assert from 'node:assert/strict';
import test from 'node:test';
import { deriveExecutionStages } from './scan-execution.ts';

test('DNS failure before discovery marks Queued=done, Discovering=error, Scanning=pending, Evaluating=pending', () => {
  const stages = deriveExecutionStages({
    status: 'failed',
    pagesDiscovered: 0,
    pagesCompleted: 0,
    pagesPending: 0,
    currentUrl: null,
    currentLayer: null,
  });

  assert.deepEqual(stages, [
    { id: 'queued', state: 'done' },
    { id: 'discovering', state: 'error' },
    { id: 'scanning', state: 'pending' },
    { id: 'evaluating', state: 'pending' },
  ]);
});

test('Failure during page crawling marks Queued=done, Discovering=done, Scanning=error, Evaluating=pending', () => {
  const stages = deriveExecutionStages({
    status: 'failed',
    pagesDiscovered: 4,
    pagesCompleted: 1,
    pagesPending: 3,
    currentUrl: 'https://example.com/about',
    currentLayer: null,
  });

  assert.deepEqual(stages, [
    { id: 'queued', state: 'done' },
    { id: 'discovering', state: 'done' },
    { id: 'scanning', state: 'error' },
    { id: 'evaluating', state: 'pending' },
  ]);
});

test('Failure during accessibility evaluation marks Queued/Discovering/Scanning=done, Evaluating=error', () => {
  const stages = deriveExecutionStages({
    status: 'failed',
    pagesDiscovered: 2,
    pagesCompleted: 2,
    pagesPending: 0,
    currentUrl: 'https://example.com/contact',
    currentLayer: 'Agent',
    hasEvaluationEvidence: true,
  });

  assert.deepEqual(stages, [
    { id: 'queued', state: 'done' },
    { id: 'discovering', state: 'done' },
    { id: 'scanning', state: 'done' },
    { id: 'evaluating', state: 'error' },
  ]);
});

test('Canceled scan distinguishes canceled stage from error', () => {
  const stages = deriveExecutionStages({
    status: 'canceled',
    pagesDiscovered: 3,
    pagesCompleted: 1,
    pagesPending: 2,
    currentUrl: 'https://example.com/news',
    currentLayer: null,
  });

  assert.deepEqual(stages, [
    { id: 'queued', state: 'done' },
    { id: 'discovering', state: 'done' },
    { id: 'scanning', state: 'canceled' },
    { id: 'evaluating', state: 'pending' },
  ]);
});

test('Running scan with 0 pending and completed > 0 advances stage to Evaluating & Finalizing', () => {
  const stages = deriveExecutionStages({
    status: 'running',
    pagesDiscovered: 2,
    pagesCompleted: 2,
    pagesPending: 0,
    currentUrl: null,
    currentLayer: null,
  });

  assert.deepEqual(stages, [
    { id: 'queued', state: 'done' },
    { id: 'discovering', state: 'done' },
    { id: 'scanning', state: 'done' },
    { id: 'evaluating', state: 'current' },
  ]);
});

test('Completed scan marks all 4 stages done', () => {
  const stages = deriveExecutionStages({
    status: 'completed',
    pagesDiscovered: 5,
    pagesCompleted: 5,
    pagesPending: 0,
    currentUrl: null,
    currentLayer: null,
  });

  assert.deepEqual(stages, [
    { id: 'queued', state: 'done' },
    { id: 'discovering', state: 'done' },
    { id: 'scanning', state: 'done' },
    { id: 'evaluating', state: 'done' },
  ]);
});
