import { chunkTextForSpeech, isSensitiveFormField, sanitizeTextForSpeech } from '@raawi-x/core';

export type ReaderLocale = 'en' | 'ar';
export type ReadingSource = 'page' | 'section' | 'table';

export interface ReadableBlock {
  id: string;
  text: string;
  kind: 'heading' | 'paragraph' | 'list-item' | 'quote' | 'term' | 'definition' | 'technical' | 'table';
  level?: number;
  element: HTMLElement;
  chunks: string[];
  tableId?: string;
  rowIndex?: number;
  columnIndex?: number;
}

export interface ReadableTableCell {
  rowIndex: number;
  columnIndex: number;
  header: string;
  value: string;
  actionLabels: string[];
  element: HTMLElement;
}

export interface ReadableTable {
  id: string;
  element: HTMLElement;
  name: string;
  rowCount: number;
  columnCount: number;
  headers: string[];
  rows: ReadableTableCell[][];
}

const EXCLUDED_SELECTOR = [
  '[hidden]',
  '[inert]',
  '[aria-hidden="true"]',
  '[role="status"]',
  '[role="alert"]',
  '[aria-live]',
  '[data-content-reader-toolbar]',
  'nav',
  'aside',
  'header',
  'footer',
  'script',
  'style',
  'noscript',
  'svg',
  'canvas',
].join(',');

const BLOCK_SELECTOR = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'li',
  'blockquote',
  'dt',
  'dd',
  'pre',
  'figcaption',
  '[data-reader-block]',
].join(',');

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function isRendered(element: HTMLElement): boolean {
  if (element.closest(EXCLUDED_SELECTOR)) return false;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  if (!style) return true;
  return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
}

function textForElement(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[aria-hidden="true"], [data-reader-ignore], button, a, input, select, textarea, [role="button"]')
    .forEach((node) => node.remove());
  return normalizeWhitespace(clone.textContent || '');
}

function blockKind(element: HTMLElement): ReadableBlock['kind'] {
  if (/^H[1-6]$/.test(element.tagName)) return 'heading';
  if (element.tagName === 'LI') return 'list-item';
  if (element.tagName === 'BLOCKQUOTE') return 'quote';
  if (element.tagName === 'DT') return 'term';
  if (element.tagName === 'DD') return 'definition';
  if (element.tagName === 'PRE') return 'technical';
  return 'paragraph';
}

function headingLevel(element: HTMLElement): number | undefined {
  const match = element.tagName.match(/^H([1-6])$/);
  return match ? Number(match[1]) : undefined;
}

function localizedTableFallback(index: number, locale: ReaderLocale): string {
  return locale === 'ar' ? `جدول ${index + 1}` : `Table ${index + 1}`;
}

function tableRows(table: HTMLElement): HTMLElement[] {
  return Array.from(table.querySelectorAll<HTMLElement>(':scope > tbody > tr, :scope > tr, [role="row"]'))
    .filter((row) => !row.closest('thead') && !row.querySelector('[role="columnheader"]') && isRendered(row));
}

function tableCells(row: HTMLElement): HTMLElement[] {
  return Array.from(row.children).filter(
    (cell): cell is HTMLElement =>
      cell instanceof HTMLElement &&
      (cell.tagName === 'TD' || cell.tagName === 'TH' || cell.getAttribute('role') === 'cell' || cell.getAttribute('role') === 'gridcell')
  );
}

function tableName(table: HTMLElement, index: number, locale: ReaderLocale): string {
  const caption = table.querySelector<HTMLElement>('caption');
  return normalizeWhitespace(
    caption?.textContent ||
    table.getAttribute('aria-label') ||
    table.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ') ||
    localizedTableFallback(index, locale)
  );
}

function actionLabels(cell: HTMLElement): string[] {
  return Array.from(cell.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))
    .filter(isRendered)
    .map((action) => normalizeWhitespace(action.getAttribute('aria-label') || action.textContent || ''))
    .filter(Boolean);
}

function cellValue(cell: HTMLElement): string {
  const clone = cell.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('button, a, [role="button"], [aria-hidden="true"]').forEach((node) => node.remove());
  return normalizeWhitespace(clone.textContent || '');
}

