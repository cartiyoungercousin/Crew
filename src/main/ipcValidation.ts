// IPC arguments come from renderer pages, so treat them as untrusted: check every one

import {
  DEFAULT_PERMISSION_PROFILE,
  MAX_NAME_LENGTH,
  MAX_ROLE_EDIT_LENGTH,
  MAX_ROLE_LENGTH,
  PERMISSION_PROFILES,
  isEffortLevel,
  type AdapterKind,
  type EffortLevel,
  type NewAgentInput,
  type PermissionProfile,
} from '@shared/agent';
import { isAbsolute } from 'node:path';
import { ENGINES, effortsFor, engineHasProfile } from '@shared/engines';
import type { ApprovalDecision } from '@shared/events';
import type { RemoveWorktreeRequest } from '@shared/git';
import { MAX_HANDOFF_CONTENT, MAX_HANDOFF_NOTE, type StartHandoffInput } from '@shared/handoff';
import { TIER_IDS, type TierId } from '@shared/home/blueprint';
import type {
  BuyItemInput,
  LedgerQuery,
  NeighborLotInput,
  PayFenceRepairInput,
  SaveLayoutInput,
  SnapshotExportInput,
} from '@shared/home/ipc';
import type { PlacedItem, RoomLayout } from '@shared/home/layout';
import { VIEW_MODES, type ViewMode } from '@shared/home/ipc';
import { MAX_PR_BODY, MAX_PR_TITLE, type CreatePrRequest } from '@shared/github';
import type { AcceptReviewRequest } from '@shared/review';
import type { CreateTaskInput, UpdateTaskPatch } from '@shared/tasks';
import {
  MAX_WORKFLOW_NAME,
  MAX_WORKFLOW_STEPS,
  countSteps,
  type GateDecisionInput,
  type SaveWorkflowInput,
} from '@shared/workflow';
import type { ArmRequest } from '@shared/workflowArming';
import { sanitizeSteps, sanitizeTrigger } from '@shared/workflowDefinition';
import type { AgentConfigPatch } from './storage/agents';
import { MODEL_PATTERN } from './agents/cli/buildArgs';

const DECISIONS: readonly string[] = ['allow_once', 'deny', 'always_allow'];

export const MAX_ID_LENGTH = 200;

export function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

export function isDecision(value: unknown): value is ApprovalDecision {
  return typeof value === 'string' && DECISIONS.includes(value);
}

const ADAPTERS: readonly AdapterKind[] = ['mock', ...ENGINES];
const PATCH_KEYS = [
  'name',
  'role',
  'color',
  'adapter',
  'model',
  'effort',
  'permissionProfile',
  'workspacePath',
  'voice',
  'voiceMuted',
];
const MAX_PATH_LENGTH = 1000;

function parseEffort(
  value: unknown,
): { ok: true; effort: EffortLevel | null } | { ok: false; error: string } {
  if (value === null || value === undefined) return { ok: true, effort: null };
  return isEffortLevel(value)
    ? { ok: true, effort: value }
    : { ok: false, error: 'Unknown effort.' };
}

