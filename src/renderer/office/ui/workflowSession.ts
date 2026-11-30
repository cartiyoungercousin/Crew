import { useSyncExternalStore } from 'react';
import { flattenSteps, type Step, type Workflow } from '@shared/workflow';
import {
  draftFromWorkflow,
  draftToSaveInput,
  isDirty,
  type EditResult,
  type WorkflowDraftModel,
} from '@shared/workflowEditorModel';
import { errorMessage } from './format';

export interface SessionState {
  open: boolean;
  workflowId: string | null;
  draft: WorkflowDraftModel;
  // What was last saved (or opened): `isDirty` compares with it.
  baseline: WorkflowDraftModel;
  selectedId: string | null;
  saving: boolean;
  error: string | null;
  notes: string[];
  history: Step[][];
  future: Step[][];
}

const MAX_HISTORY = 40;

const closed = (): SessionState => {
  const empty = draftFromWorkflow(null);
  return {
    open: false,
    workflowId: null,
    draft: empty,
    baseline: empty,
    selectedId: null,
    saving: false,
    error: null,
    notes: [],
    history: [],
    future: [],
  };
};

let state: SessionState = closed();
const listeners = new Set<() => void>();

function set(next: SessionState): void {
  state = next;
  for (const l of listeners) l();
}

export const getSession = (): SessionState => state;

export function useSession(): SessionState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function openSession(workflow: Workflow | null, options: { fresh?: boolean } = {}): void {
  if (
    state.open &&
    !options.fresh &&
    (workflow?.id ?? null) === state.workflowId &&
    (workflow !== null || isDirty(state.draft, state.baseline))
  ) {
    return;
  }
  const draft = draftFromWorkflow(workflow);
  set({
    ...closed(),
    open: true,
    workflowId: workflow?.id ?? null,
    draft,
    baseline: draftFromWorkflow(workflow),
  });
}

// close the editors and forget the draft.
export function closeSession(): void {
  set(closed());
}

export function select(stepId: string | null): void {
  if (state.selectedId !== stepId) set({ ...state, selectedId: stepId });
}

/** change the draft with a function (every editor change goes through here) */
export function updateDraft(change: (draft: WorkflowDraftModel) => WorkflowDraftModel): void {
  if (!state.open) return;
  set({ ...state, draft: change(state.draft), error: null, notes: [] });
}

export function applyEdit(result: EditResult, options: { select?: boolean } = {}): boolean {
  if (!state.open) return false;
  if (!result.ok) {
    set({ ...state, error: result.error, notes: [] });
    return false;
  }
  set({
    ...state,
    draft: { ...state.draft, steps: result.steps },
    history: [...state.history, state.draft.steps].slice(-MAX_HISTORY),
    future: [],
    error: null,
    notes: result.notes,
    selectedId:
      options.select === false
        ? state.selectedId
        : result.focusId !== ''
          ? result.focusId
          : state.selectedId,
  });
  return true;
}

export function undoEdit(): boolean {
  if (!state.open || state.history.length === 0) return false;
  const steps = state.history[state.history.length - 1]!;
  set({
    ...state,
    draft: { ...state.draft, steps },
    history: state.history.slice(0, -1),
    future: [...state.future, state.draft.steps].slice(-MAX_HISTORY),
    notes: [],
    error: null,
    selectedId:
      state.selectedId !== null && flattenHas(steps, state.selectedId) ? state.selectedId : null,
  });
  return true;
}

export function redoEdit(): boolean {
  if (!state.open || state.future.length === 0) return false;
  const steps = state.future[state.future.length - 1]!;
  set({
    ...state,
    draft: { ...state.draft, steps },
    history: [...state.history, state.draft.steps].slice(-MAX_HISTORY),
    future: state.future.slice(0, -1),
    notes: [],
    error: null,
    selectedId:
      state.selectedId !== null && flattenHas(steps, state.selectedId) ? state.selectedId : null,
  });
  return true;
}

export function historyKey(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): 'undo' | 'redo' | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return null;
  const key = event.key.toLowerCase();
  if (key === 'z') return event.shiftKey ? 'redo' : 'undo';
  if (key === 'y' && !event.shiftKey) return 'redo';
  return null;
}

const flattenHas = (steps: readonly Step[], id: string): boolean =>
  flattenSteps(steps).some((f) => f.step.id === id);

export function clearNotices(): void {
  if (state.open && (state.error !== null || state.notes.length > 0))
    set({ ...state, error: null, notes: [] });
}

export function setSessionError(error: string | null): void {
  if (state.open) set({ ...state, error });
}

export const sessionDirty = (s: SessionState = state): boolean => isDirty(s.draft, s.baseline);

export async function saveSession(blocked: boolean): Promise<Workflow | null> {
  if (!state.open || state.saving) return null;
  if (blocked) {
    set({ ...state, error: 'Fix what is marked first.' });
    return null;
  }
  set({ ...state, saving: true, error: null });
  try {
    const result = await window.crew.saveWorkflow(
      draftToSaveInput(state.draft, state.workflowId ?? undefined),
    );
    if (!result.ok) {
      set({ ...state, saving: false, error: result.error });
      return null;
    }
    const saved = draftFromWorkflow(result.workflow);
    set({
      ...state,
      saving: false,
      workflowId: result.workflow.id,
      draft: saved,
      baseline: draftFromWorkflow(result.workflow),
      error: null,
      notes: [],
    });
    return result.workflow;
  } catch (e) {
    set({ ...state, saving: false, error: errorMessage(e) });
    return null;
  }
}
