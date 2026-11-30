import type { PendingApproval } from './agent';

const MAX_SHORT = 70;

const HIDDEN =
  // eslint-disable-next-line no-control-regex, no-misleading-character-class
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u061c\u115f\u1160\u180e\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\u3164\ufeff\uffa0\ufff9-\ufffb\u{e0000}-\u{e007f}]|\r(?!\n)|(?<![\p{Extended_Pictographic}\ufe0f\u{1f3fb}-\u{1f3ff}])\u200d/gu;

// the text with every hidden character written out (`‹U+202E›`), so what the user reads is what
// would run.
export const showHidden = (text: string): string =>
  text.replace(
    HIDDEN,
    (c) => `‹U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}›`,
  );

const clip = (text: string, max: number) => {
  const clean = showHidden(text).replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : clean.slice(0, max - 1).trimEnd() + '…';
};

const baseName = (path: string) => {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut >= 0 ? trimmed.slice(cut + 1) || trimmed : trimmed;
};

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname || null;
  } catch {
    return null;
  }
};

const addressOf = (url: string): string | null => {
  const m = /^https?:\/\/(.+)$/i.exec(url.trim());
  return m ? m[1]!.replace(/\/+$/, '') : null;
};

const webSubject = (target: string): string => {
  const address = addressOf(target);
  return address !== null && address.replace(/\s+/g, ' ').length <= MAX_SHORT
    ? address
    : clip(hostOf(target) ?? target, MAX_SHORT);
};

export function toolLabel(tool: string): string {
  const m = /^mcp__(.+?)__(.+)$/.exec(tool);
  if (!m) return tool;
  return `${m[1]!.replace(/[_-]+/g, ' ')}: ${m[2]!.replace(/[_-]+/g, ' ')}`;
}

export function approvalQuestion(approval: Pick<PendingApproval, 'tool' | 'kind' | 'target'>): {
  verb: string;
  subject: string;
} {
  const { tool, kind, target } = approval;
  switch (kind) {
    case 'command':
      return { verb: 'Run', subject: clip(target, MAX_SHORT) };
    case 'edit':
      return {
        verb: tool === 'Write' ? 'Write' : 'Edit',
        subject: clip(baseName(target), MAX_SHORT),
      };
    case 'read':
      return { verb: 'Read', subject: clip(target, MAX_SHORT) };
    case 'web': {
      if (tool === 'WebSearch')
        return { verb: 'Search the web for', subject: clip(target, MAX_SHORT) };
      return { verb: 'Fetch', subject: webSubject(target) };
    }
    case 'subagent':
      return { verb: 'Delegate', subject: clip(target, MAX_SHORT) };
    default:
      return { verb: `Use ${toolLabel(tool)}`, subject: clip(target, MAX_SHORT) };
  }
}

export function approvalCardQuestion(approval: Pick<PendingApproval, 'tool' | 'kind' | 'target'>): {
  verb: string;
  subject: string | null;
} {
  switch (approval.kind) {
    case 'command':
      return { verb: 'Run this command?', subject: null };
    case 'read':
      return { verb: 'Read this?', subject: null };
    case 'subagent':
      return { verb: 'Hand this to a helper?', subject: null };
    case 'web':
      if (approval.tool === 'WebSearch') return { verb: 'Search the web for this?', subject: null };
      // the card shows the whole address in its block, so the question only names the site
      return {
        verb: 'Fetch',
        subject: clip(hostOf(approval.target) ?? approval.target, MAX_SHORT),
      };
    case 'edit':
      return approvalQuestion(approval);
    default:
      return {
        verb: `Use ${toolLabel(approval.tool)}${approval.target.trim() === '' ? '' : ' on this'}?`,
        subject: null,
      };
  }
}

export const SHOWS_CHARS = { bubble: 70, row: 76, board: 140, chat: 220 } as const;

export interface ReviewNeed {
  review: boolean;
  note: string;
}

export function approvalReview(
  approval: Pick<PendingApproval, 'kind' | 'target' | 'detail'>,
  limit: number,
): ReviewNeed {
  const target = approval.target.trim();
  if (target.replace(/\s+/g, ' ').length > limit) {
    return { review: true, note: 'Too long to show here.' };
  }
  if (showHidden(target) !== target) {
    return { review: true, note: 'It has hidden characters.' };
  }
  if (approval.kind === 'command' && /\r?\n\s*\S/.test(target)) {
    return { review: true, note: 'It runs more than one line.' };
  }
  if (approval.detail !== undefined && approval.detail !== '') {
    return { review: true, note: 'There is more to see in the full card.' };
  }
  return { review: false, note: '' };
}

export function approvalQuestionText(
  approval: Pick<PendingApproval, 'tool' | 'kind' | 'target'>,
): string {
  const { verb, subject } = approvalQuestion(approval);
  return subject ? `${verb} ${subject}?` : `${verb}?`;
}

// What an always-allow key means, for the button tooltip and the settings list.
export function describeAlwaysAllowKey(key: string): string {
  const web = /^WebFetch\((.+)\)$/.exec(key);
  if (web) return `Fetch pages from ${web[1]}`;
  switch (key) {
    case 'Write':
      return 'Create files (Write)';
    case 'Edit':
      return 'Edit files (Edit)';
    case 'NotebookEdit':
      return 'Edit notebooks (NotebookEdit)';
    case 'Bash':
      return 'Run shell commands (Bash); Crew still asks about what it sees as risky';
    case 'PowerShell':
      return 'Run PowerShell commands; Crew still asks about what it sees as risky';
    case 'WebSearch':
      return 'Search the web (WebSearch)';
    case 'Agent':
    case 'Task':
      return `Start helper agents (${key})`;
    default:
      return key;
  }
}

const ALWAYS_NOUN: Readonly<Record<string, string>> = {
  Write: 'writes',
  Edit: 'edits',
  NotebookEdit: 'notebook edits',
  Bash: 'commands',
  PowerShell: 'commands',
  WebSearch: 'searches',
  Agent: 'helpers',
  Task: 'helpers',
};

export function alwaysAllowButtonText(key: string | null): string {
  if (key === null) return 'Always allow';
  const web = /^WebFetch\((.+)\)$/.exec(key);
  if (web) return `Always allow ${web[1]}`;
  return `Always allow ${ALWAYS_NOUN[key] ?? key}`;
}
