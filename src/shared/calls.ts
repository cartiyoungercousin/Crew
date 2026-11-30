import type { SettingsValues } from './settings';

export const CALL_CATEGORIES = [
  'attention',
  'dangerApproval',
  'slowApproval',
  'usageLimit',
  'toolFailures',
  'collision',
  'guardBlock',
  'testsRed',
  'sessionEnded',
  'offTrack',
] as const;
export type CallCategory = (typeof CALL_CATEGORIES)[number];

export type CallSeverity = 'critical' | 'important' | 'info';

export const SEVERITY_RANK: Readonly<Record<CallSeverity, number>> = {
  critical: 0,
  important: 1,
  info: 2,
};

/** The setting that turns each category on or off */
export const CATEGORY_SETTING = {
  attention: 'calls.attention',
  dangerApproval: 'calls.dangerApproval',
  slowApproval: 'calls.slowApproval',
  usageLimit: 'calls.usageLimit',
  toolFailures: 'calls.toolFailures',
  collision: 'calls.collision',
  guardBlock: 'calls.guardBlock',
  testsRed: 'calls.testsRed',
  sessionEnded: 'calls.sessionEnded',
  offTrack: 'calls.offTrack',
} as const satisfies Record<CallCategory, keyof SettingsValues>;

export type CallSettings = Pick<
  SettingsValues,
  | (typeof CATEGORY_SETTING)[CallCategory]
  | 'calls.dangerApprovalMinutes'
  | 'calls.approvalMinutes'
  | 'calls.toolFailureCount'
  | 'calls.dnd'
  | 'calls.dndStart'
  | 'calls.dndEnd'
  | 'calls.dndAllowCritical'
  | 'calls.osNotifications'
  | 'calls.sound'
>;

export const CATEGORY_LABEL: Readonly<Record<CallCategory, { title: string; help: string }>> = {
  attention: {
    title: 'A terminal session needs you',
    help: 'Claude Code in a terminal asked for your attention.',
  },
  dangerApproval: {
    title: 'A risky approval is waiting',
    help: 'A risky request has waited longer than the time below.',
  },
  slowApproval: {
    title: 'Any approval is waiting',
    help: 'An approval has waited longer than the time below.',
  },
  usageLimit: {
    title: 'A usage limit',
    help: 'Close to the plan limit, or the limit was reached.',
  },
  toolFailures: {
    title: 'The same tool keeps failing',
    help: 'One agent’s tool failed several times in a row.',
  },
  collision: {
    title: 'Two agents changed one file',
    help: 'The collision warning appeared.',
  },
  guardBlock: {
    title: 'The guard stopped a request',
    help: 'A guard rule blocked a tool request.',
  },
  testsRed: {
    title: 'Tests failed at the end of a turn',
    help: 'A turn finished while its last test run was red.',
  },
  sessionEnded: {
    title: 'A terminal session ended mid-turn',
    help: 'A terminal session went away while it was working.',
  },
  offTrack: {
    title: 'An agent looks off track',
    help: 'Going in circles, stalled, or using tokens much faster than usual.',
  },
};

export interface Call {
  id: string;
  agentId: string;
  agentName: string;
  category: CallCategory;
  severity: CallSeverity;
  // "Maya needs an answer: an approval has waited 10 minutes".
  text: string;
  quote?: string;
  since: number;
  ref?: string;
}

export interface CallsState {
  ringing: Call | null;
  queue: Call[];
}

export const EMPTY_CALLS: CallsState = { ringing: null, queue: [] };

export const SNOOZE_MS = 15 * 60 * 1000;
// At least this long between the end of one ring and the start of the next (critical calls skip
// it).
export const RING_GAP_MS = 30 * 1000;
export const RING_CHIRPS = 4;
export const RING_CHIRP_GAP_MS = 3000;
export const MAX_QUEUE = 20;

export interface CallFacts {
  name: string;
  // another agent's name (a collision).
  other?: string;
  tool?: string;
  minutes?: number;
  count?: number;
  /** A file's base name (a collision) */
  file?: string;
  limit?: 'warning' | 'rejected';
  engine?: string;
  reason?: string;
}

const minutesText = (n: number): string => `${n} ${n === 1 ? 'minute' : 'minutes'}`;
const toolText = (tool: string | undefined): string => (tool ? ` ${tool}` : '');

export function callText(category: CallCategory, f: CallFacts): string {
  switch (category) {
    case 'attention':
      return `${f.name} needs you: ${f.engine ?? 'Claude Code'} is waiting in the terminal`;
    case 'dangerApproval':
      return `${f.name} needs an answer: a risky${toolText(f.tool)} request has waited ${minutesText(f.minutes ?? 0)}`;
    case 'slowApproval':
      return `${f.name} needs an answer: an approval has waited ${minutesText(f.minutes ?? 0)}`;
    case 'usageLimit':
      return f.limit === 'rejected'
        ? `${f.name} hit the usage limit and cannot continue`
        : `${f.name} is close to the usage limit`;
    case 'toolFailures':
      return `${f.name}${f.tool ? `: ${f.tool}` : ''} failed ${f.count ?? 0} times in a row`;
    case 'collision':
      return f.other
        ? `${f.name} and ${f.other} both changed ${f.file ?? 'the same file'}`
        : `${f.name} changed a file another agent is changing`;
    case 'guardBlock':
      return `The guard stopped ${f.name}${f.tool ? `: ${f.tool}` : ''}`;
    case 'testsRed':
      return `Tests failed when ${f.name} finished a turn`;
    case 'sessionEnded':
      return `${f.name}’s terminal session ended in the middle of a turn`;
    case 'offTrack': {
      const reason = (f.reason ?? '').replace(/\s+/g, ' ').trim();
      if (!reason) return `${f.name} looks off track`;
      return `${f.name} looks off track: ${reason.length <= 80 ? reason : `${reason.slice(0, 79).trimEnd()}…`}`;
    }
  }
}

export const callKey = (agentId: string, category: CallCategory): string =>
  `${agentId}|${category}`;

/** Order for the queue: severity first, then who has waited longest */
export function compareCalls(a: Call, b: Call): number {
  return SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.since - b.since;
}

export function notificationSeverity(type: string | undefined): CallSeverity {
  return type === 'permission_prompt' || type === 'elicitation_dialog' ? 'important' : 'info';
}

export const CATEGORY_SHORT: Readonly<Record<CallCategory, string>> = {
  attention: 'needs attention',
  dangerApproval: 'risky approval waiting',
  slowApproval: 'approval waiting',
  usageLimit: 'usage limit',
  toolFailures: 'tool keeps failing',
  collision: 'two agents on one file',
  guardBlock: 'the guard stepped in',
  testsRed: 'tests failed',
  sessionEnded: 'terminal session ended',
  offTrack: 'off track',
};
