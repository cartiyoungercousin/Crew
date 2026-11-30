import type { ChatSessionInfo } from './agent';

export const HANDOFF_DESKTOP_ENABLED = true;

export const SESSION_OPEN_IN_CLAUDE =
  'This session is open in Claude. Crew will not write to it while it is open there. Close it there, or make a copy to work on here.';
export const SESSION_OPEN_UNKNOWN =
  'Crew could not check whether this session is open in Claude, so it will not write to it. Make a copy to work on here, or try again in a moment.';
export const SESSION_WAITING_FOR_CLAUDE =
  'Waiting for the Claude app to let go of this session. Close it there and Crew will send your message.';
export const HELD_WAIT_POLL_MS = 2000;
// The calm line left in the chat when a running Crew turn is stopped because Claude opened the
// session
export const SESSION_PAUSED_NOTE =
  'Paused: this session was opened in Claude. Crew will not write to it while it is open there.';
/** Said when the session was handed to Claude and the user has not taken it back */
export const SESSION_AWAY =
  'This session is with Claude now. Crew shows what happens there but starts nothing. Take it back here to keep working in Crew.';
export function isHeldRefusal(error: string): boolean {
  return (
    error === SESSION_OPEN_IN_CLAUDE || error === SESSION_OPEN_UNKNOWN || error === SESSION_AWAY
  );
}
// Said for a handoff while a Crew turn is running or waiting.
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
      /** True when a copy (a new session with the same conversation) would get the user going */
      canCopy?: boolean;
    };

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

export function resumeCommand(
  engine: 'claude-cli' | 'codex-cli',
  platform: string,
  workspacePath: string,
  sessionId: string,
): string | null {
  const claude = terminalCommand(platform, workspacePath, sessionId);
  if (engine === 'claude-cli' || claude === null) return claude;
  const end = `claude --resume ${sessionId}`;
  return `${claude.slice(0, -end.length)}codex resume ${sessionId}`;
}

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

export const OPEN_IN_CLAUDE = 'Open in Claude';
/** The secondary action's words */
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
  chatSession?: ChatSessionInfo | undefined;
}

function notMine(agent: ChatHomeAgent): boolean {
  return agent.config.remote !== undefined || agent.config.helper !== undefined;
}

// true once the agent has (or is starting) a session: a turn has run, or the history has messages.
export function hasChatSession(agent: ChatHomeAgent): boolean {
  return agent.away === true || agent.turnCount > 0 || (agent.messages?.length ?? 0) > 0;
}

// The words of the line, in parts so the window can shorten the folder (from the left) and set the
// name apart.
export interface ChatHome {
  engine: 'claude-cli' | 'codex-cli' | 'mock';
  before: string;
  name: string | null;
  // the folder, short (its last two parts); '' when there is none to show.
  folder: string;
  folderName: string;
  fullPath: string;
  // Words after the folder, e.g. " when you send."
  after: string;
  hint: string | null;
  resume: string | null;
  // the session this agent left when it moved to another tool or folder: the words, and the command
  // that opens it
  earlier: { text: string; resume: string } | null;
  // True when "Open in Claude" and "Copy resume command" belong on the line (a Claude Code agent
  // with a session)
  handoff: boolean;
}

const ENGINE_WORDS: Record<'claude-cli' | 'codex-cli', string> = {
  'claude-cli': 'Claude Code',
  'codex-cli': 'Codex',
};
const ENGINE_HINT: Record<'codex-cli', string> = {
  'codex-cli': 'The codex resume list leaves out chats started in Crew, so copy the command.',
};

/** the last two parts of a folder ("Documents/Crew"), the same short form the rest of Crew shows */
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
  const earlier = earlierSession(agent.chatSession);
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
      resume: null,
      earlier,
      handoff: false,
    };
  }
  if (adapter !== 'claude-cli' && adapter !== 'codex-cli') return null;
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
      hint: null,
      resume: null,
      earlier,
      handoff: false,
    };
  }
  // the name it started with: renaming the agent later does not rename the session
  const name =
    adapter === 'claude-cli'
      ? sessionDisplayName(agent.chatSession?.name ?? agent.config.name)
      : '';
  const resume = adapter === 'codex-cli' ? (agent.chatSession?.resume ?? null) : null;
  return {
    engine: adapter,
    before: `${words} session`,
    name: name === '' ? null : name,
    folder,
    folderName,
    fullPath,
    after: '',
    hint: resume === null ? null : hint,
    resume,
    earlier,
    handoff: adapter === 'claude-cli',
  };
}

// "Before this: Claude Code session “Ada” in Documents/Crew", with the command that opens it.
function earlierSession(session: ChatSessionInfo | undefined): ChatHome['earlier'] {
  const e = session?.earlier;
  if (!e) return null;
  const name = e.name === null ? '' : ` “${e.name}”`;
  return {
    text: `Before this: ${ENGINE_WORDS[e.engine]} session${name} in ${shortFolder(e.folder)}`,
    resume: e.resume,
  };
}

export function chatHomeText(home: ChatHome, fullFolder = false): string {
  const name = home.name === null ? '' : ` “${home.name}”`;
  const folder = fullFolder ? home.fullPath : home.folder;
  return `${home.before}${name}${folder === '' ? '' : ` in ${folder}`}${home.after}`;
}

export interface FirstSendNote {
  engine: 'claude-cli' | 'codex-cli';
  lead: string;
  action: string;
  // True when `action` is a command (shown as code), false when it is a button's name.
  command: boolean;
  // Words after the action, e.g. " in that folder."
  after: string;
}

export function firstSendNote(agent: ChatHomeAgent): FirstSendNote | null {
  if (notMine(agent)) return null;
  const adapter = agent.config.adapter;
  if (adapter !== 'claude-cli' && adapter !== 'codex-cli') return null;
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
    action: COPY_RESUME_COMMAND,
    command: false,
    after: '.',
  };
}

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
