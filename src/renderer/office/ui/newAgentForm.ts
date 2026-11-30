import {
  AGENT_COLORS,
  type AdapterKind,
  type EffortLevel,
  type NewAgentInput,
  type PermissionProfile,
} from '@shared/agent';
import { defaultProfileFor, effortsFor, isEngine } from '@shared/engines';
import { comparablePath } from '@shared/paths';

export function firstFreeColor(agents: readonly { config: { color: string } }[]): string {
  return (
    AGENT_COLORS.find((c) => !agents.some((a) => a.config.color.toLowerCase() === c)) ??
    AGENT_COLORS[0]!
  );
}

export interface NewAgentDraft {
  name: string;
  role: string;
  adapter: AdapterKind;
  chosenWorkspace: string | null;
}

export function newAgentMissing(draft: NewAgentDraft): string | null {
  if (draft.name.trim() === '') return 'Give your agent a name.';
  if (draft.role.trim() === '') return 'Add a role.';
  if (isEngine(draft.adapter) && draft.chosenWorkspace === null) {
    return 'Choose a project folder.';
  }
  return null;
}

export interface NewAgentChoices extends NewAgentDraft {
  color: string;
  voice?: string;
  // '' = the CLI's default model.
  model?: string;
  effort?: EffortLevel | null;
  permissionProfile?: PermissionProfile;
  isolate?: boolean;
  roomId?: string;
  characterId?: string | null;
}

// The createAgent request. Trims the text; only a real engine (Claude Code, Codex) carries a model.
export function buildNewAgentInput(choices: NewAgentChoices): NewAgentInput {
  const real = isEngine(choices.adapter);
  const model = choices.model ?? '';
  return {
    name: choices.name.trim(),
    role: choices.role.trim(),
    color: choices.color,
    voice: choices.voice ? choices.voice : null,
    adapter: choices.adapter,
    model: real && model !== '' ? model : null,
    ...(choices.effort && effortsFor(choices.adapter).includes(choices.effort)
      ? { effort: choices.effort }
      : {}),
    permissionProfile: choices.permissionProfile ?? defaultProfileFor(choices.adapter),
    ...(choices.chosenWorkspace ? { workspacePath: choices.chosenWorkspace } : {}),
    ...(choices.isolate !== undefined ? { isolate: choices.isolate } : {}),
    ...(choices.roomId ? { roomId: choices.roomId } : {}),
    ...(choices.characterId ? { characterId: choices.characterId } : {}),
  };
}

export function sharedFolderWith(
  agents: readonly {
    config: {
      name: string;
      workspacePath: string;
      worktreeOf?: string;
      remote?: unknown;
      external?: { cwd: string };
    };
  }[],
  workspace: string | null,
  isolate: boolean,
): string[] {
  if (isolate || workspace === null || workspace.trim() === '') return [];
  const key = comparablePath(workspace.trim());
  if (key === '') return [];
  const names: string[] = [];
  for (const a of agents) {
    const c = a.config;
    if (c.remote !== undefined || c.worktreeOf !== undefined) continue;
    const folder = c.external?.cwd ?? c.workspacePath;
    if (comparablePath(folder.trim()) === key && !names.includes(c.name)) names.push(c.name);
  }
  return names;
}

export function sharedFolderNote(names: readonly string[], canOwnBranch: boolean): string {
  const who =
    names.length === 1
      ? `${names[0]} already works`
      : names.length === 2
        ? `${names[0]} and ${names[1]} already work`
        : `${names[0]}, ${names[1]} and ${names.length - 2} more already work`;
  const base = `${who} directly in this folder. Their edits and always-allow rules will be shared.`;
  return canOwnBranch ? `${base} Tick Own branch to give this agent its own copy.` : base;
}
