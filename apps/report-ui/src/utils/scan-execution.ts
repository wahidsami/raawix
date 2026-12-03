export type ExecutionStageId = 'queued' | 'discovering' | 'scanning' | 'evaluating';
export type ExecutionStageState = 'done' | 'current' | 'error' | 'canceled' | 'pending';

export interface ExecutionStageInput {
  status: string;
  pagesDiscovered: number;
  pagesCompleted: number;
  pagesPending: number;
  currentUrl: string | null;
  currentLayer: string | null;
  hasEvaluationEvidence?: boolean;
}

export interface ExecutionStageResult {
  id: ExecutionStageId;
  state: ExecutionStageState;
}

/**
 * Derives truthful stage states from actual scan status, page counters, and SSE layer events.
 * Never infers all stages completed on failed/canceled scans.
 */
export function deriveExecutionStages(input: ExecutionStageInput): ExecutionStageResult[] {
  const status = (input.status || 'queued').toLowerCase();
  const stageIds: ExecutionStageId[] = ['queued', 'discovering', 'scanning', 'evaluating'];

  if (status === 'completed') {
    return stageIds.map((id) => ({ id, state: 'done' }));
  }

  const evaluationStarted =
    input.currentLayer === 'L1' ||
    input.currentLayer === 'L2' ||
    input.currentLayer === 'L3' ||
    input.currentLayer === 'Agent' ||
    Boolean(input.hasEvaluationEvidence) ||
    (input.pagesCompleted > 0 && input.pagesPending === 0);

  const scanningStarted =
    Boolean(input.currentUrl) || input.pagesCompleted > 0 || input.pagesDiscovered > 0;

  if (status === 'failed' || status === 'canceled') {
    // Queued (0) completed once the job was picked up; determine which stage failed/canceled
    let terminalStageIndex = 1; // Default: failed/canceled during discovery (e.g., DNS failure before discovery)
    if (evaluationStarted) {
      terminalStageIndex = 3;
    } else if (scanningStarted) {
      terminalStageIndex = 2;
    }

    const terminalState: ExecutionStageState = status === 'failed' ? 'error' : 'canceled';

    return stageIds.map((id, idx) => {
      if (idx < terminalStageIndex) return { id, state: 'done' };
      if (idx === terminalStageIndex) return { id, state: terminalState };
      return { id, state: 'pending' };
    });
  }

  // Active non-terminal states: queued, discovering, running, paused
  let activeIndex = 0;
  if (status === 'discovering') {
    activeIndex = 1;
  } else if (status === 'running' || status === 'paused') {
    activeIndex = evaluationStarted ? 3 : 2;
  }

  return stageIds.map((id, idx) => {
    if (idx < activeIndex) return { id, state: 'done' };
    if (idx === activeIndex) return { id, state: 'current' };
    return { id, state: 'pending' };
  });
}
