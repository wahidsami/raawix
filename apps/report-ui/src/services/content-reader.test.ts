import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  extractReadableBlocks,
  extractReadableTables,
  formatTableCell,
  formatTableRow,
  sectionBlocks,
} from './content-reader.js';

const dom = (html: string) => new JSDOM(html, { pretendToBeVisual: true });

function installGlobals(window: Window) {
  const browserWindow = window as Window & typeof globalThis;
  Object.assign(globalThis, {
    window,
    document: window.document,
    Node: browserWindow.Node,
    HTMLElement: browserWindow.HTMLElement,
    HTMLTableElement: browserWindow.HTMLTableElement,
  });
}

test('extracts headings and report descriptions in semantic document order', () => {
  const page = dom(`<main><nav><p>Navigation copy</p></nav><section><h1>Accessibility Findings</h1><p>Finding identity and impact.</p><h2>Verification</h2><p>Verify the control with a keyboard.</p></section></main>`);
  installGlobals(page.window as unknown as Window);
  const blocks = extractReadableBlocks(page.window.document.querySelector('main')!, 'en');
  assert.deepEqual(blocks.map((block) => block.text), [
    'Accessibility Findings',
    'Finding identity and impact.',
    'Verification',
    'Verify the control with a keyboard.',
  ]);
});

test('excludes hidden, live, sensitive, and interactive duplicate text', () => {
  const page = dom(`<main><h1>Finding</h1><p data-reader-block>Diagnostic description <button>View evidence</button></p><p aria-hidden="true">Hidden duplicate</p><div role="status">Live progress</div><input value="secret-token" aria-label="API token"></main>`);
  installGlobals(page.window as unknown as Window);
  const blocks = extractReadableBlocks(page.window.document.querySelector('main')!, 'en');
  assert.deepEqual(blocks.map((block) => block.text), ['Finding', 'Diagnostic description']);
});

test('section reading remains within the current heading hierarchy', () => {
  const page = dom(`<main><h1>Report</h1><p>Summary</p><section id="finding"><h2>Finding</h2><p>Diagnostic</p><h3>How to verify</h3><p>Keyboard steps</p></section><h2>Next finding</h2><p>Other diagnostic</p></main>`);
  installGlobals(page.window as unknown as Window);
  const blocks = extractReadableBlocks(page.window.document.querySelector('main')!, 'en');
  const selected = sectionBlocks(blocks, page.window.document.querySelector('#finding h2') as HTMLElement);
  assert.deepEqual(selected.map((block) => block.text), ['Finding', 'Diagnostic', 'How to verify', 'Keyboard steps']);
});

test('extracts Findings table headers, row context, and embedded action labels', () => {
  const page = dom(`<main><table aria-label="Accessibility Findings"><thead><tr><th scope="col">WCAG ID</th><th scope="col">Status</th><th scope="col">Message</th><th scope="col">Actions</th></tr></thead><tbody><tr><td>1.1.1 Name</td><td>Fail</td><td>No accessible name for apply-name. <code>#apply-name</code></td><td><button aria-label="View evidence for WCAG 1.1.1">View</button></td></tr></tbody></table></main>`);
  installGlobals(page.window as unknown as Window);
  const [table] = extractReadableTables(page.window.document.querySelector('main')!, 'en');
  assert.equal(table.name, 'Accessibility Findings');
  assert.equal(table.rowCount, 1);
  assert.equal(table.columnCount, 4);
  assert.match(formatTableCell(table, 0, 2, 'en'), /Message: No accessible name.*#apply-name/i);
  assert.match(formatTableRow(table, 0, 'en'), /WCAG ID: 1\.1\.1 Name.*Status: Fail.*Message:/i);
  assert.match(formatTableCell(table, 0, 3, 'en'), /Available actions: View evidence for WCAG 1\.1\.1/i);
});

test('supports Arabic table narration and RTL technical terminology', () => {
  const page = dom(`<main dir="rtl"><table aria-label="نتائج إمكانية الوصول"><thead><tr><th>معيار WCAG</th><th>الحالة</th></tr></thead><tbody><tr><td>4.1.2 A</td><td>فشل</td></tr></tbody></table></main>`);
  installGlobals(page.window as unknown as Window);
  const [table] = extractReadableTables(page.window.document.querySelector('main')!, 'ar');
  assert.match(formatTableCell(table, 0, 0, 'ar'), /معيار WCAG: 4\.1\.2 A/);
  assert.match(formatTableCell(table, 0, 1, 'ar'), /الحالة: فشل/);
});
