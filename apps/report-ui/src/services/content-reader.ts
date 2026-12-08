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

export interface ReadableTableAction {
  id: string;
  label: string;
  kind: 'link' | 'button';
  element: HTMLElement;
}

export interface ReadableTableCell {
  id: string;
  rowId: string;
  rowIndex: number;
  columnIndex: number;
  renderedColumnIndex: number;
  header: string;
  headerIds: string[];
  value: string;
  status: string;
  actionLabels: string[];
  actions: ReadableTableAction[];
  element: HTMLElement;
  rowSpan: number;
  colSpan: number;
  hidden: boolean;
}

export interface ReadableTableRow {
  id: string;
  index: number;
  label: string;
  element: HTMLElement;
  cells: ReadableTableCell[];
}

export interface ReadableTable {
  id: string;
  element: HTMLElement;
  name: string;
  caption: string;
  rowCount: number;
  columnCount: number;
  renderedColumnCount: number;
  headers: string[];
  rows: ReadableTableCell[][];
  records: ReadableTableRow[];
  hiddenAlternative: boolean;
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

function tableCaption(table: HTMLElement): string {
  return normalizeWhitespace(table.querySelector<HTMLElement>('caption')?.textContent || '');
}

function tableName(table: HTMLElement, index: number, locale: ReaderLocale): string {
  const labelledBy = table.getAttribute('aria-labelledby')?.split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent || '')
    .join(' ');
  return normalizeWhitespace(tableCaption(table) || table.getAttribute('aria-label') || labelledBy || localizedTableFallback(index, locale));
}

function isVisuallyHidden(element: HTMLElement): boolean {
  return Boolean(element.closest('.sr-only, [data-reader-hidden-alternative]'));
}

function actionElements(cell: HTMLElement): ReadableTableAction[] {
  return Array.from(cell.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))
    .filter(isRendered)
    .map((element, index) => ({
      id: element.id || `action-${index}`,
      label: normalizeWhitespace(element.getAttribute('aria-label') || element.textContent || ''),
      kind: element.matches('a[href]') ? 'link' as const : 'button' as const,
      element,
    }))
    .filter((action) => Boolean(action.label));
}

function cellValue(cell: HTMLElement): string {
  const clone = cell.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('[aria-hidden="true"], [data-reader-ignore]').forEach((node) => node.remove());
  for (const action of clone.querySelectorAll<HTMLElement>('button, a, [role="button"]')) {
    action.replaceWith(action.textContent || action.getAttribute('aria-label') || '');
  }
  return normalizeWhitespace(clone.textContent || '');
}

function cellStatus(cell: HTMLElement): string {
  const statusNodes = Array.from(cell.querySelectorAll<HTMLElement>('[role="status"], [data-status], [aria-label]'))
    .filter((node) => !node.matches('button, a[href], [role="button"]') && isRendered(node));
  return normalizeWhitespace(statusNodes.map((node) => node.getAttribute('aria-label') || node.textContent || '').filter(Boolean).join(' '));
}

interface GridHeaderCell { column: number; colSpan: number; row: number; scope: string; text: string; id: string }

function headerGrid(table: HTMLElement): { headers: string[]; cells: GridHeaderCell[]; columnCount: number } {
  const grid: GridHeaderCell[] = [];
  const occupied = new Map<string, boolean>();
  let columnCount = 0;
  const nativeRows = Array.from(table.querySelectorAll<HTMLElement>('thead tr'));
  const roleRows = Array.from(table.querySelectorAll<HTMLElement>('[role="row"]')).filter((row) => row.querySelector('[role="columnheader"]'));
  const rows = Array.from(new Set([...nativeRows, ...roleRows]));
  rows.forEach((row, rowIndex) => {
    let column = 0;
    for (const cell of tableCells(row)) {
      while (occupied.get(`${rowIndex}:${column}`)) column += 1;
      const colSpan = Math.max(1, Number(cell.getAttribute('colspan') || cell.getAttribute('aria-colspan')) || 1);
      const rowSpan = Math.max(1, Number(cell.getAttribute('rowspan') || cell.getAttribute('aria-rowspan')) || 1);
      grid.push({
        column,
        colSpan,
        row: rowIndex,
        scope: cell.getAttribute('scope') || 'col',
        text: normalizeWhitespace(cell.getAttribute('aria-label') || cell.textContent || ''),
        id: cell.id,
      });
      for (let r = rowIndex; r < rowIndex + rowSpan; r += 1) {
        for (let c = column; c < column + colSpan; c += 1) occupied.set(`${r}:${c}`, true);
      }
      column += colSpan;
    }
    columnCount = Math.max(columnCount, column);
  });
  const headers = Array.from({ length: columnCount }, (_, column) =>
    Array.from(new Set(grid.filter((cell) => column >= cell.column && column < cell.column + cell.colSpan && cell.scope !== 'row').map((cell) => cell.text).filter(Boolean))).join(' — ')
  );
  return { headers, cells: grid, columnCount };
}

