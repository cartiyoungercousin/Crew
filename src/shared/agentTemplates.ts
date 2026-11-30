// Agent templates (UTILITY_PASS B8)

import {
  MAX_NAME_LENGTH,
  MAX_ROLE_LENGTH,
  PERMISSION_PROFILES,
  type PermissionProfile,
} from './agent';

export const CHARACTER_PREFERENCES = ['any', 'anime', 'people', 'animals'] as const;
export type CharacterPreference = (typeof CHARACTER_PREFERENCES)[number];

export const MAX_TEMPLATE_NAME = 40;
export const MAX_TEMPLATE_INSTRUCTIONS = 2000;
export const MAX_USER_TEMPLATES = 50;

export interface AgentTemplate {
  id: string;
  name: string;
  role: string;
  permissionProfile: PermissionProfile;
  model: string | null;
  /** A note about how this role works. Never sent anywhere by Crew; see the header. */
  instructions: string;
  character: CharacterPreference;
  builtin: boolean;
}

// What the user supplies when saving a template ("Save as template" in the agent settings).
export interface AgentTemplateInput {
  name: string;
  role: string;
  permissionProfile: PermissionProfile;
  model: string | null;
  instructions: string;
  character: CharacterPreference;
}

export type AgentTemplateResult =
  { ok: true; template: AgentTemplate } | { ok: false; error: string };

const tpl = (
  id: string,
  name: string,
  role: string,
  permissionProfile: PermissionProfile,
  instructions: string,
  character: CharacterPreference,
): AgentTemplate => ({
  id,
  name,
  role,
  permissionProfile,
  model: null,
  instructions,
  character,
  builtin: true,
});

/** The seven that ship. Roles are short (a head label shows them); the notes say how the role works. */
export const BUILTIN_AGENT_TEMPLATES: readonly AgentTemplate[] = [
  tpl(
    'lead',
    'Nova',
    'Lead',
    'ask',
    'Plan the work in small steps, say what you are about to change, and ask before anything large.',
    'any',
  ),
  tpl(
    'builder',
    'Forge',
    'Builder',
    'ask',
    'Make focused changes. Keep each one small enough to review, and say which files you touched.',
    'any',
  ),
  tpl(
    'tester',
    'Probe',
    'Tester',
    'ask',
    'Write and run tests. Report what failed and why; do not change the code under test unless asked.',
    'any',
  ),
  tpl(
    'reviewer',
    'Lens',
    'Reviewer',
    'read_only',
    'Read the changes and report problems, risks and questions. Never edit files.',
    'any',
  ),
  tpl(
    'researcher',
    'Scout',
    'Researcher',
    'read_only',
    'Read the folder and answer questions with the file and line you found it in. Say when you are unsure.',
    'any',
  ),
  tpl(
    'writer',
    'Quill',
    'Writer',
    'ask',
    'Draft and edit text in the folder. Keep the owner’s voice, and mark anything you are guessing.',
    'any',
  ),
  tpl(
    'organizer',
    'Tidy',
    'Organizer',
    'ask',
    'Sort and rename files and notes. Describe the plan first, and never delete anything.',
    'any',
  ),
];

export const BUILTIN_TEMPLATE_IDS: readonly string[] = BUILTIN_AGENT_TEMPLATES.map((t) => t.id);

export const isBuiltinTemplateId = (id: string): boolean => BUILTIN_TEMPLATE_IDS.includes(id);

// Built-ins first, then the user's own in the order they were saved.
export function allTemplates(user: readonly AgentTemplate[]): AgentTemplate[] {
  return [...BUILTIN_AGENT_TEMPLATES, ...user];
}

export function templateById(
  id: string,
  user: readonly AgentTemplate[] = [],
): AgentTemplate | undefined {
  return allTemplates(user).find((t) => t.id === id);
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
export const MODEL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/;

const isPreference = (v: unknown): v is CharacterPreference =>
  typeof v === 'string' && (CHARACTER_PREFERENCES as readonly string[]).includes(v);

// Check a template from a renderer. Trims text; unknown fields are ignored; nothing here is
// trusted.
export function parseTemplateInput(
  value: unknown,
): { ok: true; input: AgentTemplateInput } | { ok: false; error: string } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'Bad request.' };
  }
  const raw = value as Record<string, unknown>;
  const label = (v: unknown, what: string, max: number) => {
    if (typeof v !== 'string' || v.trim() === '') return `${what} is required.`;
    if (v.trim().length > max) return `${what} must be at most ${max} characters.`;
    if (CONTROL.test(v)) return `${what} has invalid characters.`;
    return null;
  };
  const nameError = label(raw.name, 'Name', Math.min(MAX_TEMPLATE_NAME, MAX_NAME_LENGTH));
  if (nameError) return { ok: false, error: nameError };
  const roleError = label(raw.role, 'Role', MAX_ROLE_LENGTH);
  if (roleError) return { ok: false, error: roleError };
  if (!PERMISSION_PROFILES.includes(raw.permissionProfile as PermissionProfile)) {
    return { ok: false, error: 'Unknown permission profile.' };
  }
  let model: string | null = null;
  if (raw.model !== undefined && raw.model !== null && raw.model !== '') {
    if (typeof raw.model !== 'string' || !MODEL_NAME_PATTERN.test(raw.model)) {
      return { ok: false, error: 'Invalid model name.' };
    }
    model = raw.model;
  }
  const instructions = typeof raw.instructions === 'string' ? raw.instructions.trim() : '';
  if (instructions.length > MAX_TEMPLATE_INSTRUCTIONS) {
    return {
      ok: false,
      error: `The instructions must be at most ${MAX_TEMPLATE_INSTRUCTIONS} characters.`,
    };
  }
  if (CONTROL_EXCEPT_NEWLINE.test(instructions)) {
    return { ok: false, error: 'The instructions have invalid characters.' };
  }
  const character = raw.character === undefined ? 'any' : raw.character;
  if (!isPreference(character)) return { ok: false, error: 'Unknown character preference.' };
  return {
    ok: true,
    input: {
      name: (raw.name as string).trim(),
      role: (raw.role as string).trim(),
      permissionProfile: raw.permissionProfile as PermissionProfile,
      model,
      instructions,
      character,
    },
  };
}

const PERMISSION_WORDS: Readonly<Record<PermissionProfile, string>> = {
  read_only: 'Read-only',
  plan: 'Plan',
  ask: 'Asks first',
  accept_edits: 'Accept edits',
  auto: 'Auto',
};

export const permissionWords = (profile: PermissionProfile): string => PERMISSION_WORDS[profile];
