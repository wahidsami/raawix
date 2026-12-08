import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  extractReadableBlocks,
  extractReadableTables,
  eligibleReadableTables,
  formatTableCell,
  formatTableField,
  formatTableSummary,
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

test('models a ten-column public assessment row and complete action context', () => {
  const headers = ['Request ID', 'Visitor', 'Email', 'Website', 'Submitted', 'Scan Status', 'PDF', 'Excel', 'Email Status', 'Actions'];
  const values = ['BASIR-PUB-1', 'Waheed Sami', 'person@example.test', 'example.test', 'Dec 7, 2026', 'Completed', 'Ready', 'Ready', 'Accepted by Provider'];
  const page = dom(`<main><table aria-label="Public assessment requests"><thead><tr>${headers.map((header) => `<th scope="col">${header}</th>`).join('')}</tr></thead><tbody><tr>${values.map((value) => `<td>${value}</td>`).join('')}<td><button aria-label="Details for request BASIR-PUB-1">Details</button></td></tr></tbody></table></main>`);
  installGlobals(page.window as unknown as Window);
  const [table] = extractReadableTables(page.window.document.querySelector('main')!, 'en');
  assert.equal(table.rowCount, 1);
  assert.equal(table.columnCount, 10);
  assert.equal(table.rows[0].length, 10);
  const row = formatTableRow(table, 0, 'en');
  assert.match(row, /Request ID: BASIR-PUB-1/);
  assert.match(row, /Email Status: Accepted by Provider/);
  assert.match(row, /Actions: Details\. Available action: Details for request BASIR-PUB-1/i);
});

test('normalizes colspan, rowspan, headers, and logical column positions', () => {
  const page = dom(`<main><table><caption>Spanning records</caption><thead><tr><th id="name" colspan="2" scope="col">Identity</th><th id="state" scope="col">State</th></tr></thead><tbody><tr><th id="account" rowspan="2" scope="row">Account A</th><td headers="name">Primary</td><td headers="state">Active</td></tr><tr><td headers="name">Secondary</td><td headers="state">Paused</td></tr></tbody></table></main>`);
  installGlobals(page.window as unknown as Window);
  const [table] = extractReadableTables(page.window.document.querySelector('main')!, 'en');
  assert.equal(table.columnCount, 3);
  assert.deepEqual(table.rows[0].map((cell) => cell.columnIndex), [0, 1, 2]);
  assert.deepEqual(table.rows[1].map((cell) => cell.columnIndex), [0, 1, 2]);
  assert.equal(table.rows[1][0].value, 'Account A');
  assert.match(formatTableRow(table, 1, 'en'), /Account A/);
});

test('distinguishes hidden alternative tables without losing explicit access', () => {
  const page = dom(`<main><div class="sr-only"><table><caption>Chart data</caption><tbody><tr><td>One</td></tr></tbody></table></div><table aria-label="Visible records"><tbody><tr><td>Record A</td></tr></tbody></table></main>`);
  installGlobals(page.window as unknown as Window);
  const tables = extractReadableTables(page.window.document.querySelector('main')!, 'en');
  assert.equal(tables.length, 2);
  assert.equal(tables[0].hiddenAlternative, true);
  assert.equal(tables[1].hiddenAlternative, false);
});

test('tracks stable row identities across reordered data snapshots', () => {
  const page = dom(`<main><table><tbody><tr data-row-id="A"><td>A</td></tr><tr data-row-id="B"><td>B</td></tr></tbody></table></main>`);
  installGlobals(page.window as unknown as Window);
  let [table] = extractReadableTables(page.window.document.querySelector('main')!, 'en');
  assert.deepEqual(table.records.map((row) => row.id), ['A', 'B']);
  const tbody = page.window.document.querySelector('tbody')!;
  tbody.insertBefore(tbody.lastElementChild!, tbody.firstElementChild);
  [table] = extractReadableTables(page.window.document.querySelector('main')!, 'en');
  assert.deepEqual(table.records.map((row) => row.id), ['B', 'A']);
});

test('formats concise table summaries and natural field announcements', () => {
  const page = dom(`<main><table aria-label="Public Assessment Requests"><thead><tr><th>Request ID</th><th>Visitor</th></tr></thead><tbody><tr><td>BASIR-1</td><td>Waheed Sami</td></tr><tr><td>BASIR-2</td><td>Ali</td></tr></tbody></table></main>`);
  installGlobals(page.window as unknown as Window);
  const [table] = extractReadableTables(page.window.document.querySelector('main')!, 'en');
  assert.equal(formatTableSummary(table, 'en'), 'Public Assessment Requests. 2 records.');
  assert.equal(formatTableField(table, 0, 1, 'en'), 'Visitor: Waheed Sami.');
  assert.doesNotMatch(formatTableField(table, 0, 1, 'en'), /column/i);
});

test('deduplicates an explicitly named chart alternative against equivalent visible data', () => {
  const page = dom(`<main><table aria-label="Visible chart data"><tbody><tr><td>Open</td><td>3</td></tr></tbody></table><div class="sr-only"><table><caption>Visible chart data</caption><tbody><tr><td>Open</td><td>3</td></tr></tbody></table></div><div class="sr-only"><table><caption>Unique alternative</caption><tbody><tr><td>Closed</td><td>2</td></tr></tbody></table></div></main>`);
  installGlobals(page.window as unknown as Window);
  const eligible = eligibleReadableTables(extractReadableTables(page.window.document.querySelector('main')!, 'en'));
  assert.deepEqual(eligible.map((table) => table.name), ['Visible chart data', 'Unique alternative']);
});