function stableRowId(row: HTMLElement, fallback: string): string {
  const explicit = row.id || row.getAttribute('data-row-id') || row.querySelector<HTMLElement>('[data-reader-row-id]')?.getAttribute('data-reader-row-id') || row.querySelector<HTMLElement>('td, th')?.id;
  if (explicit) return explicit;
  const source = normalizeWhitespace(row.textContent || '');
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  return `${fallback}-${(hash >>> 0).toString(36)}`;
}

export function extractReadableTables(root: ParentNode, locale: ReaderLocale = 'en'): ReadableTable[] {
  const tables = Array.from(root.querySelectorAll<HTMLElement>('table, [role="table"]'))
    .filter((table) => table.parentElement?.closest('table, [role="table"]') === null);
  return tables.filter((table) => isRendered(table) || isVisuallyHidden(table)).map((table, tableIndex) => {
    const header = headerGrid(table);
    const bodyRows = tableRows(table);
    const rowSpans = new Map<number, { cell: HTMLElement; remaining: number; logicalColumn: number; sourceRowIndex: number }>();
    let logicalColumnCount = header.columnCount;
    const rows = bodyRows.map((row, rowIndex) => {
      const sourceCells = tableCells(row);
      const rowHeader = sourceCells.find((cell) => cell.tagName === 'TH' && (cell.getAttribute('scope') === 'row' || !cell.getAttribute('scope')));
      const rowHeaderText = rowHeader ? normalizeWhitespace(rowHeader.textContent || '') : '';
      let column = 0;
      const cells: ReadableTableCell[] = [];
      const rowId = stableRowId(row, `${tableIndex}-row-${rowIndex}`);
      const appendCell = (source: HTMLElement, logicalColumn: number, renderedColumnIndex: number, inherited = false) => {
        const colSpan = Math.max(1, Number(source.getAttribute('colspan') || source.getAttribute('aria-colspan')) || 1);
        const referenced = (source.getAttribute('headers') || '').split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').map(normalizeWhitespace).filter(Boolean);
        const scopedHeaders = header.cells.filter((candidate) => logicalColumn >= candidate.column && logicalColumn < candidate.column + candidate.colSpan).map((candidate) => candidate.text);
        const labels = Array.from(new Set([...referenced, ...scopedHeaders, header.headers[logicalColumn] || '']));
        const actions = inherited ? [] : actionElements(source);
        cells.push({
          id: `${source.id || `${rowId}-cell-${logicalColumn}`}${inherited ? `-span-${rowIndex}` : ''}`,
          rowId,
          rowIndex,
          columnIndex: logicalColumn,
          renderedColumnIndex,
          header: normalizeWhitespace([rowHeaderText, ...labels].filter(Boolean).join('. ')),
          headerIds: referenced,
          value: cellValue(source),
          status: cellStatus(source),
          actionLabels: actions.map((action) => action.label),
          actions,
          element: source,
          rowSpan: Math.max(1, Number(source.getAttribute('rowspan') || source.getAttribute('aria-rowspan')) || 1),
          colSpan,
          hidden: !inherited && !isRendered(source),
        });
      };
      for (const source of sourceCells) {
        while (rowSpans.get(column)) {
          appendCell(rowSpans.get(column)!.cell, column, cells.length, true);
          column += 1;
        }
        appendCell(source, column, cells.length);
        const colSpan = Math.max(1, Number(source.getAttribute('colspan') || source.getAttribute('aria-colspan')) || 1);
        const rowSpan = Math.max(1, Number(source.getAttribute('rowspan') || source.getAttribute('aria-rowspan')) || 1);
        if (rowSpan > 1) {
          for (let offset = 0; offset < colSpan; offset += 1) rowSpans.set(column + offset, { cell: source, remaining: rowSpan - 1, logicalColumn: column + offset, sourceRowIndex: rowIndex });
        }
        column += colSpan;
      }
      while (rowSpans.get(column)) {
        appendCell(rowSpans.get(column)!.cell, column, cells.length, true);
        column += 1;
      }
      logicalColumnCount = Math.max(logicalColumnCount, column);
      for (const [key, span] of Array.from(rowSpans.entries())) {
        if (span.sourceRowIndex >= rowIndex) continue;
        span.remaining -= 1;
        if (span.remaining <= 0) rowSpans.delete(key);
      }
      return cells;
    });
    const records = rows.map((cells, rowIndex) => ({
      id: stableRowId(bodyRows[rowIndex], `${tableIndex}-row-${rowIndex}`),
      index: rowIndex,
      label: normalizeWhitespace(cells[0]?.value || cells[0]?.actionLabels.join(', ') || ''),
      element: bodyRows[rowIndex],
      cells,
    }));
    return {
      id: table.id || table.getAttribute('data-table-id') || `table-${tableIndex}`,
      element: table,
      name: tableName(table, tableIndex, locale),
      caption: tableCaption(table),
      rowCount: rows.length,
      columnCount: logicalColumnCount,
      renderedColumnCount: Math.max(...rows.map((row) => row.filter((cell) => !cell.hidden).length), header.headers.length, 0),
      headers: Array.from({ length: logicalColumnCount }, (_, index) => header.headers[index] || ''),
      rows,
      records,
      hiddenAlternative: isVisuallyHidden(table),
    };
  });
}

