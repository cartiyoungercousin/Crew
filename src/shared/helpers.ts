// an agent's helpers (subagents) as rows for the lists that show them

import type { AgentState, FinishedSubagent, SubagentInfo, VisualState } from './agent';
import { subagentLine } from './externalInfo';

export type HelperState = 'running' | 'finished' | 'failed';

export interface HelperRow {
  /** The helper's id (the Agent tool call's id) */
  id: string;
  parentId: string | null;
  depth: number;
  title: string;
  detail: string;
  model?: string;
  background: boolean;
  state: HelperState;
  startedAt?: number;
  // ms since epoch, once it ended.
  endedAt?: number;
  // What it is doing now (its own visual state and label; a finished one keeps its last).
  visual: VisualState;
  label: string;
}

// A finished helper stays listed this long, then fades out of the lists.
export const FINISHED_FADE_MS = 5 * 60 * 1000;
export const MAX_HELPER_CHARACTERS = 5;

type HelperAgent = Pick<AgentState, 'subagents'> & { finishedSubagents?: FinishedSubagent[] };

function rowOf(
  info: SubagentInfo,
  state: HelperState,
  parentId: string | null,
  depth: number,
  endedAt?: number,
): HelperRow {
  const line = subagentLine(info);
  return {
    id: info.id,
    parentId,
    depth,
    title: line.title,
    detail: line.detail,
    ...(line.model !== undefined ? { model: line.model } : {}),
    background: line.background,
    state,
    ...(line.startedAt !== undefined ? { startedAt: line.startedAt } : {}),
    ...(endedAt !== undefined ? { endedAt } : {}),
    visual: info.visual,
    label: info.label,
  };
}

export function helperRows(agent: HelperAgent, now: number | null = null): HelperRow[] {
  const running = agent.subagents;
  const finished = (agent.finishedSubagents ?? [])
    .filter((f) => now === null || now - f.endedAt < FINISHED_FADE_MS)
    .filter((f) => !running.some((r) => r.id === f.id))
    .sort((a, b) => b.endedAt - a.endedAt);
  const all = [...running, ...finished];
  const known = new Set(all.map((h) => h.id));
  const parentOf = (h: SubagentInfo): string | null => {
    const p = h.who?.parentId;
    return p !== undefined && p !== h.id && known.has(p) ? p : null;
  };
  const stateOf = (h: SubagentInfo): { state: HelperState; endedAt?: number } => {
    const f = finished.find((x) => x.id === h.id);
    return f ? { state: f.ok ? 'finished' : 'failed', endedAt: f.endedAt } : { state: 'running' };
  };
  const out: HelperRow[] = [];
  const seen = new Set<string>();
  const place = (h: SubagentInfo, depth: number) => {
    if (seen.has(h.id) || depth > 6) return;
    seen.add(h.id);
    const s = stateOf(h);
    out.push(rowOf(h, s.state, parentOf(h), depth, s.endedAt));
    for (const child of all) if (parentOf(child) === h.id) place(child, depth + 1);
  };
  // running first, then finished: roots only, children follow their parent
  for (const group of [running, finished]) {
    for (const h of group) if (parentOf(h) === null) place(h, 0);
  }
  for (const h of all) place(h, 0); // a cycle or an odd parent: still listed
  return out;
}

// "2 helpers", "1 helper", "" when none are running. Counts running helpers only.
export function helperCountText(running: number): string {
  if (running <= 0) return '';
  return `${running} ${running === 1 ? 'helper' : 'helpers'}`;
}

// The helpers to draw as characters next to a desk
export function characterSlots<T>(helpers: readonly T[]): { shown: T[]; more: number } {
  if (helpers.length <= MAX_HELPER_CHARACTERS) return { shown: [...helpers], more: 0 };
  const shown = helpers.slice(0, MAX_HELPER_CHARACTERS - 1);
  return { shown, more: helpers.length - shown.length };
}
