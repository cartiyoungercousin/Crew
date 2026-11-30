// the app's voice: short, warm, precise where it matters (approvals)

import { isProMode } from './uiModeBoot';

/** The one-word name of each visual state, for badges and chat headers */
export const STATE_TEXT: Readonly<Record<string, string>> = {
  idle: 'Idle',
  thinking: 'Thinking',
  reading: 'Reading',
  editing: 'Editing',
  running: 'Running',
  web: 'Browsing',
  subagent: 'Delegating',
  needs_approval: 'Needs you',
  error: 'Hit a snag',
  blocked: 'Blocked',
  done: 'Done',
};

const PRO_STATE_TEXT: Readonly<Record<string, string>> = { error: 'Error' };

export function stateText(visual: string): string {
  return (isProMode() ? PRO_STATE_TEXT[visual] : undefined) ?? STATE_TEXT[visual] ?? 'Idle';
}

export function labelRepeatsState(label: string, visual: string): boolean {
  const said = label.trim().toLowerCase();
  if (said === '') return true;
  if (said.startsWith(stateText(visual).toLowerCase())) return true;
  const bare = said.replace(/[\s.:…!]+$/, '');
  return [STATE_TEXT[visual], PRO_STATE_TEXT[visual], visual].some(
    (n) => n !== undefined && bare === n.toLowerCase(),
  );
}

const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export function dangerSentence(reason: string): string {
  const clean = reason.trim().replace(/[.\s]+$/, '');
  if (clean === '') return '';
  // "Deletes", "Pushes", "Installs", "Uses the network": a verb in the third person
  const verb = /^(?!A\b|An\b|The\b|No\b|Not\b)[A-Z][a-z]+(?:es|s)\b/.test(clean);
  return verb ? `This ${lowerFirst(clean)}.` : `Heads up: ${lowerFirst(clean)}.`;
}

export type FixKind = 'recheck-cli' | 'pick-folder';

export interface FriendlyError {
  message: string;
  /** A button that fixes (or at least looks into) the problem */
  fix?: { kind: FixKind; label: string };
  // True for the generic apology (nothing in the message is specific): the note then offers "Send
  // feedback"
  unexpected?: boolean;
}

interface Rule {
  test: RegExp;
  say: (who: string) => FriendlyError;
}

const RULES: Rule[] = [
  {
    test: /^(error|failed|something went wrong|hit an error)\.?$/i,
    say: (who) => ({
      message: isProMode()
        ? `${who} stopped with an error. Send another message to retry.`
        : `${who} hit a snag and stopped. Send another message to try again.`,
    }),
  },
  {
    test: /^command failed/i,
    say: (who) => ({
      message: `A command ${who} ran didn’t work. Ask ${who} to take another look, or send a new message.`,
    }),
  },
  {
    test: /isn['’]t logged in|not logged in/i,
    say: (who) => ({
      message: `${who} couldn’t reach Claude Code. It looks like it isn’t logged in. Open a terminal, run claude, and sign in.`,
      fix: { kind: 'recheck-cli', label: 'Check again' },
    }),
  },
  {
    test: /could not start claude code|spawn|ENOENT/i,
    say: (who) => ({
      message: `${who} couldn’t start Claude Code. Is it still installed?`,
      fix: { kind: 'recheck-cli', label: 'Check Claude Code' },
    }),
  },
  {
    test: /usage limit|rate.?limit/i,
    say: (who) => ({
      message: `${who} hit a usage limit. Give it a little while, then try again.`,
    }),
  },
  {
    test: /pick a folder, not a whole drive/i,
    say: () => ({ message: 'That’s a whole drive. Pick a project folder inside it.' }),
  },
  {
    test: /workspace must be an absolute path/i,
    say: () => ({
      message: 'That folder doesn’t look right. Use “Pick folder…” to choose one.',
      fix: { kind: 'pick-folder', label: 'Pick folder…' },
    }),
  },
  {
    test: /temporary|temp folder|scratch/i,
    say: () => ({
      message:
        'That folder is temporary, so work in it could vanish. Pick one of your project folders.',
      fix: { kind: 'pick-folder', label: 'Pick folder…' },
    }),
  },
  {
    test: /agents are unavailable|database/i,
    say: () => ({
      message: 'Crew’s notebook isn’t available right now. Close Crew and open it again.',
    }),
  },
  { test: /unknown agent/i, say: () => ({ message: 'That agent isn’t in the office any more.' }) },
  {
    test: /approval is not pending/i,
    say: () => ({ message: 'That request was already answered.' }),
  },
  { test: /message is empty/i, say: () => ({ message: 'Type a message first.' }) },
  {
    test: /message is too long/i,
    say: () => ({ message: 'That message is too long. Try trimming it a bit.' }),
  },
  {
    test: /only start from an owner action/i,
    say: () => ({ message: 'That only starts when you press the button yourself.' }),
  },
  {
    test: /could not save/i,
    say: () => ({ message: 'Couldn’t save that. Give it another go.' }),
  },
  {
    test: /workflow is gone/i,
    say: () => ({ message: 'That workflow isn’t there any more.' }),
  },
  {
    test: /workflow is running/i,
    say: () => ({ message: 'That workflow is mid-run. Stop the run first.' }),
  },
];

function looksHuman(raw: string): boolean {
  if (raw.length < 4 || raw.length > 160) return false;
  if (
    /[{}[\]<>]|\n|\bat\s+\S+:\d+|\b[0-9a-f]{8}-[0-9a-f]{4}|\bERR_|\b[A-Z]{3,}_[A-Z_]{3,}|Error:|Exception/.test(
      raw,
    )
  ) {
    return false;
  }
  return /^[A-Z][^\r\n]*[.!?)]?$/.test(raw);
}

