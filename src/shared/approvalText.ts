import type { PendingApproval } from './agent';

const MAX_SHORT = 70;

const clip = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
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
      return { verb: 'Fetch', subject: clip(hostOf(target) ?? target, MAX_SHORT) };
    }
    case 'subagent':
      return { verb: 'Delegate', subject: clip(target, MAX_SHORT) };
    default:
      return { verb: `Use ${tool}`, subject: clip(target, MAX_SHORT) };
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
      return approvalQuestion(approval);
    case 'edit':
      return approvalQuestion(approval);
    default:
      return { verb: `Use ${approval.tool} on this?`, subject: null };
  }
}

export function approvalQuestionText(
  approval: Pick<PendingApproval, 'tool' | 'kind' | 'target'>,
): string {
  const { verb, subject } = approvalQuestion(approval);
  return subject ? `${verb} ${subject}?` : `${verb}?`;
}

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
      return 'Run shell commands (Bash), except risky ones';
    case 'PowerShell':
      return 'Run PowerShell commands, except risky ones';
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
