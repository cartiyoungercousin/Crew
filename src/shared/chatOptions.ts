import type { AdapterKind, EffortLevel, PermissionProfile } from './agent';
import { ENGINE_INFO, effortsFor, isEngine, profileText, profilesFor } from './engines';
import { DEFAULT_MODEL_NAME, modelLabel } from './models';

export const EFFORT_TEXT: Readonly<Record<EffortLevel, { name: string; note: string }>> = {
  minimal: { name: 'Minimal', note: 'Fastest. Hardly any reasoning before it answers.' },
  low: { name: 'Low', note: 'Quick answers with little thinking.' },
  medium: { name: 'Medium', note: 'A balance of speed and care.' },
  high: { name: 'High', note: 'Thinks things through. Slower, uses more of your plan.' },
  xhigh: { name: 'Extra high', note: 'Thinks hard on difficult problems.' },
  max: { name: 'Max', note: 'Thinks as long as it needs. Slowest, uses the most of your plan.' },
};

export function effortName(effort: EffortLevel | null | undefined): string {
  return effort ? EFFORT_TEXT[effort].name : 'Default';
}

export function effectiveEffort(
  adapter: AdapterKind,
  effort: EffortLevel | null | undefined,
): EffortLevel | null {
  if (!effort) return null;
  return effortsFor(adapter).includes(effort) ? effort : null;
}

export function choiceSummary(config: {
  adapter: AdapterKind;
  model: string | null;
  effort?: EffortLevel | null;
  permissionProfile: PermissionProfile;
}): { model: string; effort: string | null; mode: string } {
  const engine = isEngine(config.adapter) ? config.adapter : null;
  const effort = effectiveEffort(config.adapter, config.effort);
  return {
    model: config.model ? modelLabel(config.model) : DEFAULT_MODEL_NAME,
    effort: engine && ENGINE_INFO[engine].efforts.length > 0 ? effortName(effort) : null,
    mode: profileText(config.adapter, config.permissionProfile).name,
  };
}

export function profileNeedsWarning(profile: PermissionProfile): boolean {
  return profile === 'auto';
}

export const AUTO_MODE_WARNING =
  'Auto lets the agent edit files and run commands in its folder without asking you. That includes running programs and scripts in the folder (npm test, node build.js), and Crew cannot see what a script does inside. Crew asks before what it recognises as risky: deletes, git push, installs, deploys, changes on GitHub, network commands, web use and anything outside the folder. Your guard rules still apply. Every step is in the chat and the Run view.';

export interface SlashCommand {
  /** Without the slash: "model" */
  name: string;
  aliases?: readonly string[];
  args?: string;
  summary: string;
  handledBy: 'crew' | 'engine';
  engines?: readonly AdapterKind[];
}

export const SLASH_COMMANDS: readonly SlashCommand[] = [
  {
    name: 'clear',
    aliases: ['new', 'reset'],
    summary: 'Start a fresh conversation (the chat stays on screen)',
    handledBy: 'crew',
  },
  { name: 'model', args: '[name]', summary: 'Pick the model', handledBy: 'crew' },
  { name: 'effort', args: '[level]', summary: 'How hard it thinks', handledBy: 'crew' },
  {
    name: 'mode',
    aliases: ['permissions'],
    args: '[mode]',
    summary: 'What it may do without asking',
    handledBy: 'crew',
  },
  { name: 'plan', summary: 'Plan mode: it looks and plans, changes nothing', handledBy: 'crew' },
  {
    name: 'compact',
    args: '[focus]',
    summary: 'Free up context: summarise the conversation so far',
    handledBy: 'engine',
    engines: ['claude-cli', 'mock'],
  },
  { name: 'help', aliases: ['?'], summary: 'List these commands', handledBy: 'crew' },
];

export function commandsFor(adapter: AdapterKind): SlashCommand[] {
  return SLASH_COMMANDS.filter((c) => c.engines === undefined || c.engines.includes(adapter));
}

export function slashMenu(text: string, adapter: AdapterKind): SlashCommand[] | null {
  const m = /^\/([a-z?-]*)$/i.exec(text);
  if (!m) return null;
  const word = (m[1] ?? '').toLowerCase();
  return commandsFor(adapter).filter(
    (c) => c.name.startsWith(word) || (c.aliases ?? []).some((a) => a.startsWith(word)),
  );
}

