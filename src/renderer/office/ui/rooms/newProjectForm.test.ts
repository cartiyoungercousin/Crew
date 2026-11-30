import { describe, expect, it } from 'vitest';
import { AGENT_COLORS } from '@shared/agent';
import { BUILTIN_AGENT_TEMPLATES, type AgentTemplate } from '@shared/agentTemplates';
import { BLOCK_START, buildPinnedBlock, fingerprintText } from '@shared/claudeMd';
import {
  appendNoteLines,
  assignColors,
  claudeMdBlockFor,
  crewMembers,
  crewMeta,
  crewRowsFor,
  pickCrewCharacters,
  projectInputFrom,
  roleNotesText,
  selectedInOrder,
  type ProjectFormState,
  type RosterEntry,
} from './newProjectForm';

const templates = BUILTIN_AGENT_TEMPLATES;

describe('the starter crew', () => {
  it('selects what the starter template suggests, in the template list', () => {
    const rows = crewRowsFor(templates, 'web');
    expect(rows.filter((r) => r.selected).map((r) => r.templateId)).toEqual([
      'lead',
      'builder',
      'tester',
    ]);
    expect(rows).toHaveLength(7);
    expect(rows.find((r) => r.templateId === 'lead')!.name).toBe('Nova');
  });

  it('keeps names the owner typed when the starter changes', () => {
    const first = crewRowsFor(templates, 'web').map((r) =>
      r.templateId === 'lead' ? { ...r, name: 'Ada' } : r,
    );
    const next = crewRowsFor(templates, 'writing', first);
    expect(next.find((r) => r.templateId === 'lead')!.name).toBe('Ada');
    expect(next.filter((r) => r.selected).map((r) => r.templateId)).toEqual([
      'writer',
      'organizer',
    ]);
  });

  it('orders the crew with the starter’s lead first, whatever the owner ticked later', () => {
    const rows = crewRowsFor(templates, 'blank').map((r) =>
      r.templateId === 'tester' || r.templateId === 'lead' ? { ...r, selected: true } : r,
    );
    expect(selectedInOrder(rows, 'blank').map((r) => r.templateId)).toEqual(['lead', 'tester']);
    const reversed = [...rows].reverse();
    expect(selectedInOrder(reversed, 'blank')[0]!.templateId).toBe('lead');
  });

  it('gives each member the next accent nobody wears, wrapping when they run out', () => {
    expect(assignColors(3, [])).toEqual(AGENT_COLORS.slice(0, 3));
    expect(assignColors(2, [AGENT_COLORS[0]!.toUpperCase(), AGENT_COLORS[1]!])).toEqual(
      AGENT_COLORS.slice(2, 4),
    );
    const many = assignColors(10, []);
    expect(many).toHaveLength(10);
    expect(many.slice(0, 8)).toEqual([...AGENT_COLORS]);
  });

  it('builds crew members from the templates: name, role, permissions, model, colour, character', () => {
    const rows = crewRowsFor(templates, 'web').filter((r) => r.selected);
    const members = crewMembers(rows, templates, assignColors(3, []), ['pug', null, 'maya']);
    expect(members.map((m) => [m.name, m.role, m.permissionProfile, m.characterId])).toEqual([
      ['Nova', 'Lead', 'ask', 'pug'],
      ['Forge', 'Builder', 'ask', null],
      ['Probe', 'Tester', 'ask', 'maya'],
    ]);
    expect(members[0]!.color).toBe(AGENT_COLORS[0]);
    // a blank name falls back to the template's
    const blank = crewMembers(
      [{ templateId: 'lead', selected: true, name: '  ' }],
      templates,
      ['#f28b82'],
      [],
    );
    expect(blank[0]!.name).toBe('Nova');
  });

  it('skips a row whose template is gone', () => {
    expect(
      crewMembers(
        [{ templateId: 'deleted', selected: true, name: 'x' }],
        templates,
        ['#f28b82'],
        [],
      ),
    ).toEqual([]);
  });

  it('describes a template in one line', () => {
    expect(crewMeta(templates.find((t) => t.id === 'reviewer')!)).toBe('Reviewer · Read-only');
  });
});

