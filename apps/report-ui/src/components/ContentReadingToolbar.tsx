import { BookOpen, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Square, Table2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useOptionalContentReading } from '../context/ContentReadingContext';
import { useOptionalOperationalEvents } from '../context/OperationalEventContext';

export default function ContentReadingToolbar() {
  const { t } = useTranslation();
  const reader = useOptionalContentReading();
  const op = useOptionalOperationalEvents();
  if (!reader || !op?.accessibilityModeEnabled) return null;

  const previousLabel = t('reader.previous', 'Previous');
  const nextLabel = t('reader.next', 'Next');

  return (
    <div
      data-content-reader-toolbar
      data-voice-guidance="ignore"
      className="rounded-lg border border-border bg-card p-2 flex flex-wrap items-center gap-2"
      role="region"
      aria-label={t('reader.toolbarLabel')}
    >
      <button
        data-reader-primary
        type="button"
        className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
        onClick={reader.readPage}
      >
        <BookOpen className="h-4 w-4" aria-hidden />
        {t('reader.readPage')}
      </button>
      <button
        type="button"
        className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
        onClick={reader.readSection}
      >
        {t('reader.readSection')}
      </button>
      {reader.tableAvailabilitySettled && reader.availableTables.length > 0 && (
        <button
          type="button"
          data-reader-table
          className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium hover:bg-muted"
          onClick={() => reader.readTable()}
        >
          <Table2 className="h-4 w-4" aria-hidden />
          {t('reader.readTable')}
        </button>
      )}
      {reader.availableTables.length > 1 && (
        <label className="text-xs text-muted-foreground">
          <span className="sr-only">{t('reader.chooseTable')}</span>
          <select
            className="rounded-md border border-border bg-background px-2 py-1 text-sm text-foreground"
            value={reader.table?.id || ''}
            onChange={(event) => reader.selectTable(event.target.value)}
          >
            <option value="" disabled>{t('reader.chooseTable')}</option>
            {reader.availableTables.map((table) => (
              <option key={table.id} value={table.id}>{table.name} ({table.rowCount})</option>
            ))}
          </select>
        </label>
      )}

      {reader.active && (
        <>
          <span className="h-6 w-px bg-border" aria-hidden />
          <button
            type="button"
            className="rounded-md border border-border p-2 hover:bg-muted disabled:opacity-40"
            aria-label={reader.mode === 'table' ? t('reader.previousRow') : previousLabel}
            onClick={reader.mode === 'table' ? reader.previousRow : reader.previous}
          >
            <ChevronLeft className="h-4 w-4 rtl:rotate-180" aria-hidden />
          </button>
          <button
            type="button"
            className="rounded-md border border-border p-2 hover:bg-muted disabled:opacity-40"
            aria-label={reader.mode === 'table' ? t('reader.nextRow') : nextLabel}
            onClick={reader.mode === 'table' ? reader.nextRow : reader.next}
          >
            <ChevronRight className="h-4 w-4 rtl:rotate-180" aria-hidden />
          </button>
          {reader.mode === 'table' && (
            <>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
                onClick={reader.readRow}
              >
                {t('reader.readRow')}
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
                onClick={reader.previousCell}
              >
                {t('reader.previousCell')}
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"
                onClick={reader.nextCell}
              >
                {t('reader.nextCell')}
              </button>
            </>
          )}
          <button
            type="button"
            className="rounded-md border border-border p-2 hover:bg-muted"
            aria-label={t('reader.repeat')}
            onClick={reader.repeat}
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
          </button>
          <button
            type="button"
            className="rounded-md border border-border p-2 hover:bg-muted"
            aria-label={reader.paused ? t('reader.resume') : t('reader.pause')}
            onClick={reader.paused ? reader.resume : reader.pause}
          >
            {reader.paused ? <Play className="h-4 w-4" aria-hidden /> : <Pause className="h-4 w-4" aria-hidden />}
          </button>
          <button
            type="button"
            className="rounded-md border border-border p-2 hover:bg-muted"
            aria-label={t('reader.stop')}
            onClick={reader.stop}
          >
            <Square className="h-4 w-4" aria-hidden />
          </button>
          <span role="status" aria-live="polite" className="text-sm text-muted-foreground px-1">
            {reader.status}
          </span>
        </>
      )}
    </div>
  );
}
