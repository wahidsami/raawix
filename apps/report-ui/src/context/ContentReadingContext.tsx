import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../hooks/useLanguage';
import { useOptionalOperationalEvents } from './OperationalEventContext';
import {
  extractReadableBlocks,
  extractReadableTables,
  formatTableCell,
  formatTableIntroduction,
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
    setMode('idle');
    setPaused(false);
    setStatus('');
  }, [op]);

  const reveal = useCallback((block: ReadableBlock) => {
    block.element.classList.add('reader-current-block');
    block.element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return () => block.element.classList.remove('reader-current-block');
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
    const text = formatTableCell(targetTable, row, column, locale);
    if (!text) return;
    const runId = ++runIdRef.current;
    setTableRow(row);
    setTableColumn(column);
    setStatus(locale === 'ar'
      ? `الصف ${row + 1}، العمود ${column + 1} من ${targetTable.rowCount}.`
      : `Row ${row + 1}, column ${column + 1} of ${targetTable.rowCount}.`);
    targetTable.rows[row]?.[column]?.element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    await speak(text, runId);
  }, [locale, speak]);

  const readTable = useCallback((explicitTable?: HTMLElement | null) => {
    const extracted = extractReadableTables(readerRoot(), locale);
    const active = explicitTable || (document.activeElement instanceof HTMLElement
      ? document.activeElement.closest<HTMLElement>('table, [role="table"]')
      : null);
    const selected = (active && extracted.find((candidate) => candidate.element === active)) || extracted[0];
    if (!selected) return;
    op?.stopSpeaking();
    setTable(selected);
    setTableRow(0);
    setTableColumn(0);
    setMode('table');
    setPaused(false);
    const runId = ++runIdRef.current;
    setStatus(formatTableIntroduction(selected, locale));
    void speak(formatTableIntroduction(selected, locale), runId);
  }, [locale, op, speak]);

  const nextRow = useCallback(() => {
    const activeTable = tableRef.current;
    if (!activeTable || modeRef.current !== 'table') return;
    const row = Math.min(tableRow + 1, activeTable.rowCount - 1);
    if (row === tableRow) return;
    op?.stopSpeaking();
    setPaused(false);
    void announceCell(activeTable, row, 0);
  }, [announceCell, op, tableRow]);

  const previousRow = useCallback(() => {
    const activeTable = tableRef.current;
    if (!activeTable || modeRef.current !== 'table') return;
    const row = Math.max(tableRow - 1, 0);
    if (row === tableRow) return;
    op?.stopSpeaking();
    setPaused(false);
    void announceCell(activeTable, row, 0);
  }, [announceCell, op, tableRow]);

  const moveCell = useCallback((delta: number) => {
    const activeTable = tableRef.current;
    if (!activeTable || modeRef.current !== 'table') return;
    const column = Math.max(0, Math.min(tableColumn + delta, (activeTable.rows[tableRow]?.length ?? 1) - 1));
    if (column === tableColumn) return;
    op?.stopSpeaking();
    setPaused(false);
    void announceCell(activeTable, tableRow, column);
  }, [announceCell, op, tableColumn, tableRow]);

  const nextCell = useCallback(() => moveCell(1), [moveCell]);
  const previousCell = useCallback(() => moveCell(-1), [moveCell]);

  const pause = useCallback(() => {
    if (modeRef.current === 'idle') return;
    setPaused(true);
    pausedRef.current = true;
    op?.stopSpeaking();
  }, [op]);

  const resume = useCallback(() => {
    if (modeRef.current === 'idle') return;
    setPaused(false);
    pausedRef.current = false;
    if (modeRef.current === 'table' && tableRef.current) {
      void announceCell(tableRef.current, tableRow, tableColumn);
    } else {
      void speakBlock(blockIndex);
    }
  }, [announceCell, blockIndex, speakBlock, tableColumn, tableRow]);

  const repeat = useCallback(() => {
    if (mode === 'table' && table) {
      void announceCell(table, tableRow, tableColumn);
    } else if (mode === 'content') {
      void speakBlock(blockIndex);
    }
  }, [announceCell, blockIndex, mode, speakBlock, table, tableColumn, tableRow]);

  useEffect(() => {
    stop();
  }, [location.pathname]);

  useEffect(() => {
    if (!activeMode(mode)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        stop();
        return;
      }
      if (isEditable(event.target)) return;
      if (event.key === ' ' && !event.repeat) {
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
        event.key === 'ArrowDown' ? nextRow() : previousRow();
      } else if (modeRef.current === 'table' && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
        event.preventDefault();
        moveCell(event.key === (locale === 'ar' ? 'ArrowLeft' : 'ArrowRight') ? 1 : -1);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [locale, mode, moveCell, next, nextRow, pause, pausedRef, previous, previousRow, resume, stop]);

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
  }), [active, blockIndex, blocks.length, mode, next, nextCell, nextRow, pause, paused, previous, previousCell, previousRow, readPage, readSection, readTable, repeat, resume, status, stop, table, tableColumn, tableRow]);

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
