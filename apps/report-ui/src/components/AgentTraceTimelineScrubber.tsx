import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Play, Pause, SkipBack, SkipForward, RotateCcw, Activity, CheckCircle2, XCircle, AlertCircle } from 'lucide-react';

export interface AgentTraceStep {
  stepNumber: number;
  action: string;
  target?: string;
  result?: 'pass' | 'fail' | 'needs_review' | 'info';
  description?: string;
  timestampOffsetMs?: number;
}

interface AgentTraceTimelineScrubberProps {
  steps: AgentTraceStep[];
  pageUrl?: string;
  onStepSelect?: (step: AgentTraceStep) => void;
}

export const AgentTraceTimelineScrubber: React.FC<AgentTraceTimelineScrubberProps> = ({
  steps,
  pageUrl,
  onStepSelect,
}) => {
  const { t } = useTranslation();
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const timerRef = useRef<number | null>(null);

  const activeStep = steps[currentStepIndex] || steps[0];

  useEffect(() => {
    if (isPlaying) {
      timerRef.current = window.setInterval(() => {
        setCurrentStepIndex((prev) => {
          if (prev >= steps.length - 1) {
            setIsPlaying(false);
            return prev;
          }
          const next = prev + 1;
          if (onStepSelect && steps[next]) {
            onStepSelect(steps[next]);
          }
          return next;
        });
      }, 1200);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPlaying, steps, onStepSelect]);

  const handleStepChange = (index: number) => {
    const bounded = Math.max(0, Math.min(index, steps.length - 1));
    setCurrentStepIndex(bounded);
    if (onStepSelect && steps[bounded]) {
      onStepSelect(steps[bounded]);
    }
  };

  if (!steps || steps.length === 0) {
    return (
      <div className="p-4 rounded-md border border-border bg-muted/20 text-xs text-muted-foreground text-center">
        {t('tracePlayback.noInteractiveTrace', 'No interactive trace steps recorded for this page.')}
      </div>
    );
  }

  const getResultIcon = (result?: string) => {
    switch (result) {
      case 'pass':
        return <CheckCircle2 className="w-4 h-4 text-emerald-500" />;
      case 'fail':
        return <XCircle className="w-4 h-4 text-red-500" />;
      default:
        return <AlertCircle className="w-4 h-4 text-amber-500" />;
    }
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-4 shadow-sm" data-testid="agent-trace-scrubber">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-primary" />
          <span className="font-semibold text-sm">
            {t('tracePlayback.title', 'Agent Trace Timeline Playback')}
          </span>
          {pageUrl && (
            <span className="text-xs text-muted-foreground truncate max-w-xs">({pageUrl})</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => handleStepChange(0)}
            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
            aria-label={t('tracePlayback.resetToStart', 'Reset to start')}
            title={t('tracePlayback.resetToStart', 'Reset')}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => handleStepChange(currentStepIndex - 1)}
            disabled={currentStepIndex === 0}
            className="p-1.5 rounded hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed"
            aria-label={t('tracePlayback.previousStep', 'Previous step')}
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            className="px-2.5 py-1 rounded bg-primary text-primary-foreground hover:bg-primary/90 flex items-center gap-1.5 text-xs font-medium"
            aria-label={isPlaying ? t('tracePlayback.pause', 'Pause') : t('tracePlayback.play', 'Play')}
          >
            {isPlaying ? (
              <>
                <Pause className="w-3 h-3" />
                <span>{t('tracePlayback.pause', 'Pause')}</span>
              </>
            ) : (
              <>
                <Play className="w-3 h-3" />
                <span>{t('tracePlayback.play', 'Play')}</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => handleStepChange(currentStepIndex + 1)}
            disabled={currentStepIndex >= steps.length - 1}
            className="p-1.5 rounded hover:bg-muted disabled:opacity-30 disabled:cursor-not-allowed"
            aria-label={t('tracePlayback.nextStep', 'Next step')}
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrub bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs text-muted-foreground font-mono">
          <span>
            {t('tracePlayback.stepOf', {
              current: currentStepIndex + 1,
              total: steps.length,
              defaultValue: `Step ${currentStepIndex + 1} of ${steps.length}`,
            })}
          </span>
          <span>{activeStep?.timestampOffsetMs ? `+${activeStep.timestampOffsetMs}ms` : ''}</span>
        </div>
        <input
          type="range"
          min={0}
          max={steps.length - 1}
          value={currentStepIndex}
          onChange={(e) => handleStepChange(parseInt(e.target.value, 10))}
          className="w-full accent-primary h-2 bg-muted rounded-lg appearance-none cursor-pointer"
          aria-label="Step scrubber slider"
        />
        {/* Step Marker Dots */}
        <div className="flex justify-between px-1">
          {steps.map((st, idx) => (
            <button
              key={st.stepNumber || idx}
              type="button"
              onClick={() => handleStepChange(idx)}
              className={`w-2.5 h-2.5 rounded-full transition-transform ${
                idx === currentStepIndex
                  ? 'bg-primary ring-2 ring-primary/30 scale-125'
                  : st.result === 'fail'
                  ? 'bg-red-500'
                  : st.result === 'pass'
                  ? 'bg-emerald-500'
                  : 'bg-muted-foreground/40'
              }`}
              title={`Step ${idx + 1}: ${st.action}`}
              aria-label={t('tracePlayback.jumpToStep', {
                step: idx + 1,
                defaultValue: `Jump to step ${idx + 1}`,
              })}
            />
          ))}
        </div>
      </div>

      {/* Step Inspector Card */}
      {activeStep && (
        <div className="rounded border border-border bg-muted/30 p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-foreground flex items-center gap-1.5">
              {getResultIcon(activeStep.result)}
              <span>Step {activeStep.stepNumber || currentStepIndex + 1}: {activeStep.action}</span>
            </span>
            <span className="font-mono text-[11px] bg-background px-2 py-0.5 rounded border border-border">
              {activeStep.result === 'pass'
                ? t('tracePlayback.pass', 'PASS')
                : activeStep.result === 'fail'
                ? t('tracePlayback.fail', 'FAIL')
                : activeStep.result?.toUpperCase() || 'OBSERVED'}
            </span>
          </div>
          {activeStep.target && (
            <div className="text-muted-foreground font-mono bg-background/50 p-1.5 rounded break-all border border-border/50">
              {t('tracePlayback.target', 'Target:')}{' '}
              <span className="text-foreground">{activeStep.target}</span>
            </div>
          )}
          {activeStep.description && (
            <p className="text-foreground/90">{activeStep.description}</p>
          )}
        </div>
      )}
    </div>
  );
};