describe('characters for the crew', () => {
  const roster: RosterEntry[] = [
    { id: 'fumiriya', source: 'bundled', group: 'anime' },
    { id: 'shino', source: 'bundled', group: 'anime' },
    { id: 'maya', source: 'bundled', group: 'people' },
    { id: 'theo', source: 'bundled', group: 'people' },
    { id: 'pug', source: 'bundled', group: 'animals' },
    { id: 'miso', source: 'bundled', group: 'animals' },
    { id: 'shibu', source: 'bundled', group: 'anime', inRandomPool: false },
  ];
  const base = {
    roster,
    inUse: [] as string[],
    excluded: [],
    favorites: [],
    accepted: [],
    included: [],
    reserved: [],
  };

  it('takes the kind a template prefers, one character per member, nobody twice', () => {
    const picks = pickCrewCharacters({
      ...base,
      preferences: ['animals', 'animals', 'people', 'any'],
      random: () => 0,
    });
    expect(picks[0]).toBe('pug');
    expect(picks[1]).toBe('miso');
    expect(['maya', 'theo']).toContain(picks[2]);
    expect(new Set(picks).size).toBe(4);
  });

  it('never picks a character already in use while a free one of that kind exists', () => {
    const picks = pickCrewCharacters({
      ...base,
      inUse: ['pug'],
      preferences: ['animals'],
      random: () => 0,
    });
    expect(picks).toEqual(['miso']);
  });

  it('never draws a character the owner took out of the pool, or one out of the default pool', () => {
    const picks = pickCrewCharacters({
      ...base,
      excluded: ['fumiriya'],
      preferences: ['anime', 'anime', 'anime'],
      random: () => 0,
    });
    expect(picks.filter(Boolean)).not.toContain('fumiriya');
    expect(picks.filter(Boolean)).not.toContain('shibu');
  });

  it('falls back to the whole roster when the preferred kind has nobody', () => {
    const picks = pickCrewCharacters({
      ...base,
      roster: roster.filter((r) => r.group !== 'animals'),
      preferences: ['animals'],
      random: () => 0,
    });
    expect(picks[0]).not.toBeNull();
  });

  it('an empty roster gives the window’s usual draw (null)', () => {
    expect(pickCrewCharacters({ ...base, roster: [], preferences: ['any', 'people'] })).toEqual([
      null,
      null,
    ]);
  });
});

describe('notes, role notes and the CLAUDE.md block', () => {
  it('shows exactly the block that Create writes', () => {
    expect(claudeMdBlockFor('')).toBe('');
    const block = claudeMdBlockFor('- Use TypeScript\nAsk first');
    expect(block.startsWith(BLOCK_START)).toBe(true);
    expect(block).toBe(buildPinnedBlock(['Use TypeScript', 'Ask first']));
  });

  it('adds the crew’s role notes once, without repeating a line', () => {
    const rows = crewRowsFor(templates, 'web').filter((r) => r.selected);
    const roles = roleNotesText(rows, templates);
    expect(roles.split('\n')).toHaveLength(3);
    expect(roles).toMatch(/^Lead: /);
    const once = appendNoteLines('My note', roles);
    expect(once.startsWith('My note\nLead: ')).toBe(true);
    expect(appendNoteLines(once, roles)).toBe(once);
  });

  it('skips templates without instructions', () => {
    const none: AgentTemplate[] = [{ ...templates[0]!, instructions: '' }];
    expect(roleNotesText([{ templateId: none[0]!.id, selected: true, name: 'x' }], none)).toBe('');
  });
});

describe('the request', () => {
  const form: ProjectFormState = {
    name: '  Recipe box  ',
    startFrom: 'new',
    parentFolder: 'C:\\Projects',
    existingFolder: null,
    gitInit: true,
    template: 'web',
    engine: 'claude-cli',
    isolate: true,
    notesText: 'Use TypeScript',
    writeClaudeMd: true,
  };
  const crew = crewMembers(
    crewRowsFor(templates, 'web').filter((r) => r.selected),
    templates,
    assignColors(3, []),
    [],
  );

  it('carries the location for a new folder and the folder for an existing one, never both', () => {
    const fresh = projectInputFrom(form, crew);
    expect(fresh).toMatchObject({
      name: 'Recipe box',
      startFrom: 'new',
      parentFolder: 'C:\\Projects',
      gitInit: true,
    });
    expect(fresh.existingFolder).toBeUndefined();
    const existing = projectInputFrom(
      { ...form, startFrom: 'existing', existingFolder: 'C:\\old' },
      crew,
    );
    expect(existing.existingFolder).toBe('C:\\old');
    expect(existing.parentFolder).toBeUndefined();
  });

  it('confirms the CLAUDE.md block only when the owner left it on and there are notes', () => {
    const on = projectInputFrom(form, crew);
    expect(on.claudeMdBlockHash).toBe(fingerprintText(buildPinnedBlock(['Use TypeScript'])));
    expect(on.notes).toEqual(['Use TypeScript']);
    expect(
      projectInputFrom({ ...form, writeClaudeMd: false }, crew).claudeMdBlockHash,
    ).toBeUndefined();
    expect(projectInputFrom({ ...form, notesText: '  ' }, crew).claudeMdBlockHash).toBeUndefined();
  });

  it('only a Claude Code crew carries the own-branch choice', () => {
    expect(projectInputFrom(form, crew).isolate).toBe(true);
    expect(projectInputFrom({ ...form, engine: 'mock' }, crew).isolate).toBeUndefined();
  });
});
