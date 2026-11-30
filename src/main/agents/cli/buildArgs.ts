import { ENGINE_INFO } from '@shared/engines';
import type { AgentConfig, PermissionProfile } from '@shared/agent';
import { sessionDisplayName } from '@shared/sessionHandoff';

interface ProfileFlags {
  permissionMode: 'dontAsk' | 'default' | 'plan';
  tools: readonly string[];
  hook: boolean;
}

const READ_TOOLS: readonly string[] = ['Read', 'Glob', 'Grep'];
const WORK_TOOLS: readonly string[] = [
  'Read',
  'Glob',
  'Grep',
  'Write',
  'Edit',
  'NotebookEdit',
  'Bash',
  'PowerShell',
  'WebFetch',
  'WebSearch',
  'Agent',
  'TodoWrite',
];
const ASK: ProfileFlags = { permissionMode: 'default', tools: WORK_TOOLS, hook: true };

export const PROFILE_FLAGS: Readonly<Record<PermissionProfile, ProfileFlags>> = {
  read_only: { permissionMode: 'dontAsk', tools: READ_TOOLS, hook: false },
  plan: { permissionMode: 'plan', tools: READ_TOOLS, hook: false },
  ask: ASK,
  accept_edits: ASK,
  auto: ASK,
};

export function profileUsesHook(profile: PermissionProfile): boolean {
  return (PROFILE_FLAGS[profile] ?? PROFILE_FLAGS.read_only).hook;
}

export const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/;
// What the CLI uses for session ids (UUIDs); we accept any safe token that cannot look like a flag.
export const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export interface BuildArgsOptions {
  hookSettingsPath?: string;
  // With a session to resume
  forkSession?: boolean;
  name?: string;
}

export function buildArgs(
  config: Pick<AgentConfig, 'model' | 'permissionProfile' | 'effort'>,
  sessionId: string | null,
  options: BuildArgsOptions = {},
): string[] {
  // An unknown profile (corrupt data) falls back to the most restrictive one.
  const flags = PROFILE_FLAGS[config.permissionProfile] ?? PROFILE_FLAGS.read_only;

  const args = [
    '-p',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-mode',
    flags.permissionMode,
    '--tools',
    flags.tools.join(','),
    '--restricted',
    '--strict-mcp-config',
  ];

  if (flags.hook) {
    // Refuse to build an "ask" command line without the hook: without it nothing would be asked
    if (!options.hookSettingsPath) throw new Error('The approval hook is not available.');
    args.push('--settings', options.hookSettingsPath);
  }

  if (config.model !== null) {
    if (!MODEL_PATTERN.test(config.model)) throw new Error(`Invalid model name: ${config.model}`);
    args.push('--model', config.model);
  }
  const effort = config.effort ?? null;
  // Only the levels this CLI takes
  if (effort !== null && ENGINE_INFO['claude-cli'].efforts.includes(effort)) {
    args.push('--effort', effort);
  }
  const display = options.name === undefined ? '' : sessionDisplayName(options.name);
  if (display !== '' && (sessionId === null || options.forkSession === true)) {
    args.push('--name', display);
  }
  if (sessionId !== null) {
    if (!SESSION_ID_PATTERN.test(sessionId)) throw new Error('Invalid stored session id.');
    args.push('--resume', sessionId);
    if (options.forkSession === true) args.push('--fork-session');
  }
  return args;
}
