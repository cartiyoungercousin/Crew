import type { AdapterKind, EffortLevel, PermissionProfile } from './agent';

// The real engines Crew can run a turn on (the practice 'mock' agent and terminal sessions are not
// engines)
export type EngineKind = 'claude-cli' | 'codex-cli';

export const ENGINES: readonly EngineKind[] = ['claude-cli', 'codex-cli'];

/** Engines other than Claude Code: they share the generic CLI adapter and the `engines` setup status */
export type OtherEngineKind = Exclude<EngineKind, 'claude-cli'>;
export const OTHER_ENGINES: readonly OtherEngineKind[] = ['codex-cli'];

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
  /** For tight places (a chip on a row): "Claude", "Codex" */
  short: string;
  maker: string;
  binary: string;
  // How the user installs it themselves (Crew never installs anything).
  installHint: string;
  signInHint: string;
  approvalsInCrew: boolean;
  approvalNote: string;
  reportsTokens: boolean;
  defaultProfile: PermissionProfile;
  profiles: Partial<Record<PermissionProfile, ProfileText>> &
    Record<'ask' | 'read_only', ProfileText>;
  /** The effort levels the engine's CLI takes (empty = it has no such option; the picker hides) */
  efforts: readonly EffortLevel[];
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
        note: 'Edits and runs commands and scripts in its folder without asking. Crew asks before what it recognises as risky: deletes, git push, installs, deploys, the web and anything outside the folder.',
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
};

export const LATER_ENGINES: readonly { label: string; maker: string; reason: string }[] = [
  {
    label: 'GitHub Copilot CLI',
    maker: 'GitHub',
    reason: 'Its streamed output format is not documented yet',
  },
  { label: 'Cursor CLI', maker: 'Cursor', reason: 'Not yet: no token or session-file details' },
  { label: 'Aider', maker: 'Aider', reason: 'Not yet: it prints plain text only' },
];

export function engineOf(config: {
  adapter: AdapterKind;
  external?: { engine?: EngineKind } | undefined;
}): EngineKind | null {
  if (isEngine(config.adapter)) return config.adapter;
  if (config.adapter === 'external') return config.external?.engine ?? 'claude-cli';
  return null;
}

// "Codex", "Claude Code", "Practice" (the mock agent) or "" (nothing to say).
export function engineLabel(config: {
  adapter: AdapterKind;
  external?: { engine?: EngineKind } | undefined;
}): string {
  const engine = engineOf(config);
  if (engine) return ENGINE_INFO[engine].label;
  return config.adapter === 'mock' ? 'Practice' : '';
}

/** The short form of engineLabel, for chips */
export function engineShort(config: {
  adapter: AdapterKind;
  external?: { engine?: EngineKind } | undefined;
}): string {
  const engine = engineOf(config);
  if (engine) return ENGINE_INFO[engine].short;
  return config.adapter === 'mock' ? 'Practice' : '';
}

// "Codex · gpt-5" / "Claude · sonnet" / "Codex" (the engine's default model).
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

// Every profile from the most careful to the most hands-off (the order every picker lists them in).
export const SAFETY_ORDER: readonly PermissionProfile[] = [
  'read_only',
  'plan',
  'ask',
  'accept_edits',
  'auto',
];

// does this engine have this permission profile?
export function engineHasProfile(adapter: AdapterKind, profile: PermissionProfile): boolean {
  return profilesFor(adapter).includes(profile);
}

export function effortsFor(adapter: AdapterKind): readonly EffortLevel[] {
  return isEngine(adapter) ? ENGINE_INFO[adapter].efforts : [];
}

/** The profile a new agent on this engine starts with */
export function defaultProfileFor(adapter: AdapterKind): PermissionProfile {
  return isEngine(adapter) ? ENGINE_INFO[adapter].defaultProfile : 'ask';
}

export interface EngineStatus {
  engine: OtherEngineKind;
  installed: boolean;
  path: string | null;
  version: string | null;
  signedIn: boolean | null;
  authMethod?: string | null;
  error?: string;
}

export type EngineStatusMap = Partial<Record<OtherEngineKind, EngineStatus>>;

export function engineStatusReady(status: EngineStatus | null | undefined): boolean {
  return status !== null && status !== undefined && status.installed && status.signedIn !== false;
}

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

// What the window knows about setup: Claude Code's status and the other engines'.
export interface SetupView {
  cliStatus: { installed: boolean; loggedIn: boolean } | null;
  engines?: EngineStatusMap | undefined;
}

export function engineReadyIn(state: SetupView | null | undefined, engine: EngineKind): boolean {
  if (!state) return false;
  if (engine === 'claude-cli') {
    return state.cliStatus !== null && state.cliStatus.installed && state.cliStatus.loggedIn;
  }
  return engineStatusReady(state.engines?.[engine]);
}

export function engineNeedsSetup(
  adapter: AdapterKind,
  state: SetupView | null | undefined,
): boolean {
  return isEngine(adapter) && !engineReadyIn(state, adapter);
}