export function extractReadableTables(root: ParentNode, locale: ReaderLocale = 'en'): ReadableTable[] {
  const tables = Array.from(root.querySelectorAll<HTMLElement>('table, [role="table"]'));
  return tables.filter(isRendered).map((table, tableIndex) => {
    const nativeHeaderRows = Array.from(table.querySelectorAll<HTMLElement>('thead tr'));
    const explicitHeaderCells = nativeHeaderRows.flatMap((row) => tableCells(row));
    const roleHeaderCells = Array.from(table.querySelectorAll<HTMLElement>('[role="columnheader"]'));
    const headerCells = explicitHeaderCells.length ? explicitHeaderCells : roleHeaderCells;
    const headers = headerCells.map((cell) => normalizeWhitespace(cell.textContent || ''));
    const bodyRows = tableRows(table);
    const rows = bodyRows.map((row, rowIndex) => {
      const cells = tableCells(row);
      const rowHeader = cells.find((cell) => cell.tagName === 'TH' || cell.getAttribute('scope') === 'row');
      const rowHeaderText = rowHeader ? normalizeWhitespace(rowHeader.textContent || '') : '';
      return cells.map((cell, columnIndex) => {
        const referenced = (cell.getAttribute('headers') || '')
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent || '')
          .map(normalizeWhitespace)
          .filter(Boolean);
        const columnHeader = headers[columnIndex] || referenced.join(', ');
        const header = normalizeWhitespace([rowHeaderText, columnHeader, ...referenced].filter(Boolean).join('. '));
        return {
          rowIndex,
          columnIndex,
          header,
          value: cellValue(cell),
          actionLabels: actionLabels(cell),
          element: cell,
        };
      });
    });
    return {
      id: `table-${tableIndex}`,
      element: table,
      name: tableName(table, tableIndex, locale),
      rowCount: rows.length,
      columnCount: Math.max(headers.length, ...rows.map((row) => row.length), 0),
      headers,
      rows,
    };
  });
}

export function formatTableIntroduction(table: ReadableTable, locale: ReaderLocale): string {
  return locale === 'ar'
    ? `${table.name}. ${table.rowCount} صفوف و${table.columnCount} أعمدة.${table.headers.length ? ` العناوين: ${table.headers.join('، ')}.` : ''}`
    : `${table.name}. ${table.rowCount} rows and ${table.columnCount} columns.${table.headers.length ? ` Headers: ${table.headers.join(', ')}.` : ''}`;
}

export function formatTableCell(
  table: ReadableTable,
  rowIndex: number,
  columnIndex: number,
  locale: ReaderLocale
): string {
  const cell = table.rows[rowIndex]?.[columnIndex];
  if (!cell) return '';
  const rowLabel = locale === 'ar'
    ? `الصف ${rowIndex + 1} من ${table.rowCount}. العمود ${columnIndex + 1} من ${table.columnCount}.`
    : `Row ${rowIndex + 1} of ${table.rowCount}. Column ${columnIndex + 1} of ${table.columnCount}.`;
  const value = cell.value || (cell.actionLabels.length ? '' : locale === 'ar' ? 'فارغ' : 'Empty');
  const actions = cell.actionLabels.length
    ? locale === 'ar'
      ? ` إجراءات متاحة: ${cell.actionLabels.join('، ')}.`
      : ` Available actions: ${cell.actionLabels.join(', ')}.`
    : '';
  return `${table.name}. ${rowLabel} ${cell.header ? `${cell.header}: ` : ''}${value}.${actions}`.trim();
}

export function formatTableRow(table: ReadableTable, rowIndex: number, locale: ReaderLocale): string {
  const row = table.rows[rowIndex];
  if (!row) return '';
  const intro = locale === 'ar'
    ? `${table.name}. الصف ${rowIndex + 1} من ${table.rowCount}.`
    : `${table.name}. Row ${rowIndex + 1} of ${table.rowCount}.`;
  const values = row.map((cell) => {
    const value = cell.value || cell.actionLabels.join(', ') || (locale === 'ar' ? 'فارغ' : 'empty');
    return `${cell.header ? `${cell.header}: ` : ''}${value}`;
  });
  return `${intro} ${values.join('. ')}.`;
}

function makeBlock(element: HTMLElement, index: number): ReadableBlock | null {
  if (isSensitiveBlock(element)) return null;
  const text = sanitizeTextForSpeech(textForElement(element));
  if (!text || text.length < 2) return null;
  return {
    id: `reader-block-${index}`,
    text,
    kind: blockKind(element),
    level: headingLevel(element),
    element,
    chunks: chunkTextForSpeech(text, 180),
  };
}

