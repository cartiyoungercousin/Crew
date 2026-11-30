import type { AdapterKind, EffortLevel, PermissionProfile } from './agent';

export type EngineKind = 'claude-cli' | 'codex-cli' | 'gemini-cli';

export const ENGINES: readonly EngineKind[] = ['claude-cli', 'codex-cli', 'gemini-cli'];

export type OtherEngineKind = Exclude<EngineKind, 'claude-cli'>;
export const OTHER_ENGINES: readonly OtherEngineKind[] = ['codex-cli', 'gemini-cli'];

export function isEngine(value: unknown): value is EngineKind {
  return typeof value === 'string' && (ENGINES as readonly string[]).includes(value);
}

export function isOtherEngine(value: unknown): value is OtherEngineKind {
  return typeof value === 'string' && (OTHER_ENGINES as readonly string[]).includes(value);
}

export interface ProfileText {
  name: string;
  note: string;
}

export interface EngineInfo {
  kind: EngineKind;
  label: string;
  short: string;
  /** Who makes it (shown in the picker) */
  maker: string;
  binary: string;
  installHint: string;
  // How the user signs in themselves (Crew never handles a login, a key or a token).
  signInHint: string;
  approvalsInCrew: boolean;
  approvalNote: string;
  reportsTokens: boolean;
  defaultProfile: PermissionProfile;
  profiles: Partial<Record<PermissionProfile, ProfileText>> &
    Record<'ask' | 'read_only', ProfileText>;
  efforts: readonly EffortLevel[];
  // What the effort option is called in the engine's CLI, for the tooltip ("--effort",
  // "model_reasoning_effort")
  effortFlag: string | null;
  sessionsDir: string;
}

export const ENGINE_INFO: Record<EngineKind, EngineInfo> = {
  'claude-cli': {
    kind: 'claude-cli',
    label: 'Claude Code',
    short: 'Claude',
    maker: 'Anthropic',
    binary: 'claude',
    installHint: 'Install Claude Code from claude.com/claude-code, then press Re-check.',
    signInHint: 'Run "claude" in a terminal once and sign in there, then press Re-check.',
    approvalsInCrew: true,
    approvalNote: 'Crew holds every edit, command and web call for your yes.',
    reportsTokens: true,
    defaultProfile: 'ask',
    profiles: {
      read_only: { name: 'Read-only', note: 'Looks around, never changes anything.' },
      plan: {
        name: 'Plan',
        note: 'Reads the project and answers with a plan. Changes nothing until you switch mode.',
      },
      ask: { name: 'Ask first', note: 'Asks before edits, commands and web use.' },
      accept_edits: {
        name: 'Accept edits',
        note: 'Edits files in its folder without asking. Commands, the web and anything risky still ask.',
      },
      auto: {
        name: 'Auto',
        note: 'Edits and runs everyday commands without asking. Deletes, git push, installs, the web and anything outside the folder still ask.',
      },
    },
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    effortFlag: '--effort',
    sessionsDir: '~/.claude/projects',
  },
  'codex-cli': {
    kind: 'codex-cli',
    label: 'Codex',
    short: 'Codex',
    maker: 'OpenAI',
    binary: 'codex',
    installHint: 'Install the Codex CLI ("npm install -g @openai/codex"), then press Re-check.',
    signInHint: 'Run "codex login" in a terminal and sign in there, then press Re-check.',
    approvalsInCrew: false,
    approvalNote:
      "Codex's own sandbox decides. Crew can't approve Codex's steps one by one: in a Crew turn Codex never asks, it refuses anything its sandbox doesn't allow.",
    reportsTokens: true,
    defaultProfile: 'read_only',
    profiles: {
      ask: {
        name: 'Edit in its folder',
        note: "Codex's workspace-write sandbox: edits files in this folder, no network. Not approved step by step in Crew.",
      },
      read_only: {
        name: 'Read-only',
        note: "Codex's read-only sandbox: reads and runs read-only commands, changes nothing.",
      },
    },
    efforts: ['minimal', 'low', 'medium', 'high', 'xhigh'],
    effortFlag: 'model_reasoning_effort',
    sessionsDir: '~/.codex/sessions',
  },
  'gemini-cli': {
    kind: 'gemini-cli',
    label: 'Gemini CLI',
    short: 'Gemini',
    maker: 'Google',
    binary: 'gemini',
    installHint: 'Install Gemini CLI ("npm install -g @google/gemini-cli"), then press Re-check.',
    signInHint:
      "Run \"gemini\" in a terminal and sign in there with a Code Assist license or an API key, then press Re-check. Google ended personal Google sign-in for Gemini CLI on June 18, 2026 (it moved to Google's separate Antigravity CLI, which Crew can't drive yet).",
    approvalsInCrew: false,
    approvalNote:
      "Gemini's own approval mode decides. Crew can't approve Gemini's steps one by one: in a Crew turn anything Gemini would ask about is refused.",
    reportsTokens: true,
    defaultProfile: 'read_only',
    profiles: {
      ask: {
        name: 'Edit in its folder',
        note: "Gemini's auto-edit mode: edits files without asking; commands and web calls are refused. Not approved step by step in Crew.",
      },
      read_only: {
        name: 'Read-only',
        note: "Gemini's default mode: reads and searches; edits, commands and web calls are refused.",
      },
    },
    // Gemini CLI has no effort flag (its thinking budget is a settings.json value), so the picker
    // is not offered
    efforts: [],
    effortFlag: null,
    sessionsDir: '~/.gemini/tmp',
  },
};

