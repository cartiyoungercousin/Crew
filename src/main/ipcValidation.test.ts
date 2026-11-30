import { describe, expect, it } from 'vitest';
import {
  isDecision,
  isId,
  parseAgentPatch,
  parseFolderPath,
  parseNewAgent,
  parseRemoveWorktree,
  parseSaveWorkflow,
  parseArmRequest,
  parseGateDecision,
  parseInstallTemplate,
  parseStartHandoff,
  parseWorkflowName,
} from './ipcValidation';

describe('isId / isDecision', () => {
  it('accepts sane values and rejects the rest', () => {
    expect(isId('abc')).toBe(true);
    expect(isId('')).toBe(false);
    expect(isId(5)).toBe(false);
    expect(isId('x'.repeat(201))).toBe(false);
    expect(isDecision('allow_once')).toBe(true);
    expect(isDecision('allow')).toBe(false);
  });
});

describe('parseAgentPatch', () => {
  it('accepts a rename: trimmed, 1..40 characters, no control characters', () => {
    expect(parseAgentPatch({ name: '  Scout  ' })).toEqual({ ok: true, patch: { name: 'Scout' } });
    expect(parseAgentPatch({ name: 'x'.repeat(40) })).toMatchObject({ ok: true });
    for (const bad of [
      '',
      '   ',
      'x'.repeat(41),
      'a\u0000b',
      'tab\there',
      'line\nbreak',
      5,
      null,
    ]) {
      expect(parseAgentPatch({ name: bad }), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
  });

  it('accepts a role of 0..60 characters (it may be cleared) and an hex accent colour', () => {
    expect(parseAgentPatch({ role: '  Writes docs ' })).toEqual({
      ok: true,
      patch: { role: 'Writes docs' },
    });
    expect(parseAgentPatch({ role: '' })).toEqual({ ok: true, patch: { role: '' } });
    expect(parseAgentPatch({ role: '   ' })).toEqual({ ok: true, patch: { role: '' } });
    expect(parseAgentPatch({ role: 'r'.repeat(60) })).toMatchObject({ ok: true });
    expect(parseAgentPatch({ role: 'r'.repeat(61) })).toMatchObject({ ok: false });
    expect(parseAgentPatch({ role: 'a\u0007' })).toMatchObject({ ok: false });
    expect(parseAgentPatch({ color: '#74B9E8' })).toEqual({
      ok: true,
      patch: { color: '#74b9e8' },
    });
    for (const bad of ['74b9e8', '#abc', '#12345g', 'blue', '', 7]) {
      expect(parseAgentPatch({ color: bad }), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
    expect(
      parseAgentPatch({ name: 'A', role: 'B', color: '#ffffff', voiceMuted: true }),
    ).toMatchObject({ ok: true });
  });

  it('accepts each known field', () => {
    expect(parseAgentPatch({ adapter: 'claude-cli' })).toEqual({
      ok: true,
      patch: { adapter: 'claude-cli' },
    });
    expect(parseAgentPatch({ model: 'haiku' })).toEqual({ ok: true, patch: { model: 'haiku' } });
    expect(parseAgentPatch({ model: null })).toEqual({ ok: true, patch: { model: null } });
    expect(parseAgentPatch({ voice: 'Microsoft Zira', voiceMuted: true })).toEqual({
      ok: true,
      patch: { voice: 'Microsoft Zira', voiceMuted: true },
    });
    expect(parseAgentPatch({ voice: null })).toEqual({ ok: true, patch: { voice: null } });
    expect(parseAgentPatch({ voice: '' })).toEqual({ ok: true, patch: { voice: null } });
    for (const bad of [
      { voice: 5 },
      { voice: 'a\nb' },
      { voice: 'x'.repeat(300) },
      { voiceMuted: 'yes' },
      { voiceMuted: null },
    ]) {
      expect(parseAgentPatch(bad), JSON.stringify(bad)).toMatchObject({ ok: false });
    }
    expect(parseAgentPatch({ permissionProfile: 'ask' })).toEqual({
      ok: true,
      patch: { permissionProfile: 'ask' },
    });
    expect(parseAgentPatch({ workspacePath: '  C:\\work  ' })).toEqual({
      ok: true,
      patch: { workspacePath: 'C:\\work' },
    });
    expect(parseAgentPatch({})).toEqual({ ok: true, patch: {} });
  });

  it.each([
    [null],
    [undefined],
    ['string'],
    [42],
    [[]],
    [{ adapter: 'openai' }],
    [{ adapter: null }],
    [{ model: '' }],
    [{ model: '-x' }],
    [{ model: 'a b' }],
    [{ model: 'x'.repeat(100) }],
    [{ model: undefined }],
    [{ permissionProfile: 'admin' }],
    [{ permissionProfile: null }],
    [{ workspacePath: '' }],
    [{ workspacePath: '   ' }],
    [{ workspacePath: null }],
    [{ workspacePath: 'a\u0000b' }],
    [{ workspacePath: 'x'.repeat(1001) }],
    [{ id: 'other' }],
    [{ nickname: 'Hacker' }],
    [{ adapter: 'mock', __proto__x: 1 }],
  ])('rejects %j', (value) => {
    expect(parseAgentPatch(value)).toMatchObject({ ok: false });
  });
});

describe('parseStartHandoff', () => {
  const ok = { fromAgentId: 'a', toAgentId: 'b', content: 'hello' };

  it('accepts a minimal and a full request', () => {
    expect(parseStartHandoff(ok)).toEqual({ ok: true, input: ok });
    const full = parseStartHandoff({
      ...ok,
      title: 'T',
      note: 'n',
      filePath: process.platform === 'win32' ? 'C:\\x\\y.txt' : '/x/y.txt',
    });
    expect(full.ok).toBe(true);
  });

  it('accepts an empty content only with a file', () => {
    expect(parseStartHandoff({ ...ok, content: '  ' })).toMatchObject({ ok: false });
    const file = process.platform === 'win32' ? 'C:\\x\\y.txt' : '/x/y.txt';
    expect(parseStartHandoff({ ...ok, content: '', filePath: file })).toMatchObject({ ok: true });
  });

  it('rejects junk, unknown keys, the same agent twice, big text and relative file paths', () => {
    for (const bad of [
      null,
      'x',
      [],
      { ...ok, extra: 1 },
      { ...ok, fromAgentId: 5 },
      { ...ok, toAgentId: '' },
      { ...ok, toAgentId: 'a' },
      { ...ok, content: 5 },
      { ...ok, content: 'x'.repeat(40_001) },
      { ...ok, title: 5 },
      { ...ok, note: 'x'.repeat(2_001) },
      { ...ok, filePath: 'relative/file.txt' },
      { ...ok, filePath: 5 },
      { ...ok, filePath: 'C:\\a\0b' },
    ]) {
      expect(parseStartHandoff(bad)).toMatchObject({ ok: false });
    }
  });
});

describe('parseSaveWorkflow / parseWorkflowName (v2)', () => {
  const agentStep = (agentId: string, instruction = '') => ({
    id: '',
    name: 'a',
    kind: 'agent',
    agent: { mode: 'fixed', agentId },
    instruction,
  });
  const ok = {
    name: ' Research then write ',
    steps: [agentStep('a1'), agentStep('a2', 'Polish: {previousResult}')],
  };

  it('accepts a workflow, trimming the name, with or without an id, with a trigger and a room', () => {
    const parsed = parseSaveWorkflow(ok);
    expect(parsed).toMatchObject({
      ok: true,
      input: {
        name: 'Research then write',
        trigger: { kind: 'manual' },
        workspacePath: '',
        templateId: null,
      },
    });
    expect(parsed.ok && parsed.input.steps.map((st) => st.name)).toEqual(['a', 'a_2']);
    expect(parseSaveWorkflow({ ...ok, id: 'w1' })).toMatchObject({ ok: true, input: { id: 'w1' } });
    expect(
      parseSaveWorkflow({
        ...ok,
        trigger: { kind: 'schedule', cron: '0 9 * * 1-5' },
        workspacePath: '/ws',
        templateId: 'x',
      }),
    ).toMatchObject({
      ok: true,
      input: {
        trigger: { kind: 'schedule', cron: '0 9 * * 1-5' },
        workspacePath: '/ws',
        templateId: 'x',
      },
    });
  });

  it('copies only known fields out of a step (nothing extra rides along)', () => {
    const parsed = parseSaveWorkflow({
      ...ok,
      steps: [{ ...agentStep('a1'), evil: 'x', agent: { mode: 'fixed', agentId: 'a1', evil: 1 } }],
    });
    expect(JSON.stringify(parsed)).not.toContain('evil');
  });

  it('rejects junk, unknown keys, bad names, no steps, too many steps, bad steps, bad triggers', () => {
    for (const bad of [
      null,
      'x',
      [],
      { ...ok, extra: 1 },
      { ...ok, name: '' },
      { ...ok, name: '   ' },
      { ...ok, name: 'x'.repeat(61) },
      { ...ok, name: 'a\nb' },
      { ...ok, name: 5 },
      { ...ok, steps: [] },
      { ...ok, steps: 'nope' },
      { ...ok, steps: Array.from({ length: 25 }, () => agentStep('a1')) },
      { ...ok, steps: [{ kind: 'mystery' }] },
      { ...ok, steps: [null] },
      { ...ok, trigger: { kind: 'schedule', cron: 'nonsense' } },
      { ...ok, trigger: 'tests' },
      { ...ok, workspacePath: 5 },
      { ...ok, workspacePath: 'x'.repeat(1001) },
      { ...ok, templateId: 5 },
      { ...ok, id: '' },
    ]) {
      expect(parseSaveWorkflow(bad), JSON.stringify(bad).slice(0, 60)).toMatchObject({ ok: false });
    }
  });

  it('checks a rename', () => {
    expect(parseWorkflowName(' New ')).toEqual({ ok: true, name: 'New' });
    expect(parseWorkflowName('')).toMatchObject({ ok: false });
    expect(parseWorkflowName(7)).toMatchObject({ ok: false });
  });
});

describe('arming and gate parsers', () => {
  it('parseArmRequest takes budgets and quiet hours and nothing else', () => {
    expect(
      parseArmRequest({ workflowId: 'w', perRunBudget: 2, perDayBudget: 4, quiet: null }),
    ).toEqual({
      ok: true,
      request: { workflowId: 'w', perRunBudget: 2, perDayBudget: 4, quiet: null },
    });
    expect(
      parseArmRequest({
        workflowId: 'w',
        perRunBudget: 2,
        perDayBudget: 4,
        quiet: { start: 22, end: 7 },
      }),
    ).toMatchObject({
      ok: true,
      request: { quiet: { start: 22, end: 7 } },
    });
    for (const bad of [
      null,
      [],
      { workflowId: '', perRunBudget: 1, perDayBudget: 1 },
      { workflowId: 'w', perRunBudget: '1', perDayBudget: 1 },
      { workflowId: 'w', perRunBudget: 1 },
      { workflowId: 'w', perRunBudget: 1, perDayBudget: 1, grantId: 'g' },
      { workflowId: 'w', perRunBudget: 1, perDayBudget: 1, quiet: { start: 'a', end: 1 } },
    ]) {
      expect(parseArmRequest(bad)).toMatchObject({ ok: false });
    }
  });

  it('parseGateDecision accepts the seven decisions, a note and a pick', () => {
    expect(parseGateDecision({ kind: 'approve' })).toEqual({
      ok: true,
      decision: { kind: 'approve' },
    });
    expect(parseGateDecision({ kind: 'send_back', note: 'rename x' })).toEqual({
      ok: true,
      decision: { kind: 'send_back', note: 'rename x' },
    });
    expect(parseGateDecision({ kind: 'pick', agentId: 'a1' })).toEqual({
      ok: true,
      decision: { kind: 'pick', agentId: 'a1' },
    });
    for (const bad of [
      null,
      'approve',
      { kind: 'nuke' },
      { kind: 'pick' },
      { kind: 'approve', note: 5 },
      { kind: 'approve', note: 'x'.repeat(4001) },
      { kind: 'pick', agentId: '' },
    ]) {
      expect(parseGateDecision(bad)).toMatchObject({ ok: false });
    }
  });

  it('parseInstallTemplate checks the template id, the role map and the room', () => {
    expect(parseInstallTemplate('bake-off', { a: ['x'] }, '/ws')).toEqual({
      ok: true,
      templateId: 'bake-off',
      assignments: { a: ['x'] },
      workspacePath: '/ws',
    });
    const bads: [unknown, unknown, unknown][] = [
      [5, {}, ''],
      ['t', null, ''],
      ['t', { a: 'x' }, ''],
      ['t', { a: [5] }, ''],
      ['t', { a: Array.from({ length: 13 }, () => 'x') }, ''],
      ['t', {}, 5],
    ];
    for (const [id, assignments, ws] of bads) {
      expect(parseInstallTemplate(id, assignments, ws)).toMatchObject({ ok: false });
    }
  });
});

describe('parseNewAgent: isolate', () => {
  const form = {
    name: 'Mika',
    role: 'Builder',
    color: '#2fbf71',
    voice: null,
    adapter: 'claude-cli',
    model: null,
    permissionProfile: 'ask',
    workspacePath: '/work/app',
  };
  it('accepts a boolean (and leaves it unset otherwise)', () => {
    expect(parseNewAgent(form)).toMatchObject({ ok: true });
    expect(parseNewAgent(form)).not.toHaveProperty('input.isolate');
    expect(parseNewAgent({ ...form, isolate: false })).toMatchObject({
      ok: true,
      input: { isolate: false },
    });
    expect(parseNewAgent({ ...form, isolate: true })).toMatchObject({ input: { isolate: true } });
    expect(parseNewAgent({ ...form, isolate: null })).not.toHaveProperty('input.isolate');
  });
  it('rejects anything else', () => {
    expect(parseNewAgent({ ...form, isolate: 'yes' })).toMatchObject({ ok: false });
    expect(parseNewAgent({ ...form, isolate: 1 })).toMatchObject({ ok: false });
  });
});

describe('parseFolderPath / parseRemoveWorktree', () => {
  const abs = process.platform === 'win32' ? 'C:\\Work\\app.crew\\mika' : '/work/app.crew/mika';
  it('accepts an absolute folder and rejects everything else', () => {
    expect(parseFolderPath(abs)).toBe(abs);
    expect(parseFolderPath(`  ${abs}  `)).toBe(abs);
    expect(parseFolderPath('relative/dir')).toBeNull();
    expect(parseFolderPath('')).toBeNull();
    expect(parseFolderPath(5)).toBeNull();
    expect(parseFolderPath(`${abs}\0x`)).toBeNull();
    expect(parseFolderPath(abs + 'x'.repeat(1000))).toBeNull();
  });
  it('takes a path plus two optional boolean flags, nothing else', () => {
    expect(parseRemoveWorktree({ path: abs })).toEqual({ ok: true, request: { path: abs } });
    expect(parseRemoveWorktree({ path: abs, force: true, deleteBranch: false })).toEqual({
      ok: true,
      request: { path: abs, force: true, deleteBranch: false },
    });
    expect(parseRemoveWorktree({ path: abs, force: 'yes' })).toMatchObject({ ok: false });
    expect(parseRemoveWorktree({ path: abs, confirmToken: {} })).toMatchObject({ ok: false });
    expect(parseRemoveWorktree({ path: 'rel' })).toMatchObject({ ok: false });
    expect(parseRemoveWorktree(null)).toMatchObject({ ok: false });
    expect(parseRemoveWorktree([abs])).toMatchObject({ ok: false });
  });
});
