import type { TokenUsage } from '../events';
import type { RunOutcome } from '../runRecord';

export type Tone = 'ok' | 'failed' | 'approval' | 'helper' | 'neutral';

export type PhaseKind =
  | 'explore'
  | 'edit'
  | 'command'
  | 'test'
  | 'web'
  | 'tool'
  | 'approval'
  | 'helper'
  | 'error'
  | 'note'
  | 'mixed'
  | 'more';

export interface Tally {
  reads: string[];
  searches: number;
  lists: number;
  edits: string[];
  commands: number;
  webs: number;
  tools: number;
}

export interface Phase {
  kind: PhaseKind;
  tone: Tone;
  // The words on the node: "Read 6 files", "Edited auth.ts, auth.test.ts (+2 more)", "Ran tests ✗ 2
  // failed".
  title: string;
  detail?: string;
  ms?: number;
  reads: string[];
  writes: string[];
  children?: Phase[];
  tally?: Tally;
}

export interface Check {
  ok: boolean;
  text: string;
}

export interface TurnModel {
  key: string;
  agentId: string;
  agentName: string;
  color?: string;
  roomId: string | null;
  terminal: boolean;
  startedAt: number;
  endedAt?: number;
  durationMs: number;
  outcome: RunOutcome;
  outcomeText: string;
  prompt: string;
  asked: string;
  result: string;
  phases: Phase[];
  // Files the turn changed, relative to the project folder.
  changed: string[];
  checks: Check[];
  decisions: string[];
  tokens?: number;
  usage?: TokenUsage;
  model?: string;
  reply?: string;
  failure?: string;
  dropped: number;
  steps: number;
}

export interface Lane {
  agentId: string;
  agentName: string;
  color?: string;
  turns: number[];
}

// Work that moved from one agent to another, read from the files
export interface Handoff {
  fromTurn: number;
  fromPhase: number | null;
  toTurn: number;
  toPhase: number;
  // the files that moved (at most three names).
  files: string[];
}

export interface Totals {
  turns: number;
  durationMs: number;
  tokens: number;
  measured: number;
  files: number;
  testRuns: number;
  failedTestRuns: number;
  failedTurns: number;
  decisions: number;
}

export type ScopeKind = 'turn' | 'agent' | 'project';

export interface ExportModel {
  name: string;
  scope: ScopeKind;
  rangeLabel: string;
  turns: TurnModel[];
  lanes: Lane[];
  handoffs: Handoff[];
  totals: Totals;
  /** When the export was made */
  generatedAt: number;
  omitted: number;
  includeReplies: boolean;
}

export interface ExportOptions {
  includeReplies: boolean;
}

export const DEFAULT_OPTIONS: ExportOptions = { includeReplies: false };

export interface ExportContext {
  scope: ScopeKind;
  /** What the export is about: a project, an agent or a turn's title */
  name: string;
  rangeLabel: string;
  // The project folder, so paths read relative to it.
  projectRoot?: string | null;
  roots?: Readonly<Record<string, string>>;
  colors?: Readonly<Record<string, string>>;
  now: number;
  omitted?: number;
}

/** The longest prompt kept on a node or a line */
export const PROMPT_CHARS = 120;
/** The longest prompt in the report */
export const REPORT_PROMPT_CHARS = 320;
export const MAX_PHASES = 36;
export const MAX_NAMES = 3;
