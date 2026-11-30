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

// ---- Where a Crew chat lives

export const OPEN_IN_CLAUDE = 'Open in Claude';
export const COPY_RESUME_COMMAND = 'Copy resume command';
export const OPEN_IN_CLAUDE_APP = 'Open in Claude app';
export const OPEN_IN_CLAUDE_TARGET: HandoffTarget = HANDOFF_DESKTOP_ENABLED
  ? 'claude-app'
  : 'terminal';
export const HANDOFF_ALREADY_AWAY =
  'This session is with Claude now. Take it back in the chat first.';
export const SESSION_NAME_TIP =
  'Crew names the session after the agent when it starts, so you can find it in Claude’s list.';

export interface ChatHomeAgent {
  config: {
    adapter: string;
    name: string;
    workspacePath: string;
    remote?: unknown;
    helper?: unknown;
  };
  busy: boolean;
  turnCount: number;
  away?: boolean;
  messages?: readonly { role: string }[];
}

// A friend's agent in a shared room or a helper drawn as its own character
function notMine(agent: ChatHomeAgent): boolean {
  return agent.config.remote !== undefined || agent.config.helper !== undefined;
}

export function hasChatSession(agent: ChatHomeAgent): boolean {
  return agent.away === true || agent.turnCount > 0 || (agent.messages?.length ?? 0) > 0;
}

export interface ChatHome {
  engine: 'claude-cli' | 'codex-cli' | 'gemini-cli' | 'mock';
  before: string;
  /** The session's name in quotes (Claude Code only, once it has a session) */
  name: string | null;
  folder: string;
  folderName: string;
  fullPath: string;
  after: string;
  hint: string | null;
  // True when "Open in Claude" and "Copy resume command" belong on the line (a Claude Code agent
  // with a session).
  handoff: boolean;
}

const ENGINE_WORDS: Record<'claude-cli' | 'codex-cli' | 'gemini-cli', string> = {
  'claude-cli': 'Claude Code',
  'codex-cli': 'Codex',
  'gemini-cli': 'Gemini CLI',
};
const ENGINE_HINT: Record<'codex-cli' | 'gemini-cli', string> = {
  'codex-cli':
    'Codex keeps it with its own sessions: in a terminal in that folder, codex resume lists it.',
  'gemini-cli':
    'Gemini CLI keeps it with that folder’s sessions: in a terminal there, gemini --list-sessions lists it.',
};

/** The last two parts of a folder ("Documents/Crew"), the same short form the rest of Crew shows */
function shortFolder(path: string, keep = 2): string {
  const parts = path
    .trim()
    .split(/[\\/]+/)
    .filter((p) => p !== '');
  if (parts.length === 0) return path.trim();
  return parts.slice(-keep).join('/');
}

export function chatHome(agent: ChatHomeAgent): ChatHome | null {
  if (notMine(agent)) return null;
  const adapter = agent.config.adapter;
  const fullPath = agent.config.workspacePath;
  const folder = shortFolder(fullPath);
  const folderName = shortFolder(fullPath, 1);
  if (adapter === 'mock') {
    return {
      engine: 'mock',
      before: 'Practice agent: its chat is kept in Crew, not in Claude',
      name: null,
      folder: '',
      folderName: '',
      fullPath,
      after: '.',
      hint: null,
      handoff: false,
    };
  }
  if (adapter !== 'claude-cli' && adapter !== 'codex-cli' && adapter !== 'gemini-cli') return null;
  const words = ENGINE_WORDS[adapter];
  const hint = adapter === 'claude-cli' ? null : ENGINE_HINT[adapter];
  if (!hasChatSession(agent)) {
    return {
      engine: adapter,
      before: `Starts a ${words} session`,
      name: null,
      folder,
      folderName,
      fullPath,
      after: ' when you send.',
      hint,
      handoff: false,
    };
  }
  const name = adapter === 'claude-cli' ? sessionDisplayName(agent.config.name) : '';
  return {
    engine: adapter,
    before: `${words} session`,
    name: name === '' ? null : name,
    folder,
    folderName,
    fullPath,
    after: '',
    hint,
    handoff: adapter === 'claude-cli',
  };
}

export function chatHomeText(home: ChatHome, fullFolder = false): string {
  const name = home.name === null ? '' : ` “${home.name}”`;
  const folder = fullFolder ? home.fullPath : home.folder;
  return `${home.before}${name}${folder === '' ? '' : ` in ${folder}`}${home.after}`;
}

export interface FirstSendNote {
  engine: 'claude-cli' | 'codex-cli' | 'gemini-cli';
  lead: string;
  /** "Open in Claude", or the command to run */
  action: string;
  /** True when `action` is a command (shown as code), false when it is a button's name */
  command: boolean;
  after: string;
}

export function firstSendNote(agent: ChatHomeAgent): FirstSendNote | null {
  if (notMine(agent)) return null;
  const adapter = agent.config.adapter;
  if (adapter !== 'claude-cli' && adapter !== 'codex-cli' && adapter !== 'gemini-cli') return null;
  const words = ENGINE_WORDS[adapter];
  const lead = `This chat is saved as a ${words} session in ${agent.config.workspacePath}. You can pick it up in ${
    adapter === 'claude-cli' ? 'Claude' : words
  } any time:`;
  if (adapter === 'claude-cli') {
    return { engine: adapter, lead, action: OPEN_IN_CLAUDE, command: false, after: '.' };
  }
  return {
    engine: adapter,
    lead,
    action: adapter === 'codex-cli' ? 'codex resume' : 'gemini --list-sessions',
    command: true,
    after: ' in that folder.',
  };
}

// The note as one plain sentence.
export function firstSendNoteText(note: FirstSendNote): string {
  return `${note.lead} ${note.action}${note.after}`;
}

export function firstSendNoteKey(engine: string): string {
  return `crew.chatSavedNote.${engine}`;
}

export type HandoffAvailability =
  { state: 'none' } | { state: 'ready' } | { state: 'blocked'; reason: string };

export function handoffAvailability(agent: ChatHomeAgent): HandoffAvailability {
  if (agent.config.adapter !== 'claude-cli' || notMine(agent)) return { state: 'none' };
  if (agent.away === true) return { state: 'blocked', reason: HANDOFF_ALREADY_AWAY };
  if (agent.busy) return { state: 'blocked', reason: HANDOFF_BUSY };
  if (agent.turnCount <= 0) return { state: 'blocked', reason: HANDOFF_NO_SESSION };
  return { state: 'ready' };
}