// Check an agent-settings patch from a renderer. Unknown keys and bad values are rejected.
export function parseAgentPatch(
  value: unknown,
): { ok: true; patch: AgentConfigPatch } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const input = value as Record<string, unknown>;
  const unknownKey = Object.keys(input).find((key) => !PATCH_KEYS.includes(key));
  if (unknownKey) return { ok: false, error: `Unknown setting: ${unknownKey}` };

  const patch: AgentConfigPatch = {};
  if ('name' in input) {
    const name = parseLabel(input.name, 'Name', MAX_NAME_LENGTH);
    if (!name.ok) return name;
    patch.name = name.text;
  }
  if ('role' in input) {
    // A role may be cleared; it is trimmed, at most 60 characters, no control characters
    if (typeof input.role !== 'string') return { ok: false, error: 'Role must be text.' };
    const role = input.role.trim();
    if (role.length > MAX_ROLE_EDIT_LENGTH) {
      return { ok: false, error: `Role must be at most ${MAX_ROLE_EDIT_LENGTH} characters.` };
    }
    if (CONTROL_CHARS.test(role)) return { ok: false, error: 'Role has invalid characters.' };
    patch.role = role;
  }
  if ('color' in input) {
    if (typeof input.color !== 'string' || !COLOR_PATTERN.test(input.color.trim())) {
      return { ok: false, error: 'Color must look like #1a2b3c.' };
    }
    patch.color = input.color.trim().toLowerCase();
  }
  if ('adapter' in input) {
    if (!ADAPTERS.includes(input.adapter as AdapterKind))
      return { ok: false, error: 'Unknown engine.' };
    patch.adapter = input.adapter as AdapterKind;
  }
  if ('model' in input) {
    const model = input.model;
    if (model !== null && !(typeof model === 'string' && MODEL_PATTERN.test(model))) {
      return { ok: false, error: 'Invalid model name.' };
    }
    patch.model = model;
  }
  if ('effort' in input) {
    const effort = parseEffort(input.effort);
    if (!effort.ok) return effort;
    patch.effort = effort.effort;
  }
  if ('permissionProfile' in input) {
    const profile = input.permissionProfile;
    if (!PERMISSION_PROFILES.includes(profile as never)) {
      return { ok: false, error: 'Unknown permission profile.' };
    }
    patch.permissionProfile = profile as AgentConfigPatch['permissionProfile'];
  }
  if ('workspacePath' in input) {
    const path = input.workspacePath;
    if (
      typeof path !== 'string' ||
      path.trim() === '' ||
      path.length > MAX_PATH_LENGTH ||
      path.includes('\0')
    ) {
      return { ok: false, error: 'Invalid workspace folder.' };
    }
    patch.workspacePath = path.trim();
  }
  if ('voice' in input) {
    const voice = input.voice;
    if (voice === null || voice === '') {
      patch.voice = null;
    } else if (
      typeof voice !== 'string' ||
      voice.length > MAX_VOICE_LENGTH ||
      CONTROL_CHARS.test(voice)
    ) {
      return { ok: false, error: 'Invalid voice.' };
    } else {
      patch.voice = voice;
    }
  }
  if ('voiceMuted' in input) {
    if (typeof input.voiceMuted !== 'boolean') return { ok: false, error: 'Invalid mute setting.' };
    patch.voiceMuted = input.voiceMuted;
  }
  return { ok: true, patch };
}

const NEW_AGENT_KEYS = [
  'name',
  'role',
  'color',
  'voice',
  'adapter',
  'model',
  'effort',
  'permissionProfile',
  'workspacePath',
  'isolate',
  'roomId',
  'characterId',
];
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;
const MAX_VOICE_LENGTH = 200;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function parseLabel(
  value: unknown,
  what: string,
  max: number,
): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: `${what} is required.` };
  const text = value.trim();
  if (text.length === 0) return { ok: false, error: `${what} is required.` };
  if (text.length > max) return { ok: false, error: `${what} must be at most ${max} characters.` };
  if (CONTROL_CHARS.test(text)) return { ok: false, error: `${what} has invalid characters.` };
  return { ok: true, text };
}

