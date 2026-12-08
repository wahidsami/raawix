import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../hooks/useLanguage';
import { useOptionalOperationalEvents } from './OperationalEventContext';
import {
  extractReadableBlocks,
  extractReadableTables,
  formatTableCell,
  formatTableIntroduction,
  formatTableRow,
  sectionBlocks,
  type ReadableBlock,
  type ReadableTable,
  type ReaderLocale,
} from '../services/content-reader';

export interface ContentReadingContextValue {
  active: boolean;
  mode: 'idle' | 'content' | 'table';
  paused: boolean;
  status: string;
  blockIndex: number;
  blockCount: number;
  table: ReadableTable | null;
  tableRow: number;
  tableColumn: number;
  readPage: () => void;
  readSection: () => void;
  readTable: (tableElement?: HTMLElement | null) => void;
  readRow: () => void;
  next: () => void;
  previous: () => void;
  nextRow: () => void;
  previousRow: () => void;
  nextCell: () => void;
  previousCell: () => void;
  pause: () => void;
  resume: () => void;
  stop: () => void;
  repeat: () => void;
}

const ContentReadingContext = createContext<ContentReadingContextValue | null>(null);

function isEditable(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable);
}

function isInteractive(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && Boolean(target.closest('button, a[href], input, select, textarea, [role="button"], [role="link"]'));
}

function isConnectedElement(element: HTMLElement | null | undefined): element is HTMLElement {
  return Boolean(element?.isConnected);
}

function readerRoot(): HTMLElement {
  return document.querySelector<HTMLElement>('main [data-reader-root]') || document.querySelector<HTMLElement>('main') || document.body;
}

function nearestSection(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  return active.closest<HTMLElement>('section, article, [data-reader-section], main') || active;
}

function announceIndexStatus(locale: ReaderLocale, index: number, count: number): string {
  return locale === 'ar'
    ? `محتوى ${index + 1} من ${count}.`
    : `Content block ${index + 1} of ${count}.`;
}

