/** Route the external hook script posts to */
export const EXTERNAL_ROUTE = '/external';

export const ENDPOINT_FILE_ENV = 'CREW_ENDPOINT_FILE';

export const ENDPOINT_FILE_NAME = 'endpoint.json';

export const EXTERNAL_HOOK_DIR = 'crew-external-hook';
export const EXTERNAL_HOOK_MARKER = EXTERNAL_HOOK_DIR;

/** Hook events Crew listens to, in the order they are installed */
export const EXTERNAL_EVENTS = [
  'SessionStart',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'Notification',
  'Stop',
  'SubagentStop',
  'SessionEnd',
] as const;
export type ExternalEventName = (typeof EXTERNAL_EVENTS)[number];

export function isExternalEvent(value: unknown): value is ExternalEventName {
  return typeof value === 'string' && (EXTERNAL_EVENTS as readonly string[]).includes(value);
}

// What the server writes to <userData>/endpoint.json.
export interface EndpointInfo {
  port: number;
  token: string;
  pid: number;
  version: string;
}

export interface ExternalHookRequest {
  event: ExternalEventName;
  payload: Record<string, unknown>;
}

export interface ExternalReply {
  action: 'none' | 'allow' | 'deny';
  reason?: string;
  // True only when this answer is the user's click.
  owner?: true;
}

export const MAX_EXTERNAL_SESSIONS = 16;
export const EXTERNAL_IDLE_MS = 30 * 60 * 1000;

/** how long a permission card waits for the user before the terminal prompt takes over */
export const DEFAULT_PERMISSION_TIMEOUT_SECONDS = 120;
export const MIN_PERMISSION_TIMEOUT_SECONDS = 10;
export const MAX_PERMISSION_TIMEOUT_SECONDS = 600;

export const EXTERNAL_COLOR = '#7b8794';
export const EXTERNAL_ROLE = 'Terminal session';
export const EXTERNAL_READ_ONLY_NOTE = 'Read-only: this session runs in your terminal';

// Where a session Crew only watches really runs, from the `entrypoint` its transcript records.
export interface SessionHome {
  /** "in the Claude app", "in VS Code", "in your terminal" */
  where: string;
  place: string;
}

export function sessionHome(entrypoint: string | null | undefined): SessionHome {
  switch (entrypoint) {
    case 'claude-desktop':
      return { where: 'in the Claude app', place: 'the Claude app' };
    case 'claude-vscode':
      return { where: 'in VS Code', place: 'VS Code' };
    case 'claude-jetbrains':
      return { where: 'in your JetBrains IDE', place: 'your JetBrains IDE' };
    default:
      return { where: 'in your terminal', place: 'your terminal' };
  }
}

/** "Read-only: this session runs in the Claude app" */
export function readOnlyNote(entrypoint: string | null | undefined): string {
  return `Read-only: this session runs ${sessionHome(entrypoint).where}`;
}

// The next step shown where the message box would be: "Reply in the Claude app."
export function replyElsewhereNote(entrypoint: string | null | undefined): string {
  return `Reply in ${sessionHome(entrypoint).place}.`;
}

export const CONTINUE_IN_CREW_HINT =
  'Or continue it here: Crew picks the conversation up as one of its own agents.';

export type ExternalHooksState = 'not_installed' | 'installed' | 'outdated' | 'invalid';

export interface ExternalHooksStatus {
  state: ExternalHooksState;
  settingsPath: string;
  fileExists: boolean;
  installedEvents: ExternalEventName[];
  // The command Crew would install now.
  command: string;
  detail?: string;
}

export interface ExternalHooksPreview {
  status: ExternalHooksStatus;
  /** Unified-style diff (lines start with "+", "-" or " "); empty when nothing would change */
  diff: string;
  /** What the install would do, in a sentence */
  summary: string;
  fingerprint: string;
  backupPath: string | null;
}

export type ExternalHooksResult =
  | { ok: true; status: ExternalHooksStatus; backupPath: string | null; changed: boolean }
  | { ok: false; error: string };

export function isExternalConfig(config: { adapter: string }): boolean {
  return config.adapter === 'external';
}

export const DISCOVERY_MODES = ['ask', 'on', 'off'] as const;
export type DiscoveryMode = (typeof DISCOVERY_MODES)[number];
export const DEFAULT_DISCOVERY_MODE: DiscoveryMode = 'on';

export const DISCOVERY_RECENT_MS = 30 * 60 * 1000;
export const MAX_DISCOVERED_SESSIONS = 8;
export const MAX_SESSION_ALIAS = 40;
export const MAX_SESSION_ALIASES = 200;
/** A name taken from the session's first prompt is cut to this */
export const MAX_DERIVED_NAME = 32;

export const SEEN_FROM_TRANSCRIPT_NOTE = 'Seen from its transcript';
export const RESTART_TO_ANSWER_NOTE = 'Restart this session to answer prompts from Crew';

export interface DiscoveryFolder {
  folder: string;
  // Sessions with a transcript touched in the last 30 minutes whose working folder is this one or
  // below it.
  count: number;
  hooked: number;
  names: string[];
}

export interface ExternalDiscoverySummary {
  mode: DiscoveryMode;
  hooksInstalled: boolean;
  folders: DiscoveryFolder[];
}

// Shown wherever the hooks are previewed (a test pins the sentence).
export const HOOKS_PROMISE =
  'Crew never changes what your sessions are allowed to do; it only lets you answer prompts Claude would show anyway.';