const MODE_WORDS: Readonly<Record<string, PermissionProfile>> = {
  'read-only': 'read_only',
  readonly: 'read_only',
  read_only: 'read_only',
  read: 'read_only',
  plan: 'plan',
  ask: 'ask',
  default: 'ask',
  'ask-first': 'ask',
  'accept-edits': 'accept_edits',
  accept_edits: 'accept_edits',
  acceptedits: 'accept_edits',
  edits: 'accept_edits',
  auto: 'auto',
};

export type SlashAction =
  | { kind: 'none' }
  /** A command the engine handles itself (or one Crew does not know, such as a custom command) */
  | { kind: 'send' }
  | { kind: 'new-session' }
  | { kind: 'help' }
  | { kind: 'pick'; picker: 'model' | 'effort' | 'mode' }
  | { kind: 'set-model'; model: string | null }
  | { kind: 'set-effort'; effort: EffortLevel | null }
  | { kind: 'set-profile'; profile: PermissionProfile }
  | { kind: 'error'; message: string };

export function resolveSlash(
  text: string,
  adapter: AdapterKind,
  modelPattern: RegExp,
): SlashAction {
  const m = /^\/([a-z?][a-z0-9:_-]*)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  if (!m) return { kind: 'none' };
  const word = (m[1] ?? '').toLowerCase();
  const arg = (m[2] ?? '').trim();
  const command = commandsFor(adapter).find(
    (c) => c.name === word || (c.aliases ?? []).includes(word),
  );
  if (!command) {
    // a built-in of another engine typed here ("/compact" to Codex) is said plainly instead of
    // being sent as text
    const elsewhere = SLASH_COMMANDS.find(
      (c) => c.name === word || (c.aliases ?? []).includes(word),
    );
    if (elsewhere) {
      return {
        kind: 'error',
        message: `Only Claude Code has /${elsewhere.name}. This agent's engine does not.`,
      };
    }
    return { kind: 'send' };
  }
  if (command.handledBy === 'engine') return { kind: 'send' };

  switch (command.name) {
    case 'clear':
      return { kind: 'new-session' };
    case 'help':
      return { kind: 'help' };
    case 'plan':
      return engineOffers(adapter, 'plan')
        ? { kind: 'set-profile', profile: 'plan' }
        : { kind: 'error', message: 'This engine has no plan mode.' };
    case 'model': {
      if (arg === '') return { kind: 'pick', picker: 'model' };
      if (arg === 'default') return { kind: 'set-model', model: null };
      if (!isEngine(adapter)) return { kind: 'error', message: 'A practice agent has no model.' };
      if (!modelPattern.test(arg))
        return { kind: 'error', message: `That is not a model name: ${arg}.` };
      return { kind: 'set-model', model: arg };
    }
    case 'effort': {
      const levels = effortsFor(adapter);
      if (levels.length === 0) {
        return { kind: 'error', message: "This agent's engine has no effort setting." };
      }
      if (arg === '') return { kind: 'pick', picker: 'effort' };
      const wanted = arg.toLowerCase().replace(/[\s_-]+/g, '');
      if (wanted === 'default' || wanted === 'auto') return { kind: 'set-effort', effort: null };
      const level = levels.find(
        (l) => l === wanted || EFFORT_TEXT[l].name.toLowerCase().replace(/\s+/g, '') === wanted,
      );
      return level
        ? { kind: 'set-effort', effort: level }
        : { kind: 'error', message: `Effort is one of: ${levels.join(', ')}, or default.` };
    }
    case 'mode': {
      if (arg === '') return { kind: 'pick', picker: 'mode' };
      if (!isEngine(adapter)) return { kind: 'error', message: 'A practice agent has no modes.' };
      const slug = (words: string) => words.toLowerCase().trim().replace(/\s+/g, '-');
      const wanted = slug(arg);
      // the engine's own name for a mode ("edit-in-its-folder") works as well as Claude Code's
      // words
      const profile =
        profilesFor(adapter).find((p) => slug(profileText(adapter, p).name) === wanted) ??
        MODE_WORDS[wanted];
      if (profile && engineOffers(adapter, profile)) return { kind: 'set-profile', profile };
      const offered = profilesFor(adapter)
        .map((p) => slug(profileText(adapter, p).name))
        .join(', ');
      return { kind: 'error', message: `Mode is one of: ${offered}.` };
    }
    default:
      return { kind: 'send' };
  }
}

function engineOffers(adapter: AdapterKind, profile: PermissionProfile): boolean {
  return isEngine(adapter) && profilesFor(adapter).includes(profile);
}
