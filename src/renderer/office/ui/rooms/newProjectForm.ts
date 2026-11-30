// The pure parts of the New project form

import { AGENT_COLORS } from '@shared/agent';
import {
  permissionWords,
  type AgentTemplate,
  type CharacterPreference,
} from '@shared/agentTemplates';
import { buildPinnedBlock, fingerprintText, notesFromText } from '@shared/claudeMd';
import {
  projectTemplateById,
  type NewProjectCrewMember,
  type NewProjectEngine,
  type NewProjectInput,
  type ProjectTemplateId,
} from '@shared/rooms';
import { assignCharacters, type PoolCharacter } from '../../character/assign';

// One line of the crew list: an agent template, whether it is in, and the name it would get.
export interface CrewRow {
  templateId: string;
  selected: boolean;
  name: string;
}

export function crewRowsFor(
  templates: readonly AgentTemplate[],
  project: ProjectTemplateId,
  previous: readonly CrewRow[] = [],
): CrewRow[] {
  const suggested = projectTemplateById(project)?.crew ?? [];
  return templates.map((t) => {
    const before = previous.find((r) => r.templateId === t.id);
    return { templateId: t.id, selected: suggested.includes(t.id), name: before?.name ?? t.name };
  });
}

export function selectedInOrder(rows: readonly CrewRow[], project: ProjectTemplateId): CrewRow[] {
  const suggested = projectTemplateById(project)?.crew ?? [];
  const chosen = rows.filter((r) => r.selected);
  const rank = (r: CrewRow): number => {
    const i = suggested.indexOf(r.templateId);
    return i === -1 ? suggested.length : i;
  };
  return [...chosen].sort((a, b) => rank(a) - rank(b));
}

export function assignColors(count: number, taken: readonly string[]): string[] {
  const used = new Set(taken.map((c) => c.toLowerCase()));
  const out: string[] = [];
  let wrap = 0;
  for (let i = 0; i < count; i++) {
    const free = AGENT_COLORS.find((c) => !used.has(c));
    const color = free ?? AGENT_COLORS[wrap++ % AGENT_COLORS.length]!;
    used.add(color);
    out.push(color);
  }
  return out;
}

export interface RosterEntry extends PoolCharacter {
  group: 'anime' | 'people' | 'animals' | 'buddies' | 'own';
}

const GROUP_OF: Record<Exclude<CharacterPreference, 'any'>, RosterEntry['group']> = {
  anime: 'anime',
  people: 'people',
  animals: 'animals',
};

export function pickCrewCharacters(input: {
  preferences: readonly CharacterPreference[];
  roster: readonly RosterEntry[];
  /** Characters already worn by agents in any room */
  inUse: readonly string[];
  excluded: readonly string[];
  favorites: readonly string[];
  accepted: readonly string[];
  included: readonly string[];
  reserved: readonly string[];
  random?: () => number;
}): (string | null)[] {
  const taken = [...input.inUse];
  const out: (string | null)[] = [];
  for (const preference of input.preferences) {
    const pool =
      preference === 'any'
        ? input.roster
        : input.roster.filter((c) => c.group === GROUP_OF[preference]);
    const roster = pool.length > 0 ? pool : input.roster;
    const picked = assignCharacters({
      agents: [
        ...taken.map((characterId, i) => ({ id: `used-${i}`, characterId })),
        { id: 'new', characterId: null },
      ],
      roster,
      excluded: input.excluded,
      favorites: input.favorites,
      accepted: input.accepted,
      included: input.included,
      reserved: input.reserved,
      ...(input.random ? { random: input.random } : {}),
    }).get('new');
    out.push(picked ?? null);
    if (picked) taken.push(picked);
  }
  return out;
}

/** the crew as the request carries it, from the rows that are in */
export function crewMembers(
  rows: readonly CrewRow[],
  templates: readonly AgentTemplate[],
  colors: readonly string[],
  characterIds: readonly (string | null)[],
): NewProjectCrewMember[] {
  const members: NewProjectCrewMember[] = [];
  rows.forEach((row, i) => {
    const template = templates.find((t) => t.id === row.templateId);
    if (!template) return;
    members.push({
      templateId: template.id,
      name: row.name.trim() === '' ? template.name : row.name.trim(),
      role: template.role,
      color: colors[i] ?? AGENT_COLORS[0]!,
      model: template.model,
      permissionProfile: template.permissionProfile,
      characterId: characterIds[i] ?? null,
      character: template.character,
    });
  });
  return members;
}

// "Nova (Lead): Plan the work in small steps..." for each template with a note: what "Add role
// notes" appends
export function roleNotesText(
  rows: readonly CrewRow[],
  templates: readonly AgentTemplate[],
): string {
  return rows
    .map((row) => templates.find((t) => t.id === row.templateId))
    .filter((t): t is AgentTemplate => t !== undefined && t.instructions.trim() !== '')
    .map((t) => `${t.role}: ${t.instructions.replace(/\s+/g, ' ')}`)
    .join('\n');
}

export function appendNoteLines(notesText: string, extra: string): string {
  const have = new Set(notesText.split('\n').map((l) => l.trim().toLowerCase()));
  const add = extra.split('\n').filter((l) => l.trim() !== '' && !have.has(l.trim().toLowerCase()));
  if (add.length === 0) return notesText;
  const base = notesText.trimEnd();
  return (base === '' ? '' : base + '\n') + add.join('\n');
}

export function claudeMdBlockFor(notesText: string): string {
  return buildPinnedBlock(notesFromText(notesText));
}

export interface ProjectFormState {
  name: string;
  startFrom: 'new' | 'existing';
  parentFolder: string | null;
  existingFolder: string | null;
  gitInit: boolean;
  template: ProjectTemplateId;
  engine: NewProjectEngine;
  isolate: boolean;
  notesText: string;
  writeClaudeMd: boolean;
}

// The request. `crew` is already built (colours and characters chosen).
export function projectInputFrom(
  form: ProjectFormState,
  crew: NewProjectCrewMember[],
): NewProjectInput {
  const notes = notesFromText(form.notesText);
  const input: NewProjectInput = {
    name: form.name.trim(),
    startFrom: form.startFrom,
    gitInit: form.gitInit,
    template: form.template,
    engine: form.engine,
    crew,
    notes,
  };
  if (form.startFrom === 'new' && form.parentFolder) input.parentFolder = form.parentFolder;
  if (form.startFrom === 'existing' && form.existingFolder)
    input.existingFolder = form.existingFolder;
  if (form.engine !== 'mock') input.isolate = form.isolate;
  if (form.writeClaudeMd && notes.length > 0) {
    input.claudeMdBlockHash = fingerprintText(buildPinnedBlock(notes));
  }
  return input;
}

export const crewMeta = (t: AgentTemplate): string =>
  `${t.role} · ${permissionWords(t.permissionProfile)}`;