export function eligibleReadableTables(tables: ReadableTable[]): ReadableTable[] {
  const withRecords = tables.filter((table) => table.element.isConnected && table.rowCount > 0 && table.columnCount > 0);
  const visible = withRecords.filter((table) => !table.hiddenAlternative);
  const hidden = withRecords.filter((table) => table.hiddenAlternative && Boolean(table.caption || table.name));
  const fingerprint = (table: ReadableTable) => table.rows.slice(0, 5).map((row) => row.map((cell) => `${cell.header}:${cell.value}`).join('|')).join('||');
  return [
    ...visible,
    ...hidden.filter((alternative) => !visible.some((table) =>
      (table.caption && alternative.caption && table.caption === alternative.caption)
      || fingerprint(table) === fingerprint(alternative)
    )),
  ];
}

export function formatTableSummary(table: ReadableTable, locale: ReaderLocale): string {
  if (locale === 'ar') return `${table.name}. ${table.rowCount === 1 ? 'سجل واحد' : `${table.rowCount} سجلات`}.`;
  return `${table.name}. ${table.rowCount === 1 ? '1 record' : `${table.rowCount} records`}.`;
}

export function formatTableChoice(table: ReadableTable, locale: ReaderLocale): string {
  if (locale === 'ar') return `${table.name}، ${table.rowCount} سجلات و${table.columnCount} أعمدة`;
  return `${table.name}, ${table.rowCount} ${table.rowCount === 1 ? 'record' : 'records'} and ${table.columnCount} columns`;
}

export function formatTableField(
  table: ReadableTable,
  rowIndex: number,
  columnIndex: number,
  locale: ReaderLocale
): string {
  const cell = table.rows[rowIndex]?.find((candidate) => candidate.columnIndex === columnIndex);
  if (!cell) return '';
  const value = cell.value || (cell.actionLabels.length ? '' : locale === 'ar' ? 'فارغ' : 'empty');
  const status = cell.status && !value.includes(cell.status) ? ` ${cell.status}` : '';
  const actions = cell.actionLabels.length
    ? locale === 'ar'
      ? ` الإجراء المتاح: ${cell.actionLabels.join('، ')}.`
      : ` Available action${cell.actionLabels.length > 1 ? 's' : ''}: ${cell.actionLabels.join(', ')}.`
    : '';
  return `${cell.header ? `${cell.header}: ` : ''}${value}${status}.${actions}`.replace(/\.\./g, '.').trim();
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
  const cell = table.rows[rowIndex]?.find((candidate) => candidate.columnIndex === columnIndex);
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
  const values = row.filter((cell) => !cell.hidden).map((cell) => {
    const value = cell.value || (locale === 'ar' ? 'فارغ' : 'empty');
    const status = cell.status && !value.includes(cell.status) ? ` ${cell.status}` : '';
    const actions = cell.actionLabels.length
      ? locale === 'ar'
        ? ` الإجراء المتاح: ${cell.actionLabels.join('، ')}`
        : ` Available action${cell.actionLabels.length > 1 ? 's' : ''}: ${cell.actionLabels.join(', ')}`
      : '';
    return `${cell.header ? `${cell.header}: ` : ''}${value}${status}.${actions}`.replace(/\.\./g, '.').trim();
  });
  return `${intro} ${values.join(' ')}`.trim();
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
