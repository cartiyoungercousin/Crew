import {
  AGENT_COLORS,
  type AdapterKind,
  type EffortLevel,
  type NewAgentInput,
  type PermissionProfile,
} from '@shared/agent';
import { defaultProfileFor, effortsFor, isEngine } from '@shared/engines';

// The first accent no agent wears yet (the first one when all eight are taken).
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
  /** '' = the default voice */
  voice?: string;
  model?: string;
  effort?: EffortLevel | null;
  permissionProfile?: PermissionProfile;
  isolate?: boolean;
  roomId?: string;
  /** A roster character picked by the window (a template's preferred kind) */
  characterId?: string | null;
}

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