export function parseNewAgent(
  value: unknown,
): { ok: true; input: NewAgentInput } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  const unknownKey = Object.keys(raw).find((key) => !NEW_AGENT_KEYS.includes(key));
  if (unknownKey) return { ok: false, error: `Unknown field: ${unknownKey}` };

  const name = parseLabel(raw.name, 'Name', MAX_NAME_LENGTH);
  if (!name.ok) return name;
  const role = parseLabel(raw.role, 'Role', MAX_ROLE_LENGTH);
  if (!role.ok) return role;

  if (typeof raw.color !== 'string' || !COLOR_PATTERN.test(raw.color)) {
    return { ok: false, error: 'Color must look like #1a2b3c.' };
  }
  if (!ADAPTERS.includes(raw.adapter as AdapterKind)) {
    return { ok: false, error: 'Unknown engine.' };
  }

  let model: string | null = null;
  if (raw.model !== undefined && raw.model !== null) {
    if (typeof raw.model !== 'string' || !MODEL_PATTERN.test(raw.model)) {
      return { ok: false, error: 'Invalid model name.' };
    }
    model = raw.model;
  }

  let permissionProfile: PermissionProfile = DEFAULT_PERMISSION_PROFILE;
  if (raw.permissionProfile !== undefined) {
    if (!PERMISSION_PROFILES.includes(raw.permissionProfile as never)) {
      return { ok: false, error: 'Unknown permission profile.' };
    }
    permissionProfile = raw.permissionProfile as PermissionProfile;
  }
  // A profile or effort this engine does not have is refused here, so a new agent never starts on
  // one.
  if (!engineHasProfile(raw.adapter as AdapterKind, permissionProfile)) {
    return { ok: false, error: 'That engine does not have this permission mode.' };
  }
  const effort = parseEffort(raw.effort);
  if (!effort.ok) return effort;
  if (effort.effort !== null && !effortsFor(raw.adapter as AdapterKind).includes(effort.effort)) {
    return { ok: false, error: 'That engine does not take this effort level.' };
  }

  let voice: string | null = null;
  if (raw.voice !== undefined && raw.voice !== null && raw.voice !== '') {
    if (
      typeof raw.voice !== 'string' ||
      raw.voice.length > MAX_VOICE_LENGTH ||
      CONTROL_CHARS.test(raw.voice)
    ) {
      return { ok: false, error: 'Invalid voice.' };
    }
    voice = raw.voice;
  }

  const input: NewAgentInput = {
    name: name.text,
    role: role.text,
    color: raw.color.toLowerCase(),
    voice,
    adapter: raw.adapter as AdapterKind,
    model,
    ...(effort.effort !== null ? { effort: effort.effort } : {}),
    permissionProfile,
  };
  if (raw.workspacePath !== undefined && raw.workspacePath !== null) {
    const path = raw.workspacePath;
    if (
      typeof path !== 'string' ||
      path.trim() === '' ||
      path.length > MAX_PATH_LENGTH ||
      path.includes('\0')
    ) {
      return { ok: false, error: 'Invalid workspace folder.' };
    }
    input.workspacePath = path.trim();
  }
  if (raw.isolate !== undefined && raw.isolate !== null) {
    if (typeof raw.isolate !== 'boolean') return { ok: false, error: 'Invalid isolate setting.' };
    input.isolate = raw.isolate;
  }
  if (raw.roomId !== undefined && raw.roomId !== null) {
    if (!isId(raw.roomId)) return { ok: false, error: 'Invalid room.' };
    input.roomId = raw.roomId;
  }
  if (raw.characterId !== undefined && raw.characterId !== null) {
    if (
      typeof raw.characterId !== 'string' ||
      !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(raw.characterId)
    ) {
      return { ok: false, error: 'Invalid character.' };
    }
    input.characterId = raw.characterId;
  }
  return { ok: true, input };
}

const HANDOFF_KEYS = ['fromAgentId', 'toAgentId', 'content', 'title', 'note', 'filePath'];

export function parseStartHandoff(
  value: unknown,
): { ok: true; input: StartHandoffInput } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  const unknownKey = Object.keys(raw).find((key) => !HANDOFF_KEYS.includes(key));
  if (unknownKey) return { ok: false, error: `Unknown field: ${unknownKey}` };
  if (!isId(raw.fromAgentId) || !isId(raw.toAgentId)) return { ok: false, error: 'Bad request.' };
  if (raw.fromAgentId === raw.toAgentId) {
    return { ok: false, error: 'Pick a different agent to hand off to.' };
  }
  if (typeof raw.content !== 'string') return { ok: false, error: 'Nothing to hand off.' };
  if (raw.content.length > MAX_HANDOFF_CONTENT) {
    return { ok: false, error: 'That is too long to hand off.' };
  }

  const input: StartHandoffInput = {
    fromAgentId: raw.fromAgentId,
    toAgentId: raw.toAgentId,
    content: raw.content,
  };
  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string' || raw.title.length > 500) {
      return { ok: false, error: 'Invalid title.' };
    }
    input.title = raw.title;
  }
  if (raw.note !== undefined && raw.note !== null) {
    if (typeof raw.note !== 'string' || raw.note.length > MAX_HANDOFF_NOTE) {
      return { ok: false, error: 'The note is too long.' };
    }
    input.note = raw.note;
  }
  if (raw.filePath !== undefined && raw.filePath !== null) {
    const path = raw.filePath;
    if (
      typeof path !== 'string' ||
      path.trim() === '' ||
      path.length > MAX_PATH_LENGTH ||
      path.includes('\0') ||
      !isAbsolute(path.trim())
    ) {
      return { ok: false, error: 'Invalid file.' };
    }
    input.filePath = path.trim();
  }
  if (input.content.trim() === '' && input.filePath === undefined) {
    return { ok: false, error: 'Nothing to hand off.' };
  }
  return { ok: true, input };
}