export function friendlyError(raw: string, context: { agent?: string } = {}): FriendlyError {
  const text = raw
    .replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    .replace(/^Error:\s*/i, '')
    .trim();
  const who = context.agent && context.agent.trim() !== '' ? context.agent : 'Your agent';
  for (const rule of RULES) {
    if (rule.test.test(text)) return rule.say(who);
  }
  if (looksHuman(text))
    return { message: text.endsWith('.') || /[!?)]$/.test(text) ? text : `${text}.` };
  return { message: 'Something went wrong. Give it another try in a moment.', unexpected: true };
}

export function formatAccelerator(accelerator: string, mac = false): string {
  const parts = accelerator.split('+').map((p) => p.trim());
  const named = parts.map((p) => {
    const key = p.toLowerCase();
    if (key === 'commandorcontrol' || key === 'cmdorctrl') return mac ? '⌘' : 'Ctrl';
    if (key === 'command' || key === 'cmd') return '⌘';
    if (key === 'control' || key === 'ctrl') return mac ? '⌃' : 'Ctrl';
    if (key === 'alt' || key === 'option') return mac ? '⌥' : 'Alt';
    if (key === 'shift') return mac ? '⇧' : 'Shift';
    if (key === 'super' || key === 'meta') return mac ? '⌘' : 'Win';
    return p.length === 1 ? p.toUpperCase() : p;
  });
  return mac ? named.join('') : named.join('+');
}

export function shortcutLabel(accelerator: string): string {
  return formatAccelerator(
    accelerator,
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform),
  );
}

export function sliceWhole(text: string, end: number): string {
  if (end <= 0) return '';
  if (end >= text.length) return text;
  const last = text.charCodeAt(end - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end);
}

export function shortName(name: string, max = 16): string {
  const first = name.trim().split(/\s+/)[0] ?? name;
  return first.length > max ? sliceWhole(first, max - 1).trimEnd() : first;
}

export function stripErrorPrefix(label: string): string {
  return label.replace(/^(Error|Failed|Blocked):\s*/i, '').trim();
}

export function shortStatus(label: string, words = 3, wordMax = 16): string {
  const tokens = label.trim().match(/`[^`]*`|\S+/g) ?? [];
  const clean = tokens.map((t) => {
    const word = t.replace(/`/g, '').trim();
    return word.length > wordMax ? `${sliceWhole(word, wordMax - 1).trimEnd()}…` : word;
  });
  const shown = clean.filter((w) => w !== '').slice(0, words);
  if (shown.length === 0) return '';
  const cut = clean.length > words && !shown[shown.length - 1]!.endsWith('…');
  return cut ? `${shown.join(' ')}…` : shown.join(' ');
}