export const LATER_ENGINES: readonly { label: string; maker: string; reason: string }[] = [
  {
    label: 'GitHub Copilot CLI',
    maker: 'GitHub',
    reason: 'Its streamed output format is not documented yet',
  },
  {
    label: 'Antigravity CLI',
    maker: 'Google',
    reason: 'Not yet: Google moved personal Gemini sign-ins to it in June 2026',
  },
  { label: 'Cursor CLI', maker: 'Cursor', reason: 'Not yet: no token or session-file details' },
  { label: 'Aider', maker: 'Aider', reason: 'Not yet: it prints plain text only' },
];

// The engine behind an agent or a terminal session; null for the practice agent.
export function engineOf(config: {
  adapter: AdapterKind;
  external?: { engine?: EngineKind } | undefined;
}): EngineKind | null {
  if (isEngine(config.adapter)) return config.adapter;
  if (config.adapter === 'external') return config.external?.engine ?? 'claude-cli';
  return null;
}

export function engineLabel(config: {
  adapter: AdapterKind;
  external?: { engine?: EngineKind } | undefined;
}): string {
  const engine = engineOf(config);
  if (engine) return ENGINE_INFO[engine].label;
  return config.adapter === 'mock' ? 'Practice' : '';
}

export function engineShort(config: {
  adapter: AdapterKind;
  external?: { engine?: EngineKind } | undefined;
}): string {
  const engine = engineOf(config);
  if (engine) return ENGINE_INFO[engine].short;
  return config.adapter === 'mock' ? 'Practice' : '';
}

export function engineModelText(
  config: { adapter: AdapterKind; external?: { engine?: EngineKind } | undefined },
  model: string | null | undefined,
): string {
  const short = engineShort(config);
  if (!model) return short;
  return short ? `${short} · ${model}` : model;
}

export function profileText(adapter: AdapterKind, profile: PermissionProfile): ProfileText {
  const engine = isEngine(adapter) ? adapter : 'claude-cli';
  const profiles = ENGINE_INFO[engine].profiles;
  // A profile this engine does not have (an engine switch, old data) is run as read-only
  return profiles[profile] ?? profiles.read_only;
}

export function profilesFor(adapter: AdapterKind): PermissionProfile[] {
  const engine = isEngine(adapter) ? adapter : 'claude-cli';
  const profiles = ENGINE_INFO[engine].profiles;
  return SAFETY_ORDER.filter((p) => profiles[p] !== undefined);
}

export const SAFETY_ORDER: readonly PermissionProfile[] = [
  'read_only',
  'plan',
  'ask',
  'accept_edits',
  'auto',
];

export function engineHasProfile(adapter: AdapterKind, profile: PermissionProfile): boolean {
  return profilesFor(adapter).includes(profile);
}

export function effortsFor(adapter: AdapterKind): readonly EffortLevel[] {
  return isEngine(adapter) ? ENGINE_INFO[adapter].efforts : [];
}

export function defaultProfileFor(adapter: AdapterKind): PermissionProfile {
  return isEngine(adapter) ? ENGINE_INFO[adapter].defaultProfile : 'ask';
}

export interface EngineStatus {
  engine: OtherEngineKind;
  installed: boolean;
  path: string | null;
  version: string | null;
  signedIn: boolean | null;
  // A short word about how ("ChatGPT", "API key"); never an account name or email.
  authMethod?: string | null;
  error?: string;
}

export type EngineStatusMap = Partial<Record<OtherEngineKind, EngineStatus>>;

export function engineStatusReady(status: EngineStatus | null | undefined): boolean {
  return status !== null && status !== undefined && status.installed && status.signedIn !== false;
}

// One plain line about an engine's setup, for the picker and the checklist.
export function engineSetupLine(
  engine: EngineKind,
  status: EngineStatus | null | undefined,
): string {
  const info = ENGINE_INFO[engine];
  if (!status) return 'Checking…';
  if (!status.installed) return `Not installed. ${info.installHint}`;
  if (status.signedIn === false) return `Not signed in. ${info.signInHint}`;
  const version = status.version ? ` ${status.version}` : '';
  if (status.signedIn === null)
    return `Installed${version}. Crew can't tell whether it's signed in; if not, ${info.signInHint.charAt(0).toLowerCase()}${info.signInHint.slice(1)}`;
  return `Ready${version}${status.authMethod ? ` (${status.authMethod})` : ''}.`;
}

export function pickDefaultEngine(
  ready: (engine: EngineKind) => boolean,
  lastUsed: AdapterKind | null,
): EngineKind | 'mock' {
  if (lastUsed && isEngine(lastUsed) && ready(lastUsed)) return lastUsed;
  return ENGINES.find((e) => ready(e)) ?? 'mock';
}

export function lastUsedEngine(
  agents: readonly { config: { adapter: AdapterKind } }[],
): EngineKind | null {
  for (let i = agents.length - 1; i >= 0; i--) {
    const adapter = agents[i]?.config.adapter;
    if (isEngine(adapter)) return adapter;
  }
  return null;
}

export interface SetupView {
  cliStatus: { installed: boolean; loggedIn: boolean } | null;
  engines?: EngineStatusMap | undefined;
}

/** Can a turn run on this engine right now? */
export function engineReadyIn(state: SetupView | null | undefined, engine: EngineKind): boolean {
  if (!state) return false;
  if (engine === 'claude-cli') {
    return state.cliStatus !== null && state.cliStatus.installed && state.cliStatus.loggedIn;
  }
  return engineStatusReady(state.engines?.[engine]);
}

/** True when an agent on this adapter cannot take a message until its engine is set up */
export function engineNeedsSetup(
  adapter: AdapterKind,
  state: SetupView | null | undefined,
): boolean {
  return isEngine(adapter) && !engineReadyIn(state, adapter);
}