const WORKFLOW_KEYS = ['id', 'name', 'steps', 'trigger', 'workspacePath', 'templateId'];

export function parseSaveWorkflow(
  value: unknown,
): { ok: true; input: SaveWorkflowInput } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  const unknownKey = Object.keys(raw).find((key) => !WORKFLOW_KEYS.includes(key));
  if (unknownKey) return { ok: false, error: `Unknown field: ${unknownKey}` };
  const name = parseLabel(raw.name, 'Name', MAX_WORKFLOW_NAME);
  if (!name.ok) return name;
  if (!Array.isArray(raw.steps)) return { ok: false, error: 'Bad request.' };
  if (raw.steps.length < 1) return { ok: false, error: 'Add at least one step.' };
  const steps = sanitizeSteps(raw.steps);
  if (!steps.ok) return steps;
  if (countSteps(steps.value) > MAX_WORKFLOW_STEPS) {
    return { ok: false, error: `A workflow can have at most ${MAX_WORKFLOW_STEPS} steps.` };
  }
  const trigger = sanitizeTrigger(raw.trigger);
  if (!trigger.ok) return trigger;
  if (
    raw.workspacePath !== undefined &&
    (typeof raw.workspacePath !== 'string' || raw.workspacePath.length > MAX_PATH_LENGTH)
  ) {
    return { ok: false, error: 'Bad request.' };
  }
  if (
    raw.templateId !== undefined &&
    raw.templateId !== null &&
    (typeof raw.templateId !== 'string' || raw.templateId.length > 80)
  ) {
    return { ok: false, error: 'Bad request.' };
  }
  const input: SaveWorkflowInput = {
    name: name.text,
    steps: steps.value,
    trigger: trigger.value,
    workspacePath: typeof raw.workspacePath === 'string' ? raw.workspacePath : '',
    templateId: typeof raw.templateId === 'string' ? raw.templateId : null,
  };
  if (raw.id !== undefined) {
    if (!isId(raw.id)) return { ok: false, error: 'Bad request.' };
    input.id = raw.id;
  }
  return { ok: true, input };
}

export function parseWorkflowName(
  value: unknown,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = parseLabel(value, 'Name', MAX_WORKFLOW_NAME);
  return name.ok ? { ok: true, name: name.text } : name;
}

export function parseArmRequest(
  value: unknown,
): { ok: true; request: ArmRequest } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return { ok: false, error: 'Bad request.' };
  const raw = value as Record<string, unknown>;
  if (
    Object.keys(raw).some(
      (k) => !['workflowId', 'perRunBudget', 'perDayBudget', 'quiet'].includes(k),
    )
  ) {
    return { ok: false, error: 'Bad request.' };
  }
  if (!isId(raw.workflowId)) return { ok: false, error: 'Bad request.' };
  if (typeof raw.perRunBudget !== 'number' || typeof raw.perDayBudget !== 'number') {
    return { ok: false, error: 'Bad request.' };
  }
  let quiet: ArmRequest['quiet'] = null;
  if (raw.quiet !== null && raw.quiet !== undefined) {
    const q = raw.quiet as Record<string, unknown>;
    if (typeof q !== 'object' || typeof q.start !== 'number' || typeof q.end !== 'number') {
      return { ok: false, error: 'Bad request.' };
    }
    quiet = { start: q.start, end: q.end };
  }
  return {
    ok: true,
    request: {
      workflowId: raw.workflowId,
      perRunBudget: raw.perRunBudget,
      perDayBudget: raw.perDayBudget,
      quiet,
    },
  };
}

const GATE_KINDS = ['approve', 'reject', 'accept', 'send_back', 'pick', 'continue', 'stop'];

