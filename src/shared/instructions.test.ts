import { describe, expect, it } from 'vitest';
import { createAgentState, reduceAgent } from './agentReducer';
import type { AgentConfig } from './agent';
import type { AgentEvent } from './events';
import {
  MAX_INSTRUCTION_FILES,
  instructionFileName,
  corkboardTag,
  instructionsBadgeText,
  parseInstructionsLoaded,
  withInstructionsRead,
} from './instructions';
import { TimelineLog } from './timeline';

describe('parseInstructionsLoaded', () => {
  it('reads the CLI hook input', () => {
    expect(
      parseInstructionsLoaded({
        hook_event_name: 'InstructionsLoaded',
        file_path: 'C:\\proj\\CLAUDE.md',
        memory_type: 'Project',
        load_reason: 'session_start',
        globs: ['*.ts'],
      }),
    ).toEqual({ path: 'C:\\proj\\CLAUDE.md', memory: 'Project', reason: 'session_start' });
  });

  it('refuses anything that is not an InstructionsLoaded input with a path', () => {
    expect(parseInstructionsLoaded(null)).toBeNull();
    expect(parseInstructionsLoaded([])).toBeNull();
    expect(parseInstructionsLoaded({ file_path: '' })).toBeNull();
    expect(parseInstructionsLoaded({ hook_event_name: 'PreToolUse', file_path: 'x' })).toBeNull();
    expect(parseInstructionsLoaded({ memory_type: 'User' })).toBeNull();
  });

  it('cuts long or odd values and drops control characters', () => {
    const read = parseInstructionsLoaded({
      file_path: `a${String.fromCharCode(0)}b${'x'.repeat(2000)}`,
      memory_type: 'User'.repeat(20),
      load_reason: 5,
    })!;
    expect(read.path.length).toBeLessThanOrEqual(1000);
    expect(read.path).not.toContain(String.fromCharCode(0));
    expect(read.memory.length).toBeLessThanOrEqual(20);
    expect(read.reason).toBe('');
  });
});

describe('what an agent remembers', () => {
  const read = (path: string) => ({ path, memory: 'Project', reason: 'session_start' });

  it('names the file whatever the separators', () => {
    expect(instructionFileName('C:\\p\\sub\\CLAUDE.md')).toBe('CLAUDE.md');
    expect(instructionFileName('/p/CLAUDE.md')).toBe('CLAUDE.md');
  });

  it('collects the files of a turn once each, and a new turn starts a new list', () => {
    let state = withInstructionsRead(undefined, 't1', 10, read('/p/CLAUDE.md'));
    state = withInstructionsRead(state, 't1', 11, read('/p/CLAUDE.md'));
    state = withInstructionsRead(state, 't1', 12, read('/p/src/CLAUDE.md'));
    expect(state.files.map((f) => f.path)).toEqual(['/p/CLAUDE.md', '/p/src/CLAUDE.md']);
    state = withInstructionsRead(state, 't2', 20, read('/p/CLAUDE.md'));
    expect(state).toMatchObject({ turnId: 't2', files: [{ path: '/p/CLAUDE.md' }] });
  });

  it('is capped', () => {
    let state = withInstructionsRead(undefined, 't', 1, read('/0'));
    for (let i = 1; i < 30; i++) state = withInstructionsRead(state, 't', 1, read(`/${i}`));
    expect(state.files).toHaveLength(MAX_INSTRUCTION_FILES);
  });

  it('words the badge', () => {
    expect(instructionsBadgeText([])).toBe('');
    expect(instructionsBadgeText([read('/p/CLAUDE.md')])).toBe('Read CLAUDE.md');
    expect(instructionsBadgeText([read('/p/CLAUDE.md'), read('/q/CLAUDE.md')])).toBe(
      'Read CLAUDE.md and 1 more',
    );
  });
});

describe('the event in the reducer and the timeline', () => {
  const config: AgentConfig = {
    id: 'a',
    name: 'Scout',
    role: 'r',
    color: '#fff',
    voice: null,
    voiceMuted: false,
    workspacePath: '/p',
    model: null,
    adapter: 'mock',
    permissionProfile: 'ask',
  };
  const event = (extra: { parentId?: string } = {}): AgentEvent =>
    ({
      seq: 1,
      agentId: 'a',
      turnId: 't1',
      ts: 5000,
      type: 'instructions_loaded',
      payload: { path: '/p/CLAUDE.md', memory: 'Project', reason: 'session_start' },
      ...extra,
    }) as AgentEvent;

  it('is folded into the agent state, and a subagent read is not', () => {
    const state = reduceAgent(createAgentState(config, [], 0), event());
    expect(state.instructions?.files.map((f) => f.path)).toEqual(['/p/CLAUDE.md']);
    const same = reduceAgent(state, event({ parentId: 'sub' }));
    expect(same.instructions).toEqual(state.instructions);
  });

  it('gets a timeline line', () => {
    const log = new TimelineLog();
    expect(log.push(event())).toMatchObject({
      kind: 'instructions',
      text: 'Read CLAUDE.md (project instructions)',
    });
  });
});

describe('the corkboard tag', () => {
  const agent = (name: string, ts: number | null, files = ['/p/CLAUDE.md']) => ({
    config: { name },
    ...(ts === null
      ? {}
      : {
          instructions: {
            turnId: 't',
            ts,
            files: files.map((path) => ({ path, memory: 'Project', reason: 'session_start' })),
          },
        }),
  });

  it('is null when nobody read anything, or only long ago', () => {
    expect(corkboardTag([], 1000)).toBeNull();
    expect(corkboardTag([agent('Scout', null)], 1000)).toBeNull();
    expect(corkboardTag([agent('Scout', 1000)], 1000 + 61 * 60_000)).toBeNull();
  });

  it('names the agent that read most recently, and counts the others', () => {
    expect(corkboardTag([agent('Scout', 1000)], 2000)).toBe('Scout read CLAUDE.md');
    expect(corkboardTag([agent('Scout', 1000), agent('Mika', 1500)], 2000)).toBe(
      'Mika and 1 more read CLAUDE.md',
    );
  });
});
