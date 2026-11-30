import type { AdapterKind } from './agent';

export interface QuitAgentFacts {
  name: string;
  adapter: AdapterKind;
  // A turn is running.
  busy: boolean;
  approvals: number;
  queued: number;
}

export interface QuitPrompt {
  title: string;
  message: string;
  detail: string[];
}

export const QUIT_TITLE = 'Quit Crew?';
export const QUIT_BUTTON = 'Quit';
export const KEEP_OPEN_BUTTON = 'Keep Crew open';
export const DONT_ASK_AGAIN = "Don't ask again";

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

export function nameList(names: readonly string[], max = 3): string {
  const clean = names.map((n) => n.trim() || 'An agent');
  if (clean.length <= 1) return clean[0] ?? '';
  if (clean.length <= max) {
    return `${clean.slice(0, -1).join(', ')} and ${clean[clean.length - 1]}`;
  }
  const shown = clean.slice(0, max - 1);
  return `${shown.join(', ')} and ${clean.length - shown.length} others`;
}

export function quitPrompt(agents: readonly QuitAgentFacts[]): QuitPrompt | null {
  const own = agents.filter((a) => a.adapter !== 'external');
  const working = own.filter((a) => a.busy);
  const approvals = own.reduce((sum, a) => sum + Math.max(0, Math.floor(a.approvals)), 0);
  const queued = own.reduce((sum, a) => sum + Math.max(0, Math.floor(a.queued)), 0);
  if (working.length === 0 && approvals === 0 && queued === 0) return null;

  const detail: string[] = [];
  let message: string;
  if (working.length > 0) {
    const one = working.length === 1;
    message = `${nameList(working.map((a) => a.name))} ${one ? 'is' : 'are'} working.`;
    const stops = one ? 'Its turn stops now.' : 'Their turns stop now.';
    if (working.every((a) => a.adapter === 'claude-cli')) {
      detail.push(
        one
          ? `${stops} What it has done so far stays in its Claude Code session.`
          : `${stops} What they have done so far stays in their Claude Code sessions.`,
      );
    } else if (working.some((a) => a.adapter !== 'mock')) {
      detail.push(`${stops} Changes already made to files stay.`);
    } else {
      detail.push(stops);
    }
  } else if (approvals > 0) {
    message = `${approvals} ${plural(approvals, 'request is', 'requests are')} waiting for your approval.`;
  } else {
    message = `${queued} ${plural(queued, 'message is', 'messages are')} waiting in Crew.`;
  }
  if (approvals > 0) {
    detail.push(
      `${approvals === 1 ? 'The step' : `The ${approvals} steps`} waiting for your approval won't run.`,
    );
  }
  if (queued > 0) {
    detail.push(
      queued === 1
        ? "1 queued message won't be sent now. It stays in Crew until you press Resume."
        : `${queued} queued messages won't be sent now. They stay in Crew until you press Resume.`,
    );
  }
  return { title: QUIT_TITLE, message, detail };
}

// The title of the short note in the chat that says how Crew and the Claude app share a session.
export const CREW_AND_CLAUDE_TITLE = 'Crew and the Claude app';

export const CREW_AND_CLAUDE_LINES: readonly string[] = [
  'Crew works in this agent’s own Claude Code session. There is nothing to sync.',
  'Open it in the Claude app, or with claude --resume in a terminal, and you’ll see everything done here.',
  'While the session is open there, Crew won’t write to it. A message you send waits until it’s free.',
  'Quitting Crew stops a running turn. What’s done so far stays in the session. Queued messages wait in Crew until you press Resume.',
];