export function parseGateDecision(
  value: unknown,
): { ok: true; decision: GateDecisionInput } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return { ok: false, error: 'Bad request.' };
  const raw = value as Record<string, unknown>;
  if (typeof raw.kind !== 'string' || !GATE_KINDS.includes(raw.kind))
    return { ok: false, error: 'Bad request.' };
  if (raw.note !== undefined && (typeof raw.note !== 'string' || raw.note.length > 4000)) {
    return { ok: false, error: 'The note is too long.' };
  }
  const note = typeof raw.note === 'string' ? { note: raw.note } : {};
  if (raw.kind === 'pick') {
    if (!isId(raw.agentId)) return { ok: false, error: 'Pick one of the versions.' };
    return { ok: true, decision: { kind: 'pick', agentId: raw.agentId, ...note } };
  }
  return {
    ok: true,
    decision: { kind: raw.kind as Exclude<GateDecisionInput['kind'], 'pick'>, ...note },
  };
}

export function parseInstallTemplate(
  templateId: unknown,
  assignments: unknown,
  workspacePath: unknown,
):
  | { ok: true; templateId: string; assignments: Record<string, string[]>; workspacePath: string }
  | { ok: false; error: string } {
  if (!isId(templateId)) return { ok: false, error: 'Bad request.' };
  if (typeof assignments !== 'object' || assignments === null || Array.isArray(assignments)) {
    return { ok: false, error: 'Bad request.' };
  }
  const out: Record<string, string[]> = {};
  for (const [role, ids] of Object.entries(assignments)) {
    if (role.length > 40 || !Array.isArray(ids) || ids.length > 12 || !ids.every(isId)) {
      return { ok: false, error: 'Bad request.' };
    }
    out[role] = ids as string[];
  }
  if (typeof workspacePath !== 'string' || workspacePath.length > MAX_PATH_LENGTH) {
    return { ok: false, error: 'Bad request.' };
  }
  return { ok: true, templateId, assignments: out, workspacePath };
}

export function parseFolderPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const path = value.trim();
  if (path === '' || path.length > MAX_PATH_LENGTH || path.includes('\0') || !isAbsolute(path)) {
    return null;
  }
  return path;
}

const REMOVE_WORKTREE_KEYS = ['path', 'force', 'deleteBranch'];

export function parseRemoveWorktree(
  value: unknown,
): { ok: true; request: RemoveWorktreeRequest } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).some((key) => !REMOVE_WORKTREE_KEYS.includes(key))) {
    return { ok: false, error: 'Bad request.' };
  }
  const path = parseFolderPath(raw.path);
  if (path === null) return { ok: false, error: 'Invalid folder.' };
  const request: RemoveWorktreeRequest = { path };
  for (const flag of ['force', 'deleteBranch'] as const) {
    const flagValue = raw[flag];
    if (flagValue === undefined) continue;
    if (typeof flagValue !== 'boolean') return { ok: false, error: 'Bad request.' };
    request[flag] = flagValue;
  }
  return { ok: true, request };
}

const ACCEPT_KEYS = ['reviewId', 'commit'];

export function parseAcceptReview(
  value: unknown,
): { ok: true; request: AcceptReviewRequest } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).some((key) => !ACCEPT_KEYS.includes(key)) || !isId(raw.reviewId)) {
    return { ok: false, error: 'Bad request.' };
  }
  if (raw.commit === undefined) return { ok: true, request: { reviewId: raw.reviewId } };
  const commit = raw.commit;
  if (typeof commit !== 'object' || commit === null || Array.isArray(commit)) {
    return { ok: false, error: 'Bad request.' };
  }
  const message = (commit as Record<string, unknown>).message;
  if (typeof message !== 'string' || Object.keys(commit).some((k) => k !== 'message')) {
    return { ok: false, error: 'Bad request.' };
  }
  return { ok: true, request: { reviewId: raw.reviewId, commit: { message } } };
}

export function parseCreatePr(
  value: unknown,
): { ok: true; request: CreatePrRequest } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  if (
    Object.keys(raw).some((key) => !['reviewId', 'title', 'body'].includes(key)) ||
    !isId(raw.reviewId) ||
    typeof raw.title !== 'string' ||
    typeof raw.body !== 'string' ||
    raw.title.length > MAX_PR_TITLE * 4 ||
    raw.body.length > MAX_PR_BODY * 2
  ) {
    return { ok: false, error: 'Bad request.' };
  }
  return { ok: true, request: { reviewId: raw.reviewId, title: raw.title, body: raw.body } };
}

const TASK_KEYS = ['title', 'body', 'status'];

function taskFields(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  return Object.keys(raw).some((key) => !TASK_KEYS.includes(key)) ? null : raw;
}