export function extractReadableBlocks(root: ParentNode, locale: ReaderLocale = 'en'): ReadableBlock[] {
  const rootElement = root instanceof HTMLElement ? root : null;
  const candidates = Array.from(root.querySelectorAll<HTMLElement>(BLOCK_SELECTOR))
    .filter((element) => !element.closest('table, [role="table"]'))
    .filter(isRendered);

  const semanticBlocks = candidates.filter((element) => {
    const parentCandidate = element.parentElement?.closest(BLOCK_SELECTOR);
    return !parentCandidate || !(parentCandidate instanceof HTMLElement) || !candidates.includes(parentCandidate) || parentCandidate === rootElement;
  });

  const tables = extractReadableTables(root, locale);
  const tableBlocks: ReadableBlock[] = [];
  for (const table of tables) {
    tableBlocks.push({
      id: `${table.id}-intro`,
      text: formatTableIntroduction(table, locale),
      kind: 'table',
      element: table.element,
      chunks: chunkTextForSpeech(formatTableIntroduction(table, locale), 180),
      tableId: table.id,
    });
    for (let rowIndex = 0; rowIndex < table.rows.length; rowIndex++) {
      const row = table.rows[rowIndex];
      if (!row.length) continue;
      tableBlocks.push({
        id: `${table.id}-row-${rowIndex}`,
        text: formatTableRow(table, rowIndex, locale),
        kind: 'table',
        element: row[0].element,
        chunks: chunkTextForSpeech(formatTableRow(table, rowIndex, locale), 180),
        tableId: table.id,
        rowIndex,
      });
    }
  }

  const blocks = [...semanticBlocks.map(makeBlock).filter((b): b is ReadableBlock => Boolean(b)), ...tableBlocks];
  blocks.sort((a, b) => {
    if (a.element === b.element) return a.id.localeCompare(b.id);
    const position = a.element.compareDocumentPosition(b.element);
    if (position & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
    if (position & Node.DOCUMENT_POSITION_PRECEDING) return 1;
    return 0;
  });
  return blocks;
}

export function sectionBlocks(blocks: ReadableBlock[], anchor: HTMLElement | null): ReadableBlock[] {
  if (!anchor) return blocks;
  let anchorIndex = blocks.findIndex((block) => block.element === anchor || block.element.contains(anchor));
  if (anchorIndex < 0) {
    anchorIndex = blocks.findIndex((block) => anchor.compareDocumentPosition(block.element) & Node.DOCUMENT_POSITION_FOLLOWING);
  }
  if (anchorIndex < 0) anchorIndex = 0;

  const currentLevel = [...blocks].slice(0, anchorIndex + 1).reverse().find((block) => block.level)?.level;
  if (!currentLevel) return blocks.slice(anchorIndex);
  let start = 0;
  for (let index = anchorIndex; index >= 0; index--) {
    if (blocks[index].level !== undefined && blocks[index].level! <= currentLevel) {
      start = index;
      break;
    }
  }
  let end = blocks.length;
  for (let index = anchorIndex + 1; index < blocks.length; index++) {
    if (blocks[index].level !== undefined && blocks[index].level! <= currentLevel) {
      end = index;
      break;
    }
  }
  return blocks.slice(Math.max(0, start), end);
}

function isSensitiveBlock(element: HTMLElement): boolean {
  const contextual = element.closest<HTMLElement>('[data-sensitive], [data-reader-sensitive]');
  if (contextual) return true;
  const control = element.closest<HTMLElement>('input, textarea, select, label');
  const candidate = control || element;
  const labelText = candidate.getAttribute('aria-label') || candidate.id || candidate.getAttribute('name') || '';
  const previousTerm = element.previousElementSibling;
  const semanticLabel = previousTerm?.tagName === 'DT' ? previousTerm.textContent || '' : '';
  return isSensitiveFormField({
    type: candidate.tagName === 'INPUT' ? (candidate as HTMLInputElement).type : undefined,
    name: candidate.getAttribute('name') || undefined,
    id: candidate.id || undefined,
    label: normalizeWhitespace(`${labelText} ${semanticLabel}`),
    autocomplete: candidate.getAttribute('autocomplete') || undefined,
  });
}
