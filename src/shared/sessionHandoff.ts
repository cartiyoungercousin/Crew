export const HANDOFF_DESKTOP_ENABLED = true;

export const SESSION_OPEN_IN_CLAUDE =
  'This session is open in Claude. Crew will not write to it while it is open there. Close it there, or make a copy to work on here.';
export const SESSION_OPEN_UNKNOWN =
  'Crew could not check whether this session is open in Claude, so it will not write to it. Make a copy to work on here, or try again in a moment.';
export const SESSION_WAITING_FOR_CLAUDE =
  'Waiting for the Claude app to let go of this session. Close it there and Crew will send your message.';
export const HELD_WAIT_POLL_MS = 2000;
export const SESSION_PAUSED_NOTE =
  'Paused: this session was opened in Claude. Crew will not write to it while it is open there.';
export const SESSION_AWAY =
  'This session is with Claude now. Crew shows what happens there but starts nothing. Take it back here to keep working in Crew.';
export function isHeldRefusal(error: string): boolean {
  return (
    error === SESSION_OPEN_IN_CLAUDE || error === SESSION_OPEN_UNKNOWN || error === SESSION_AWAY
  );
}
export const HANDOFF_BUSY =
  'Wait for this agent to finish (or stop it) before opening the session elsewhere.';
export const HANDOFF_NO_SESSION =
  'This agent has no session yet. Send it a first message, then open it elsewhere.';
export const HANDOFF_UNAVAILABLE = 'Opening a session in the Claude app is not available yet.';

export type HandoffResult =
  | { ok: true; command?: string; note?: string }
  | {
      ok: false;
      error: string;
      canCopy?: boolean;
    };

/** Where a handoff goes */
export type HandoffTarget = 'terminal' | 'claude-app';

// What the session registry says about one session.
export type SessionHolder =
  | { state: 'free' }
  | { state: 'live'; status: 'busy' | 'shell' | 'idle' | 'waiting'; pid: number }
  | { state: 'unknown' };

const SAFE_TOKEN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

function psQuoteBody(text: string): string {
  return text.replace(/['‘-‛]/g, (q) => q + q);
}

export function terminalCommand(
  platform: string,
  workspacePath: string,
  sessionId: string,
  cliPath?: string | null,
): string | null {
  if (!SAFE_TOKEN.test(sessionId) || workspacePath === '' || workspacePath.includes('\0')) {
    return null;
  }
  if (platform === 'win32') {
    const exe = cliPath ? `& '${psQuoteBody(cliPath)}'` : 'claude';
    return `Set-Location -LiteralPath '${psQuoteBody(workspacePath)}'; ${exe} --resume ${sessionId}`;
  }
  const exe = cliPath ? `'${cliPath.replace(/'/g, "'\\''")}'` : 'claude';
  return `cd '${workspacePath.replace(/'/g, "'\\''")}' && ${exe} --resume ${sessionId}`;
}

// The name given to a session on its first Crew turn: the agent's name, one line, no control
// characters, capped
export function sessionDisplayName(name: string, max = 60): string {
  const clean = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^-+/, '')
    .trim();
  return clean.slice(0, max).trim();
}