export function parseCreateTask(
  value: unknown,
): { ok: true; input: CreateTaskInput } | { ok: false; error: string } {
  const raw = taskFields(value);
  if (!raw || raw.status !== undefined || typeof raw.title !== 'string') {
    return { ok: false, error: 'Bad request.' };
  }
  if (raw.body !== undefined && typeof raw.body !== 'string')
    return { ok: false, error: 'Bad request.' };
  return {
    ok: true,
    input: { title: raw.title, ...(typeof raw.body === 'string' ? { body: raw.body } : {}) },
  };
}

// `{ title?, body?, status?: 'inbox' | 'done' }` to change a card.
export function parseUpdateTask(
  value: unknown,
): { ok: true; patch: UpdateTaskPatch } | { ok: false; error: string } {
  const raw = taskFields(value);
  if (!raw) return { ok: false, error: 'Bad request.' };
  const patch: UpdateTaskPatch = {};
  if (raw.title !== undefined) {
    if (typeof raw.title !== 'string') return { ok: false, error: 'Bad request.' };
    patch.title = raw.title;
  }
  if (raw.body !== undefined) {
    if (typeof raw.body !== 'string') return { ok: false, error: 'Bad request.' };
    patch.body = raw.body;
  }
  if (raw.status !== undefined) {
    if (raw.status !== 'inbox' && raw.status !== 'done')
      return { ok: false, error: 'Bad request.' };
    patch.status = raw.status;
  }
  return { ok: true, patch };
}

const HOME_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function isHomeId(value: unknown): value is string {
  return typeof value === 'string' && HOME_ID.test(value);
}

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const BAD = { ok: false, error: 'Bad request.' } as const;

function plain(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  return Object.keys(raw).every((k) => keys.includes(k)) ? raw : null;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const idOrNull = (v: unknown): v is string | null => v === null || isHomeId(v);

function parseRoomNameEdits(value: unknown): Record<string, string | null> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 64) return null;
  const out: Record<string, string | null> = {};
  for (const [id, name] of entries) {
    if (!isHomeId(id)) return null;
    if (name !== null && (typeof name !== 'string' || name.length > 256)) return null;
    out[id] = name as string | null;
  }
  return out;
}

export function parseSaveLayout(value: unknown): Parsed<SaveLayoutInput> {
  const raw = plain(value, ['revision', 'rooms', 'roomNames']);
  if (!raw || !Number.isInteger(raw.revision) || (raw.revision as number) < 0) return BAD;
  const roomNames = raw.roomNames === undefined ? undefined : parseRoomNameEdits(raw.roomNames);
  if (roomNames === null) return BAD;
  if (!Array.isArray(raw.rooms) || raw.rooms.length > 32) return BAD;
  const rooms: RoomLayout[] = [];
  for (const r of raw.rooms) {
    const room = plain(r, ['roomId', 'floorMat', 'wallMat', 'items']);
    if (!room || !isHomeId(room.roomId) || !idOrNull(room.floorMat) || !idOrNull(room.wallMat)) {
      return BAD;
    }
    if (!Array.isArray(room.items) || room.items.length > 400) return BAD;
    const items: PlacedItem[] = [];
    for (const i of room.items) {
      const it = plain(i, ['uid', 'itemId', 'roomId', 'x', 'z', 'rot', 'variant', 'mountY', 'on']);
      if (
        !it ||
        !isHomeId(it.uid) ||
        !isHomeId(it.itemId) ||
        !isHomeId(it.roomId) ||
        !finite(it.x) ||
        !finite(it.z) ||
        !finite(it.rot) ||
        !idOrNull(it.variant ?? null) ||
        (it.mountY !== undefined && !finite(it.mountY)) ||
        (it.on !== undefined && !isHomeId(it.on))
      ) {
        return BAD;
      }
      items.push({
        uid: it.uid,
        itemId: it.itemId,
        roomId: it.roomId,
        x: it.x,
        z: it.z,
        rot: it.rot,
        variant: (it.variant ?? null) as string | null,
        ...(it.mountY !== undefined ? { mountY: it.mountY as number } : {}),
        ...(it.on !== undefined ? { on: it.on as string } : {}),
      });
    }
    rooms.push({
      roomId: room.roomId,
      floorMat: room.floorMat as string | null,
      wallMat: room.wallMat as string | null,
      items,
    });
  }
  return {
    ok: true,
    value: { revision: raw.revision as number, rooms, ...(roomNames ? { roomNames } : {}) },
  };
}