export function ContentReadingProvider({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const { language } = useLanguage();
  const op = useOptionalOperationalEvents();
  const locale: ReaderLocale = language === 'ar' ? 'ar' : 'en';

  const [blocks, setBlocks] = useState<ReadableBlock[]>([]);
  const [blockIndex, setBlockIndex] = useState(0);
  const [table, setTable] = useState<ReadableTable | null>(null);
  const [tableRow, setTableRow] = useState(0);
  const [tableColumn, setTableColumn] = useState(0);
  const [mode, setMode] = useState<'idle' | 'content' | 'table'>('idle');
  const [paused, setPaused] = useState(false);
  const [status, setStatus] = useState('');
  const pausedRef = useRef(false);
  const runIdRef = useRef(0);
  const modeRef = useRef(mode);
  const blocksRef = useRef(blocks);
  const tableRef = useRef(table);
  const tableOriginRef = useRef<HTMLElement | null>(null);
  const selectedRowIdRef = useRef<string | null>(null);
  const tableSpeechRef = useRef<'cell' | 'row'>('cell');

  modeRef.current = mode;
  blocksRef.current = blocks;
  tableRef.current = table;
  pausedRef.current = paused;

  const speak = useCallback(async (text: string, runId: number) => {
    if (!op || !text.trim() || pausedRef.current || runId !== runIdRef.current) return 'cancelled';
    return op.speakReader(text, locale);
  }, [locale, op]);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    op?.stopSpeaking();
    selectedRowIdRef.current = null;
    document.querySelectorAll<HTMLElement>('.reader-current-table-cell, .reader-current-table-row').forEach((element) => {
      element.classList.remove('reader-current-table-cell', 'reader-current-table-row');
      element.removeAttribute('data-reader-selected');
      if (element.dataset.readerTabIndex === '') element.removeAttribute('tabindex');
      else if (element.dataset.readerTabIndex) element.setAttribute('tabindex', element.dataset.readerTabIndex);
      element.style.outline = element.dataset.readerOutline || '';
      element.style.outlineOffset = element.dataset.readerOutlineOffset || '';
      element.style.backgroundColor = element.dataset.readerBackground || '';
      delete element.dataset.readerTabIndex;
      delete element.dataset.readerOutline;
      delete element.dataset.readerOutlineOffset;
      delete element.dataset.readerBackground;
    });
    setMode('idle');
    setPaused(false);
    setStatus('');
  }, [op]);

  const reveal = useCallback((block: ReadableBlock) => {
    block.element.classList.add('reader-current-block');
    block.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return () => block.element.classList.remove('reader-current-block');
  }, []);

  const speakChunks = useCallback(async (text: string, runId: number) => {
    const chunks = text.match(/.{1,320}(?:\s+|$)/gs)?.map((chunk) => chunk.trim()).filter(Boolean) || [text];
    for (const chunk of chunks) {
      if (runId !== runIdRef.current || pausedRef.current) break;
      const result = await speak(chunk, runId);
      if (result !== 'delivered') break;
    }
  }, [speak]);

  const markTableSelection = useCallback((targetTable: ReadableTable, row: number, column: number) => {
    document.querySelectorAll<HTMLElement>('.reader-current-table-cell, .reader-current-table-row').forEach((element) => {
      element.classList.remove('reader-current-table-cell', 'reader-current-table-row');
      element.removeAttribute('data-reader-selected');
      if (element.dataset.readerTabIndex === '') element.removeAttribute('tabindex');
      else if (element.dataset.readerTabIndex) element.setAttribute('tabindex', element.dataset.readerTabIndex);
      element.style.outline = element.dataset.readerOutline || '';
      element.style.outlineOffset = element.dataset.readerOutlineOffset || '';
      element.style.backgroundColor = element.dataset.readerBackground || '';
      delete element.dataset.readerTabIndex;
      delete element.dataset.readerOutline;
      delete element.dataset.readerOutlineOffset;
      delete element.dataset.readerBackground;
    });
    const cell = targetTable.rows[row]?.find((candidate) => candidate.columnIndex === column)
      || targetTable.rows[row]?.find((candidate) => !candidate.hidden);
    if (!cell || !cell.element.isConnected) return;
    cell.element.dataset.readerTabIndex = cell.element.getAttribute('tabindex') || '';
    cell.element.dataset.readerOutline = cell.element.style.outline;
    cell.element.dataset.readerOutlineOffset = cell.element.style.outlineOffset;
    cell.element.dataset.readerBackground = cell.element.style.backgroundColor;
    targetTable.records[row]?.element.classList.add('reader-current-table-row');
    cell.element.classList.add('reader-current-table-cell');
    cell.element.setAttribute('data-reader-selected', 'true');
    cell.element.style.outline = '2px solid currentColor';
    cell.element.style.outlineOffset = '-2px';
    cell.element.style.backgroundColor = 'color-mix(in srgb, currentColor 8%, transparent)';
    cell.element.tabIndex = -1;
    cell.element.focus({ preventScroll: true });
    cell.element.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  }, []);

  const speakBlock = useCallback(async (index: number, snapshot = blocksRef.current, autoAdvance = false) => {
    const block = snapshot[index];
    if (!block) return;
    const runId = ++runIdRef.current;
    setBlockIndex(index);
    setStatus(announceIndexStatus(locale, index, snapshot.length));
    const clearHighlight = reveal(block);
    for (const chunk of block.chunks) {
      if (runId !== runIdRef.current || pausedRef.current) break;
      const result = await speak(chunk, runId);
      if (result !== 'delivered') break;
    }
    clearHighlight();
    if (autoAdvance && runId === runIdRef.current && !pausedRef.current && index < snapshot.length - 1) {
      void speakBlock(index + 1, snapshot, true);
    }
  }, [locale, reveal, speak]);

  const readPage = useCallback(() => {
    const nextBlocks = extractReadableBlocks(readerRoot(), locale);
    if (!nextBlocks.length) return;
    op?.stopSpeaking();
    setBlocks(nextBlocks);
    setBlockIndex(0);
    setTable(null);
    setMode('content');
    setPaused(false);
    void speakBlock(0, nextBlocks, true);
  }, [locale, op, speakBlock]);

  const readSection = useCallback(() => {
    const all = extractReadableBlocks(readerRoot(), locale);
    const selected = sectionBlocks(all, nearestSection());
    if (!selected.length) return;
    op?.stopSpeaking();
    setBlocks(selected);
    setBlockIndex(0);
    setTable(null);
    setMode('content');
    setPaused(false);
    void speakBlock(0, selected, true);
  }, [locale, op, speakBlock]);

  const next = useCallback(() => {
    if (modeRef.current !== 'content') return;
    const nextIndex = Math.min(blockIndex + 1, blocksRef.current.length - 1);
    if (nextIndex === blockIndex) return;
    op?.stopSpeaking();
    setPaused(false);
    void speakBlock(nextIndex);
  }, [blockIndex, op, speakBlock]);

  const previous = useCallback(() => {
    if (modeRef.current !== 'content') return;
    const nextIndex = Math.max(blockIndex - 1, 0);
    if (nextIndex === blockIndex) return;
    op?.stopSpeaking();
    setPaused(false);
    void speakBlock(nextIndex);
  }, [blockIndex, op, speakBlock]);

  const announceCell = useCallback(async (targetTable: ReadableTable, row: number, column: number) => {
    const cell = targetTable.rows[row]?.find((candidate) => candidate.columnIndex === column);
    if (!cell || cell.hidden) return;
    const text = formatTableCell(targetTable, row, column, locale);
    if (!text) return;
    const runId = ++runIdRef.current;
    tableSpeechRef.current = 'cell';
    setTableRow(row);
    setTableColumn(column);
    setStatus(locale === 'ar'
      ? `الصف ${row + 1} من ${targetTable.rowCount}، العمود ${column + 1} من ${targetTable.columnCount}.`
      : `Row ${row + 1} of ${targetTable.rowCount}, column ${column + 1} of ${targetTable.columnCount}.`);
    markTableSelection(targetTable, row, column);
    await speakChunks(text, runId);
  }, [locale, markTableSelection, speakChunks]);

  const readRow = useCallback(() => {
    const activeTable = tableRef.current;
    if (!activeTable || modeRef.current !== 'table' || !activeTable.element.isConnected) {
      stop();
      return;
    }
    const text = formatTableRow(activeTable, tableRow, locale);
    if (!text) return;
    const runId = ++runIdRef.current;
    tableSpeechRef.current = 'row';
    op?.stopSpeaking();
    setPaused(false);
    setStatus(locale === 'ar'
      ? `قراءة الصف ${tableRow + 1} من ${activeTable.rowCount} كاملاً.`
      : `Reading row ${tableRow + 1} of ${activeTable.rowCount} completely.`);
    markTableSelection(activeTable, tableRow, tableColumn);
    void speakChunks(text, runId);
  }, [locale, markTableSelection, op, speakChunks, stop, tableColumn, tableRow]);

  const readTable = useCallback((explicitTable?: HTMLElement | null) => {
    const extracted = extractReadableTables(readerRoot(), locale);
    const active = explicitTable || (document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>('table, [role="table"]')
      : null);
    const selected = (active && extracted.find((candidate) => candidate.element === active))
      || extracted.find((candidate) => !candidate.hiddenAlternative && candidate.element.isConnected && candidate.rowCount > 0)
      || extracted.find((candidate) => candidate.element.isConnected && candidate.rowCount > 0);
    if (!selected) return;
    tableOriginRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const firstColumn = selected.rows[0]?.find((cell) => !cell.hidden)?.columnIndex ?? 0;
    op?.stopSpeaking();
    setTable(selected);
    setTableRow(0);
    setTableColumn(firstColumn);
    selectedRowIdRef.current = selected.records[0]?.id || null;
    setMode('table');
    setPaused(false);
    tableSpeechRef.current = 'cell';
    const runId = ++runIdRef.current;
    const commands = locale === 'ar'
      ? 'استخدم السهمين لأعلى ولأسفل للتنقل بين الصفوف، والسهمين لليمين ولليسار بين الخلايا. اضغط Enter لقراءة الصف كاملاً، أو Tab للوصول إلى الإجراءات، وEscape للخروج.'
      : 'Use Up and Down to move between rows, Left and Right to move between cells. Press Enter to read the complete row, Tab to reach actions, or Escape to exit.';
    const introduction = `${formatTableIntroduction(selected, locale)} ${commands}`;
    setStatus(introduction);
    markTableSelection(selected, 0, firstColumn);
    void speakChunks(introduction, runId);
  }, [locale, markTableSelection, op, speakChunks]);

  const currentTable = useCallback(() => {
    const active = tableRef.current;
    if (!active?.element.isConnected) {
      stop();
      return null;
    }
    const refreshed = extractReadableTables(readerRoot(), locale).find((candidate) => candidate.element === active.element);
    if (!refreshed) {
      stop();
      return null;
    }
    const selectedId = selectedRowIdRef.current;
    if (selectedId) {
      const matchingIndex = refreshed.records.findIndex((record) => record.id === selectedId);
      if (matchingIndex >= 0) setTableRow(matchingIndex);
      else {
        selectedRowIdRef.current = null;
        stop();
        return null;
      }
    }
    return refreshed;
  }, [locale, stop]);

  const nextRow = useCallback(() => {
    const activeTable = currentTable();
    if (!activeTable || modeRef.current !== 'table') return;
    const row = Math.min(tableRow + 1, activeTable.rowCount - 1);
    if (row === tableRow) return;
    tableRef.current = activeTable;
    setTable(activeTable);
    op?.stopSpeaking();
    setPaused(false);
    const column = activeTable.rows[row]?.find((cell) => !cell.hidden && cell.columnIndex === tableColumn)?.columnIndex
      ?? activeTable.rows[row]?.find((cell) => !cell.hidden)?.columnIndex ?? 0;
    void announceCell(activeTable, row, column);
  }, [announceCell, currentTable, op, tableColumn, tableRow]);

  const previousRow = useCallback(() => {
    const activeTable = currentTable();
    if (!activeTable || modeRef.current !== 'table') return;
    const row = Math.max(tableRow - 1, 0);
    if (row === tableRow) return;
    tableRef.current = activeTable;
    setTable(activeTable);
    op?.stopSpeaking();
    setPaused(false);
    const column = activeTable.rows[row]?.find((cell) => !cell.hidden && cell.columnIndex === tableColumn)?.columnIndex
      ?? activeTable.rows[row]?.find((cell) => !cell.hidden)?.columnIndex ?? 0;
    void announceCell(activeTable, row, column);
  }, [announceCell, currentTable, op, tableColumn, tableRow]);

  const moveCell = useCallback((delta: number) => {
    const activeTable = currentTable();
    if (!activeTable || modeRef.current !== 'table') return;
    const visibleColumns = activeTable.rows[tableRow]?.filter((cell) => !cell.hidden).map((cell) => cell.columnIndex) || [];
    if (!visibleColumns.length) return;
    const currentIndex = Math.max(0, visibleColumns.indexOf(tableColumn));
    const column = visibleColumns[Math.max(0, Math.min(currentIndex + delta, visibleColumns.length - 1))];
    if (column === tableColumn) return;
    tableRef.current = activeTable;
    setTable(activeTable);
    op?.stopSpeaking();
    setPaused(false);
    void announceCell(activeTable, tableRow, column);
  }, [announceCell, currentTable, op, tableColumn, tableRow]);

  const nextCell = useCallback(() => moveCell(1), [moveCell]);
  const previousCell = useCallback(() => moveCell(-1), [moveCell]);

  const pause = useCallback(() => {
    if (modeRef.current === 'idle') return;
    setPaused(true);
    pausedRef.current = true;
    op?.stopSpeaking();
  }, [op]);

  const exitTableMode = useCallback(() => {
    const origin = tableOriginRef.current;
    stop();
    if (isConnectedElement(origin)) {
      requestAnimationFrame(() => {
        if (origin.isConnected) origin.focus({ preventScroll: false });
      });
    }
  }, [stop]);

  const resume = useCallback(() => {
    if (modeRef.current === 'idle') return;
    setPaused(false);
    pausedRef.current = false;
    if (modeRef.current === 'table' && tableRef.current) {
      if (tableSpeechRef.current === 'row') readRow();
      else void announceCell(tableRef.current, tableRow, tableColumn);
    } else {
      void speakBlock(blockIndex);
    }
  }, [announceCell, blockIndex, readRow, speakBlock, tableColumn, tableRow]);

  const repeat = useCallback(() => {
    if (mode === 'table' && table) {
      if (tableSpeechRef.current === 'row') readRow();
      else void announceCell(table, tableRow, tableColumn);
    } else if (mode === 'content') {
      void speakBlock(blockIndex);
    }
  }, [announceCell, blockIndex, mode, readRow, speakBlock, table, tableColumn, tableRow]);

  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    stopRef.current();
  }, [location.pathname]);

  useEffect(() => {
    if (!activeMode(mode)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.key === 'Escape' && modeRef.current === 'table') {
        event.preventDefault();
        event.stopPropagation();
        exitTableMode();
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        stop();
        return;
      }
      if (isEditable(event.target) || isInteractive(event.target)) return;
      if (modeRef.current !== 'table' && event.key === ' ' && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        pausedRef.current ? resume() : pause();
      } else if (modeRef.current === 'content' && event.key === (locale === 'ar' ? 'ArrowLeft' : 'ArrowRight')) {
        event.preventDefault();
        next();
      } else if (modeRef.current === 'content' && event.key === (locale === 'ar' ? 'ArrowRight' : 'ArrowLeft')) {
        event.preventDefault();
        previous();
      } else if (modeRef.current === 'table' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault();
        event.stopPropagation();
        event.key === 'ArrowDown' ? nextRow() : previousRow();
      } else if (modeRef.current === 'table' && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault();
        event.stopPropagation();
        moveCell(event.key === (locale === 'ar' ? 'ArrowLeft' : 'ArrowRight') ? 1 : -1);
      } else if (modeRef.current === 'table' && event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        readRow();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [exitTableMode, locale, mode, moveCell, next, nextRow, pause, previous, previousRow, readRow, resume, stop]);

  const active = activeMode(mode);
  const value = useMemo<ContentReadingContextValue>(() => ({
    active,
    mode,
    paused,
    status,
    blockIndex,
    blockCount: blocks.length,
    table,
    tableRow,
    tableColumn,
    readPage,
    readSection,
    readTable,
    readRow,
    next,
    previous,
    nextRow,
    previousRow,
    pause,
    resume,
    stop,
    repeat,
    nextCell,
    previousCell,
  }), [active, blockIndex, blocks.length, mode, next, nextCell, nextRow, pause, paused, previous, previousCell, previousRow, readPage, readRow, readSection, readTable, repeat, resume, status, stop, table, tableColumn, tableRow]);

  return <ContentReadingContext.Provider value={value}>{children}</ContentReadingContext.Provider>;
}

function activeMode(mode: 'idle' | 'content' | 'table'): boolean {
  return mode !== 'idle';
}

export function useOptionalContentReading(): ContentReadingContextValue | null {
  return useContext(ContentReadingContext);
}

export function useContentReading(): ContentReadingContextValue {
  const value = useContext(ContentReadingContext);
  if (!value) throw new Error('useContentReading must be used within ContentReadingProvider');
  return value;
}
