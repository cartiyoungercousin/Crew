// A session can have many agents

import type { AgentConfig, AgentState, FinishedSubagent, SubagentInfo, VisualState } from './agent';
import { FINISHED_FADE_MS, helperRows, type HelperRow, type HelperState } from './helpers';
import { subagentLine } from './externalInfo';

const PREFIX = 'helper:';
const SEP = '::';

export function helperKey(leadId: string, helperId: string): string {
  return `${PREFIX}${leadId}${SEP}${helperId}`;
}

export function isHelperKey(id: string | null | undefined): id is string {
  return typeof id === 'string' && id.startsWith(PREFIX) && id.indexOf(SEP, PREFIX.length) > 0;
}

/** The lead and the helper a key names; null for anything that is not a helper key */
export function parseHelperKey(id: string | null | undefined): {
  leadId: string;
  helperId: string;
} | null {
  if (!isHelperKey(id)) return null;
  const at = id.indexOf(SEP, PREFIX.length);
  const leadId = id.slice(PREFIX.length, at);
  const helperId = id.slice(at + SEP.length);
  return leadId === '' || helperId === '' ? null : { leadId, helperId };
}

export const PROMOTE_AFTER_MS = 60_000;
// A finished long-running helper stays at its desk this long, showing it is done, then walks out.
export const PROMOTED_LINGER_MS = 8_000;
// The longest name a helper's head label shows (its task, cut).
export const HELPER_NAME_MAX = 26;
/** the longest name a panel, tile, card or row shows (they cut it to their width themselves) */
export const HELPER_VIEW_NAME_MAX = 80;

type LeadLike = Pick<AgentState, 'subagents'> & {
  config: Pick<AgentConfig, 'id' | 'name' | 'color'>;
  finishedSubagents?: FinishedSubagent[];
};

export function helperStartedAt(info: SubagentInfo): number | undefined {
  return info.who?.startedAt ?? info.startedAt;
}

export function isLongRunning(info: SubagentInfo, now: number): boolean {
  if (info.who?.background === true) return true;
  const started = helperStartedAt(info);
  return started !== undefined && now - started >= PROMOTE_AFTER_MS;
}

const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;

export function helperName(info: SubagentInfo, max: number = HELPER_NAME_MAX): string {
  const given = info.who?.name?.trim();
  if (given) return clip(given, max);
  const task = info.description.replace(/\s+/g, ' ').trim();
  if (task !== '' && task !== 'Subagent') return clip(task, max);
  return clip(info.who?.agentType ?? 'Helper', max);
}

export interface HelperView {
  /** helperKey(leadId, id) */
  key: string;
  leadId: string;
  leadName: string;
  leadColor: string;
  helperId: string;
  name: string;
  row: HelperRow;
  visual: VisualState;
  label: string;
}

export function findHelper(
  lead: LeadLike,
  helperId: string,
): { info: SubagentInfo; finished: FinishedSubagent | null } | null {
  const running = lead.subagents.find((s) => s.id === helperId);
  if (running) return { info: running, finished: null };
  const done = (lead.finishedSubagents ?? []).find((s) => s.id === helperId);
  return done ? { info: done, finished: done } : null;
}

function viewOf(lead: LeadLike, info: SubagentInfo, row: HelperRow): HelperView {
  const finished = row.state !== 'running';
  return {
    key: helperKey(lead.config.id, info.id),
    leadId: lead.config.id,
    leadName: lead.config.name,
    leadColor: lead.config.color,
    helperId: info.id,
    name: helperName(info, HELPER_VIEW_NAME_MAX),
    row,
    visual: finished ? (row.state === 'failed' ? 'error' : 'done') : info.visual,
    label: finished ? (row.state === 'failed' ? 'Failed' : 'Finished') : info.label,
  };
}

export function helperViews(lead: LeadLike, now: number | null = null): HelperView[] {
  const rows = helperRows(lead, now);
  const out: HelperView[] = [];
  for (const row of rows) {
    const found = findHelper(lead, row.id);
    if (found) out.push(viewOf(lead, found.info, row));
  }
  return out;
}

export function helperViewByKey(
  leads: readonly LeadLike[],
  key: string | null | undefined,
): HelperView | null {
  const parsed = parseHelperKey(key);
  if (!parsed) return null;
  const lead = leads.find((a) => a.config.id === parsed.leadId);
  if (!lead) return null;
  return helperViews(lead).find((v) => v.helperId === parsed.helperId) ?? null;
}

export interface PromotionCandidate {
  key: string;
  startedAt: number;
}