export function parseBuyItem(value: unknown): Parsed<BuyItemInput> {
  const raw = plain(value, ['itemId', 'variant']);
  if (!raw || !isHomeId(raw.itemId)) return BAD;
  if (raw.variant !== undefined && !isHomeId(raw.variant)) return BAD;
  return {
    ok: true,
    value: { itemId: raw.itemId, ...(raw.variant !== undefined ? { variant: raw.variant } : {}) },
  };
}

export function parsePayFenceRepair(value: unknown): Parsed<PayFenceRepairInput> {
  const raw = plain(value, ['prankId']);
  if (!raw || typeof raw.prankId !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(raw.prankId))
    return BAD;
  return { ok: true, value: { prankId: raw.prankId } };
}

/** `cottage | house | villa | tower | skyscraper` */
export function parseTierId(value: unknown): Parsed<TierId> {
  return typeof value === 'string' && (TIER_IDS as readonly string[]).includes(value)
    ? { ok: true, value: value as TierId }
    : BAD;
}

export function parseHomeId(value: unknown): Parsed<string> {
  return isHomeId(value) ? { ok: true, value } : BAD;
}

/** `pinWorkSpot(agentId, uid | null)` */
export function parsePinWorkSpot(
  agentId: unknown,
  uid: unknown,
): Parsed<{ agentId: string; uid: string | null }> {
  if (!isId(agentId) || !(uid === null || isHomeId(uid))) return BAD;
  return { ok: true, value: { agentId, uid } };
}

export function parseCharacterId(value: unknown): Parsed<string | null> {
  return value === null || isHomeId(value) ? { ok: true, value } : BAD;
}

export function parseLedgerQuery(value: unknown): Parsed<LedgerQuery> {
  if (value === undefined || value === null) return { ok: true, value: {} };
  const raw = plain(value, ['before', 'limit', 'agentId']);
  if (!raw) return BAD;
  const q: LedgerQuery = {};
  if (raw.before !== undefined) {
    if (!Number.isInteger(raw.before) || (raw.before as number) < 0) return BAD;
    q.before = raw.before as number;
  }
  if (raw.limit !== undefined) {
    if (!Number.isInteger(raw.limit) || (raw.limit as number) < 1 || (raw.limit as number) > 200)
      return BAD;
    q.limit = raw.limit as number;
  }
  if (raw.agentId !== undefined) {
    if (!isId(raw.agentId)) return BAD;
    q.agentId = raw.agentId;
  }
  return { ok: true, value: q };
}

/** `{ includeNames: boolean, includeHouseName?: boolean }`. Anything else (a path, say) is refused. */
export function parseSnapshotExport(value: unknown): Parsed<SnapshotExportInput> {
  const raw = plain(value, ['includeNames', 'includeHouseName']);
  if (!raw || typeof raw.includeNames !== 'boolean') return BAD;
  if (raw.includeHouseName !== undefined && typeof raw.includeHouseName !== 'boolean') return BAD;
  return {
    ok: true,
    value: {
      includeNames: raw.includeNames,
      ...(raw.includeHouseName !== undefined ? { includeHouseName: raw.includeHouseName } : {}),
    },
  };
}

export function parseNeighborLotInput(value: unknown): Parsed<NeighborLotInput | null> {
  if (value === null) return { ok: true, value: null };
  const raw = plain(value, ['fileName', 'snapshot']);
  if (!raw || typeof raw.fileName !== 'string' || raw.fileName.length > 260) return BAD;
  if (typeof raw.snapshot !== 'object' || raw.snapshot === null || Array.isArray(raw.snapshot))
    return BAD;
  return { ok: true, value: { fileName: raw.fileName, snapshot: raw.snapshot } };
}

export function parseViewMode(value: unknown): Parsed<ViewMode> {
  return typeof value === 'string' && (VIEW_MODES as readonly string[]).includes(value)
    ? { ok: true, value: value as ViewMode }
    : BAD;
}

// the agent id of `focusAgentInOffice`: a plain id, never a path.
export function parseFocusAgent(value: unknown): Parsed<string> {
  return isId(value) ? { ok: true, value } : BAD;
}