export function pickPromoted(
  candidates: readonly PromotionCandidate[],
  capacity: number,
  previous: ReadonlySet<string>,
): string[] {
  if (capacity <= 0 || candidates.length === 0) return [];
  const ordered = [...candidates].sort(
    (a, b) =>
      Number(previous.has(b.key)) - Number(previous.has(a.key)) ||
      a.startedAt - b.startedAt ||
      a.key.localeCompare(b.key),
  );
  return ordered.slice(0, capacity).map((c) => c.key);
}

export function promotionCandidates(leads: readonly LeadLike[], now: number): PromotionCandidate[] {
  const out: PromotionCandidate[] = [];
  for (const lead of leads) {
    for (const info of lead.subagents) {
      if (!isLongRunning(info, now)) continue;
      out.push({
        key: helperKey(lead.config.id, info.id),
        startedAt: helperStartedAt(info) ?? now,
      });
    }
  }
  return out;
}

// What the window knows about the helper a character stands for (on AgentConfig.helper; never
// saved).
export interface HelperOf {
  leadId: string;
  leadName: string;
  leadColor: string;
  helperId: string;
}

export function isHelperAgent(agent: { config: { helper?: HelperOf } }): boolean {
  return agent.config.helper !== undefined;
}

export function helperAgentState(
  lead: AgentState,
  info: SubagentInfo,
  characterId: string,
  finished: { ok: boolean } | null = null,
): AgentState {
  const line = subagentLine(info);
  const visual: VisualState = finished ? (finished.ok ? 'done' : 'error') : info.visual;
  return {
    config: {
      id: helperKey(lead.config.id, info.id),
      name: helperName(info),
      role: `helper of ${lead.config.name}`,
      color: lead.config.color,
      voice: null,
      voiceMuted: true,
      workspacePath: lead.config.workspacePath,
      model: line.model ?? null,
      adapter: lead.config.adapter,
      permissionProfile: 'read_only',
      characterId,
      characterSource: null,
      roomId: lead.config.roomId ?? null,
      ...(lead.config.external ? { external: lead.config.external } : {}),
      helper: {
        leadId: lead.config.id,
        leadName: lead.config.name,
        leadColor: lead.config.color,
        helperId: info.id,
      },
    },
    visual,
    label: finished ? (finished.ok ? 'Finished' : 'Failed') : info.label,
    busy: !finished,
    currentTurnId: null,
    taskTitle: info.description,
    turnCount: 0,
    tokens: null,
    pendingApprovals: [],
    activeTool: null,
    subagents: [],
    filesWritten: [],
    filesRead: [],
    todos: [],
    outputTail: null,
    model: line.model ?? null,
    context: null,
    compacting: false,
    lastCompactionTs: null,
    limit: null,
    lastTest: null,
    messages: [],
    lastEventSeq: 0,
  };
}

export function runningHelperCount(agent: Pick<AgentState, 'subagents'>): number {
  return agent.subagents.length;
}

export function countSplitText(leads: number, helpers: number): string {
  const a = `${leads} ${leads === 1 ? 'agent' : 'agents'}`;
  if (helpers <= 0) return a;
  return `${a} and ${helpers} ${helpers === 1 ? 'helper' : 'helpers'}`;
}

// One entry of a helper's transcript, as its panel and tile show it.
export interface HelperTranscriptItem {
  /** stable across reads (the line's uuid, or the tool call's id) */
  id: string;
  kind: 'prompt' | 'text' | 'tool';
  text: string;
  // tool: the tool's name ("Read", "Bash"...).
  tool?: string;
  target?: string;
  // tool: no result yet / it returned / it failed.
  status?: 'running' | 'ok' | 'error';
  // tool: the end of what it printed (short).
  output?: string;
  ts?: number;
}

// What main read of a helper's own transcript (`<session>/subagents/agent-<id>.jsonl`).
export interface HelperTranscript {
  found: boolean;
  items: HelperTranscriptItem[];
  truncated: boolean;
  /** Background shell commands of the helper's own that are still running */
  background: { id: string; description: string; startedAt: number }[];
  model?: string;
  /** When the file last changed (ms since epoch) */
  updatedAt: number | null;
}

export const HELPER_TRANSCRIPT_MAX_ITEMS = 300;

export const EMPTY_HELPER_TRANSCRIPT: HelperTranscript = {
  found: false,
  items: [],
  truncated: false,
  background: [],
  updatedAt: null,
};

export function helperStateWord(state: HelperState): string {
  return state === 'running' ? 'Running' : state === 'finished' ? 'Finished' : 'Failed';
}

export { FINISHED_FADE_MS };
