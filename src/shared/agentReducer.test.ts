import { describe, expect, it } from 'vitest';
import type { AgentConfig, AgentState, ChatMessage } from './agent';
import type { AgentEvent, AgentEventPayloads, AgentEventType, TokenUsage } from './events';
import {
  MAX_LABEL_LENGTH,
  baseName,
  createAgentState,
  hostOf,
  newTokens,
  reduceAgent,
  truncate,
} from './agentReducer';

const config: AgentConfig = {
  id: 'a1',
  name: 'Scout',
  role: 'Researcher',
  color: '#4f8cff',
  voice: null,
  voiceMuted: false,
  workspacePath: '/ws/scout',
  model: null,
  adapter: 'mock',
  permissionProfile: 'read_only',
};

let seq = 0;
function ev<K extends AgentEventType>(
  type: K,
  payload: AgentEventPayloads[K],
  extra: { parentId?: string; turnId?: string } = {},
): AgentEvent {
  seq += 1;
  return {
    seq,
    agentId: 'a1',
    turnId: extra.turnId ?? 't1',
    ts: 1000 + seq,
    type,
    payload,
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
  } as AgentEvent;
}

/** recursively freeze so any accidental mutation throws (tests run in strict mode) */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

const run = (state: AgentState, ...events: AgentEvent[]) =>
  events.reduce((s, e) => reduceAgent(s, e), state);

const started = (text = 'Fix the bug') =>
  run(createAgentState(config), ev('turn_start', { userMessage: text }));

describe('helpers', () => {
  it('truncate collapses whitespace and adds an ellipsis', () => {
    expect(truncate('a   b\n c', 10)).toBe('a b c');
    expect(truncate('abcdefghij', 5)).toBe('abcd…');
  });
  it('baseName handles both separators and trailing slashes', () => {
    expect(baseName('src/app.ts')).toBe('app.ts');
    expect(baseName('C:\\proj\\src\\app.ts')).toBe('app.ts');
    expect(baseName('src/dir/')).toBe('dir');
    expect(baseName('app.ts')).toBe('app.ts');
  });
  it('hostOf parses URLs and bare domains but not queries', () => {
    expect(hostOf('https://example.com/a?b=1')).toBe('example.com');
    expect(hostOf('example.com/page')).toBe('example.com');
    expect(hostOf('VRM character animation')).toBeNull();
  });
});

describe('createAgentState', () => {
  it('starts idle with history', () => {
    const history: ChatMessage[] = [
      { id: '1', role: 'user', text: 'hi', ts: 1 },
      { id: '2', role: 'assistant', text: 'yo', ts: 2 },
    ];
    const s = createAgentState(config, history);
    expect(s.visual).toBe('idle');
    expect(s.busy).toBe(false);
    expect(s.messages).toEqual(history);
    expect(s.turnCount).toBe(1);
    expect(s.lastEventSeq).toBe(0);
    expect(createAgentState(config, history, 7).turnCount).toBe(7);
  });
});

describe('turn_start / thinking', () => {
  it('begins a turn', () => {
    const s = run(
      createAgentState(config),
      ev('turn_start', { userMessage: 'Fix the bug\nsecond line' }),
    );
    expect(s).toMatchObject({
      busy: true,
      currentTurnId: 't1',
      turnCount: 1,
      visual: 'thinking',
      label: 'Thinking…',
      taskTitle: 'Fix the bug',
    });
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0]).toMatchObject({ role: 'user', text: 'Fix the bug\nsecond line' });
  });

  it('titles a message with attached files by its words, or by the file names when there are none', () => {
    const words = run(
      createAgentState(config),
      ev('turn_start', { userMessage: 'Fix it\n\nAttached files:\n- a.png (1 KB)' }),
    );
    expect(words.taskTitle).toBe('Fix it');
    const onlyFiles = run(
      createAgentState(config),
      ev('turn_start', { userMessage: 'Attached files:\n- a.png (1 KB)\n- b.md (2 B)' }),
    );
    expect(onlyFiles.taskTitle).toBe('Files: a.png, b.md');
  });

  it('a replay shows its reply but is no turn: the turn count stays', () => {
    const replay = (e: AgentEvent): AgentEvent => ({ ...e, replay: true }) as AgentEvent;
    let s = createAgentState(config);
    s = run(
      s,
      replay(ev('turn_start', { userMessage: '' })),
      replay(ev('message_done', { text: 'the old reply' })),
      replay(ev('turn_end', { reason: 'done' })),
    );
    expect(s.turnCount).toBe(0);
    expect(s.messages.map((m) => m.text)).toEqual(['the old reply']);
    expect(s.busy).toBe(false);
  });

  it('truncates the task title to ~60 chars and clears file lists', () => {
    let s = started();
    s = run(s, ev('file_read', { path: 'a.ts' }), ev('file_write', { path: 'b.ts' }));
    expect(s.filesRead).toEqual(['a.ts']);
    s = run(
      s,
      ev('turn_end', { reason: 'done' }),
      ev('turn_start', { userMessage: 'x'.repeat(200) }, { turnId: 't2' }),
    );
    expect(s.taskTitle.length).toBeLessThanOrEqual(60);
    expect(s.taskTitle.endsWith('…')).toBe(true);
    expect(s.filesRead).toEqual([]);
    expect(s.filesWritten).toEqual([]);
    expect(s.turnCount).toBe(2);
  });

  it('skips leading blank lines for the title', () => {
    expect(started('\n\n  Hello there  \nmore').taskTitle).toBe('Hello there');
  });

  it('thinking resets to thinking', () => {
    const s = run(
      started(),
      ev('tool_start', { toolUseId: 'x', tool: 'Read', kind: 'read', target: 'a.ts' }),
      ev('thinking', {}),
    );
    expect(s).toMatchObject({ visual: 'thinking', label: 'Thinking…' });
  });
});

describe('tool_start mapping', () => {
  const cases: [AgentEventPayloads['tool_start'], string, string][] = [
    [
      { toolUseId: '1', tool: 'Read', kind: 'read', target: 'src/deep/README.md' },
      'reading',
      'Reading README.md',
    ],
    [
      { toolUseId: '1', tool: 'Edit', kind: 'edit', target: 'src\\app.ts' },
      'editing',
      'Editing app.ts',
    ],
    [
      { toolUseId: '1', tool: 'Bash', kind: 'command', target: 'npm test' },
      'running',
      'Running `npm test`',
    ],
    [
      { toolUseId: '1', tool: 'WebSearch', kind: 'web', target: 'vrm animation' },
      'web',
      'Searching the web',
    ],
    [{ toolUseId: '1', tool: 'WebSearch', kind: 'web' }, 'web', 'Searching the web'],
    [
      { toolUseId: '1', tool: 'WebFetch', kind: 'web', target: 'https://example.com/x' },
      'web',
      'Fetching example.com',
    ],
    [
      { toolUseId: '1', tool: 'Task', kind: 'subagent', target: 'Research VRM' },
      'subagent',
      'Delegating: Research VRM',
    ],
    [{ toolUseId: '1', tool: 'TodoWrite', kind: 'other' }, 'thinking', 'Planning the work'],
    [{ toolUseId: '1', tool: 'Skill', kind: 'other' }, 'thinking', 'Using Skill'],
    [{ toolUseId: '1', tool: 'Read', kind: 'read' }, 'reading', 'Reading files'],
  ];
  it.each(cases)('%j -> %s / %s', (payload, visual, label) => {
    const s = run(started(), ev('tool_start', payload));
    expect(s.visual).toBe(visual);
    expect(s.label).toBe(label);
  });

  it('truncates long commands and file names to the label limit', () => {
    const cmd = run(
      started(),
      ev('tool_start', {
        toolUseId: '1',
        tool: 'Bash',
        kind: 'command',
        target: 'npm run build -- --mode production --verbose --something-long',
      }),
    );
    expect(cmd.label.length).toBeLessThanOrEqual(MAX_LABEL_LENGTH);
    expect(cmd.label.startsWith('Running `npm run build')).toBe(true);
    expect(cmd.label.endsWith('…`')).toBe(true);

    const file = run(
      started(),
      ev('tool_start', {
        toolUseId: '1',
        tool: 'Edit',
        kind: 'edit',
        target: 'src/' + 'very-long-file-name-'.repeat(5) + '.ts',
      }),
    );
    expect(file.label.length).toBeLessThanOrEqual(MAX_LABEL_LENGTH);
    expect(file.label.endsWith('…')).toBe(true);
  });
});

describe('approvals', () => {
  const request = (target = 'src/app.ts', kind: 'edit' | 'command' | 'web' = 'edit', id = 'r1') =>
    ev('tool_request', {
      requestId: id,
      toolUseId: 'tu-' + id,
      tool: kind === 'edit' ? 'Edit' : kind === 'command' ? 'Bash' : 'WebFetch',
      kind,
      target,
      workspace: '/ws/scout',
      alwaysAllowKey: kind === 'edit' ? 'Edit' : null,
      ...(kind === 'command' ? { dangerReason: 'Deletes files' } : {}),
    });

  it('tool_request raises a hand and queues the approval', () => {
    const s = run(started(), request());
    expect(s.visual).toBe('needs_approval');
    expect(s.label).toBe('Edit app.ts?');
    expect(s.pendingApprovals).toEqual([
      {
        requestId: 'r1',
        toolUseId: 'tu-r1',
        tool: 'Edit',
        kind: 'edit',
        target: 'src/app.ts',
        workspace: '/ws/scout',
        alwaysAllowKey: 'Edit',
        ts: expect.any(Number),
      },
    ]);
  });

  it('carries the always-allow key and the danger reason to the card', () => {
    const s = run(started(), request('rm a.txt', 'command'));
    expect(s.pendingApprovals[0]).toMatchObject({
      alwaysAllowKey: null,
      dangerReason: 'Deletes files',
    });
  });

  it('a tool_start for a request that is still pending does not clear needs_approval', () => {
    const s = run(
      started(),
      request(),
      ev('tool_start', { toolUseId: 'tu-r1', tool: 'Edit', kind: 'edit', target: 'src/app.ts' }),
    );
    expect(s.visual).toBe('needs_approval');
    expect(s.pendingApprovals).toHaveLength(1);
    // once answered, the tool really starts
    const after = run(
      s,
      ev('approval_resolved', { requestId: 'r1', decision: 'allow_once' }),
      ev('tool_start', { toolUseId: 'tu-r1', tool: 'Edit', kind: 'edit', target: 'src/app.ts' }),
    );
    expect(after.visual).toBe('editing');
  });

  it('the hand stays up while a card waits, whatever else the agent does meanwhile', () => {
    const waiting = run(started(), request('https://example.com/a', 'web'));
    const others: [string, AgentEvent][] = [
      [
        'another tool starts',
        ev('tool_start', { toolUseId: 'q', tool: 'Read', kind: 'read', target: 'a.ts' }),
      ],
      ['it thinks', ev('thinking', {})],
      ['it writes', ev('message_delta', { text: 'hello' })],
      ['an error', ev('error', { message: 'something failed' })],
      ['a helper starts', ev('subagent_start', { subagentId: 'h', description: 'look around' })],
    ];
    for (const [what, event] of others) {
      const s = run(waiting, event);
      expect(s.visual, what).toBe('needs_approval');
      expect(s.label, what).toBe('Fetch example.com?');
      expect(s.pendingApprovals, what).toHaveLength(1);
    }
    // the other tool is still tracked, and the hand goes down only when the card is answered
    const s = run(
      waiting,
      ev('tool_start', { toolUseId: 'q', tool: 'Read', kind: 'read', target: 'a.ts' }),
    );
    expect(s.activeTool?.toolUseId).toBe('q');
    const answered = run(s, ev('approval_resolved', { requestId: 'r1', decision: 'allow_once' }));
    expect(answered.visual).not.toBe('needs_approval');
  });

  it('labels commands and web fetches', () => {
    expect(run(started(), request('npm test', 'command')).label).toBe('Run npm test?');
    expect(run(started(), request('https://example.com/a', 'web')).label).toBe(
      'Fetch example.com?',
    );
    expect(run(started(), request('best vrm tools', 'web')).label).toBe('Search the web?');
  });

  it('does not duplicate a request with the same id', () => {
    const s = run(started(), request(), request());
    expect(s.pendingApprovals).toHaveLength(1);
  });

  it('allow removes the approval and goes back to thinking', () => {
    const s = run(
      started(),
      request(),
      ev('approval_resolved', { requestId: 'r1', decision: 'allow_once' }),
    );
    expect(s.pendingApprovals).toEqual([]);
    expect(s).toMatchObject({ visual: 'thinking', label: 'Thinking…' });
    const always = run(
      started(),
      request(),
      ev('approval_resolved', { requestId: 'r1', decision: 'always_allow' }),
    );
    expect(always.visual).toBe('thinking');
  });

  it('deny shows blocked with the target', () => {
    const s = run(
      started(),
      request('git push', 'command'),
      ev('approval_resolved', { requestId: 'r1', decision: 'deny' }),
    );
    expect(s.pendingApprovals).toEqual([]);
    expect(s).toMatchObject({ visual: 'blocked', label: 'Blocked: git push' });
    const file = run(
      started(),
      request('src/app.ts'),
      ev('approval_resolved', { requestId: 'r1', decision: 'deny' }),
    );
    expect(file.label).toBe('Blocked: app.ts');
  });

  it('keeps the hand raised while other requests are pending', () => {
    const s = run(
      started(),
      request('src/a.ts', 'edit', 'r1'),
      request('npm test', 'command', 'r2'),
      ev('approval_resolved', { requestId: 'r1', decision: 'allow_once' }),
    );
    expect(s.pendingApprovals.map((p) => p.requestId)).toEqual(['r2']);
    expect(s.visual).toBe('needs_approval');
    expect(s.label).toBe('Run npm test?');
  });

  it('a stray resolution for an unknown request does not throw', () => {
    const s = run(started(), ev('approval_resolved', { requestId: 'nope', decision: 'deny' }));
    expect(s.visual).toBe('blocked');
    expect(s.label).toBe('Blocked');
  });
});

describe('files', () => {
  it('appends file_read / file_write without duplicates', () => {
    const s = run(
      started(),
      ev('file_read', { path: 'a.ts' }),
      ev('file_read', { path: 'a.ts' }),
      ev('file_read', { path: 'b.ts' }),
      ev('file_write', { path: 'c.ts' }),
      ev('file_write', { path: 'c.ts' }),
    );
    expect(s.filesRead).toEqual(['a.ts', 'b.ts']);
    expect(s.filesWritten).toEqual(['c.ts']);
  });

  it('tool_result changes nothing visible but records the seq', () => {
    const before = started();
    const after = reduceAgent(before, ev('tool_result', { toolUseId: 'x', ok: true }));
    expect(after.visual).toBe(before.visual);
    expect(after.label).toBe(before.label);
    expect(after.lastEventSeq).toBeGreaterThan(before.lastEventSeq);
  });
});

describe('subagents', () => {
  const spawn = (id = 's1', description = 'Research VRM licensing') =>
    ev('subagent_start', { subagentId: id, description });

  it('subagent_start adds info and sets the parent to subagent', () => {
    const s = run(started(), spawn());
    expect(s.visual).toBe('subagent');
    expect(s.label).toBe('Delegating: Research VRM licensing');
    expect(s.subagents).toMatchObject([
      { id: 's1', description: 'Research VRM licensing', visual: 'thinking', label: 'Thinking…' },
    ]);
  });

  it('events with parentId update only the subagent, never the parent', () => {
    const parentBefore = run(started(), spawn());
    const s = run(
      parentBefore,
      ev(
        'tool_start',
        { toolUseId: 'c1', tool: 'Read', kind: 'read', target: 'docs/licenses.md' },
        { parentId: 's1' },
      ),
    );
    expect(s.subagents[0]).toMatchObject({ visual: 'reading', label: 'Reading licenses.md' });
    expect(s.visual).toBe(parentBefore.visual);
    expect(s.label).toBe(parentBefore.label);

    const web = run(
      s,
      ev(
        'tool_start',
        { toolUseId: 'c2', tool: 'WebFetch', kind: 'web', target: 'https://vrm.dev/x' },
        { parentId: 's1' },
      ),
    );
    expect(web.subagents[0]).toMatchObject({ visual: 'web', label: 'Fetching vrm.dev' });
    expect(web.visual).toBe('subagent');

    const thinking = run(web, ev('thinking', {}, { parentId: 's1' }));
    expect(thinking.subagents[0]).toMatchObject({ visual: 'thinking' });
    expect(thinking.visual).toBe('subagent');

    const err = run(thinking, ev('error', { message: 'boom' }, { parentId: 's1' }));
    expect(err.subagents[0]?.visual).toBe('error');
    expect(err.visual).toBe('subagent');
  });

  it('only the targeted subagent changes when several exist', () => {
    const s = run(
      started(),
      spawn('s1', 'One'),
      spawn('s2', 'Two'),
      ev(
        'tool_start',
        { toolUseId: 'c', tool: 'Bash', kind: 'command', target: 'ls' },
        { parentId: 's2' },
      ),
    );
    expect(s.subagents.map((x) => x.visual)).toEqual(['thinking', 'running']);
  });

  it('ignores events from an unknown subagent', () => {
    const before = started();
    const s = reduceAgent(
      before,
      ev(
        'tool_start',
        { toolUseId: 'c', tool: 'Bash', kind: 'command', target: 'ls' },
        { parentId: 'ghost' },
      ),
    );
    expect(s.visual).toBe(before.visual);
    expect(s.label).toBe(before.label);
    expect(s.subagents).toEqual([]);
  });

  it('subagent message text does not enter the chat', () => {
    const s = run(
      started(),
      spawn(),
      ev('message_delta', { text: 'inner' }, { parentId: 's1' }),
      ev('message_done', { text: 'inner' }, { parentId: 's1' }),
    );
    expect(s.messages).toHaveLength(1);
    expect(s.subagents[0]?.label).toBe('Writing…');
  });

  it('subagent_end removes it and the parent returns to thinking', () => {
    const s = run(started(), spawn(), ev('subagent_end', { subagentId: 's1', ok: true }));
    expect(s.subagents).toEqual([]);
    expect(s).toMatchObject({ visual: 'thinking', label: 'Thinking…' });
  });

  it('parent stays in subagent while another one is still running', () => {
    const s = run(
      started(),
      spawn('s1', 'One'),
      spawn('s2', 'Two'),
      ev('subagent_end', { subagentId: 's1', ok: true }),
    );
    expect(s.visual).toBe('subagent');
    expect(s.label).toBe('Delegating: Two');
  });

  it('a subagent approval raises the parent hand, then settles after resolution', () => {
    const s = run(
      started(),
      spawn(),
      ev(
        'tool_request',
        {
          requestId: 'r9',
          toolUseId: 'u',
          tool: 'Bash',
          kind: 'command',
          target: 'rm x',
          workspace: '/w',
          alwaysAllowKey: null,
        },
        { parentId: 's1' },
      ),
    );
    expect(s.visual).toBe('needs_approval');
    expect(s.subagents[0]?.visual).toBe('needs_approval');
    const done = run(
      s,
      ev('approval_resolved', { requestId: 'r9', decision: 'deny' }, { parentId: 's1' }),
    );
    expect(done.subagents[0]?.visual).toBe('blocked');
    expect(done.visual).toBe('subagent');
  });

  it('does not add the same subagent twice', () => {
    expect(run(started(), spawn(), spawn()).subagents).toHaveLength(1);
  });
});

describe('streaming messages', () => {
  it('creates the assistant message on the first delta and appends after', () => {
    const s = run(
      started(),
      ev('message_delta', { text: 'Hel' }),
      ev('message_delta', { text: 'lo' }),
    );
    expect(s.messages).toHaveLength(2);
    expect(s.messages[1]).toMatchObject({ role: 'assistant', text: 'Hello', streaming: true });
    expect(s).toMatchObject({ visual: 'thinking', label: 'Writing reply…' });
  });

  it('message_done sets the final text and stops streaming', () => {
    const s = run(
      started(),
      ev('message_delta', { text: 'Hel' }),
      ev('message_done', { text: 'Hello world' }),
    );
    expect(s.messages[1]).toMatchObject({ text: 'Hello world', streaming: false });
  });

  it('message_done without deltas still adds a message; a later delta starts a new one', () => {
    let s = run(started(), ev('message_done', { text: 'All at once' }));
    expect(s.messages[1]).toMatchObject({ text: 'All at once', streaming: false });
    s = run(s, ev('message_delta', { text: 'Second' }));
    expect(s.messages).toHaveLength(3);
    expect(s.messages[2]).toMatchObject({ text: 'Second', streaming: true });
    expect(new Set(s.messages.map((m) => m.id)).size).toBe(3);
  });
});

describe('errors', () => {
  it('uses the message by default', () => {
    const s = run(started(), ev('error', { message: 'Something broke' }));
    expect(s).toMatchObject({ visual: 'error', label: 'Error: Something broke' });
  });
  it('mentions the file or command when known', () => {
    expect(run(started(), ev('error', { message: 'x', file: 'src/app.ts' })).label).toBe(
      'Hit an error in app.ts',
    );
    expect(run(started(), ev('error', { message: 'x', command: 'npm test' })).label).toBe(
      'Command failed: `npm test`',
    );
  });
  it('keeps long messages within the label limit', () => {
    const s = run(
      started(),
      ev('error', { message: 'This is an extremely long error message that goes on and on' }),
    );
    expect(s.label.length).toBeLessThanOrEqual(MAX_LABEL_LENGTH);
    expect(s.label.endsWith('…')).toBe(true);
  });
});

describe('turn_end', () => {
  const finish = (reason: AgentEventPayloads['turn_end']['reason'], usage?: TokenUsage) =>
    run(
      started(),
      ev('tool_request', {
        requestId: 'r',
        toolUseId: 'u',
        tool: 'Edit',
        kind: 'edit',
        target: 'a.ts',
        workspace: '/w',
        alwaysAllowKey: 'Edit',
      }),
      ev('subagent_start', { subagentId: 's', description: 'd' }),
      ev('message_delta', { text: 'partial' }),
      ev('turn_end', { reason, ...(usage ? { usage } : {}) }),
    );

  it.each([
    ['done', 'done', 'Done'],
    ['error', 'error', 'Error'],
    ['denied', 'blocked', 'Blocked'],
    ['stopped', 'idle', 'Stopped'],
  ] as const)('%s -> %s / %s', (reason, visual, label) => {
    const s = finish(reason);
    expect(s).toMatchObject({ visual, label, busy: false, currentTurnId: null });
    expect(s.pendingApprovals).toEqual([]);
    expect(s.subagents).toEqual([]);
    expect(s.messages.some((m) => m.streaming)).toBe(false);
  });

  it('accumulates token usage across turns', () => {
    let s = finish('done', { input: 100, cacheRead: 5000, cacheWrite: 300, output: 20 });
    expect(s.tokens).toEqual({ input: 100, cacheRead: 5000, cacheWrite: 300, output: 20 });
    s = run(
      s,
      ev('turn_start', { userMessage: 'again' }, { turnId: 't2' }),
      ev(
        'turn_end',
        {
          reason: 'done',
          usage: { input: 5, cacheRead: 10, cacheWrite: 2, output: 1 },
          contextWindow: 200_000,
        },
        { turnId: 't2' },
      ),
    );
    expect(s.tokens).toEqual({ input: 105, cacheRead: 5010, cacheWrite: 302, output: 21 });
    expect(s.contextWindow).toBe(200_000);
    expect(newTokens(s.tokens!)).toBe(407);
    expect(finish('done').tokens).toBeNull();
  });
});

describe('invariants', () => {
  it('always sets lastEventSeq to the event seq', () => {
    const e = ev('thinking', {});
    expect(reduceAgent(started(), e).lastEventSeq).toBe(e.seq);
  });

  it('never mutates its inputs (deep-frozen state and event)', () => {
    let state = deepFreeze(createAgentState(config));
    const events: AgentEvent[] = [
      ev('turn_start', { userMessage: 'go' }),
      ev('thinking', {}),
      ev('tool_request', {
        requestId: 'r',
        toolUseId: 'u',
        tool: 'Edit',
        kind: 'edit',
        target: 'a.ts',
        workspace: '/w',
        alwaysAllowKey: 'Edit',
      }),
      ev('approval_resolved', { requestId: 'r', decision: 'allow_once' }),
      ev('tool_start', { toolUseId: 'u', tool: 'Edit', kind: 'edit', target: 'a.ts' }),
      ev('file_read', { path: 'a.ts' }),
      ev('file_write', { path: 'a.ts' }),
      ev('tool_result', { toolUseId: 'u', ok: true }),
      ev('subagent_start', { subagentId: 's', description: 'd' }),
      ev(
        'tool_start',
        { toolUseId: 'c', tool: 'Read', kind: 'read', target: 'x' },
        { parentId: 's' },
      ),
      ev('subagent_end', { subagentId: 's', ok: true }),
      ev('message_delta', { text: 'hi' }),
      ev('message_done', { text: 'hi there' }),
      ev('error', { message: 'bad' }),
      ev('turn_end', {
        reason: 'error',
        usage: { input: 1, cacheRead: 0, cacheWrite: 0, output: 2 },
      }),
    ];
    for (const e of events) {
      deepFreeze(e);
      const next = reduceAgent(state, e);
      expect(next).not.toBe(state);
      state = deepFreeze(next);
    }
    expect(state.messages).toHaveLength(2);
  });
});

describe('activeTool (where the character should stand)', () => {
  const todo = (id = 'todo-1') =>
    ev('tool_start', { toolUseId: id, tool: 'TodoWrite', kind: 'other', target: '3 todos' });
  const done = (id = 'todo-1') => ev('tool_result', { toolUseId: id, ok: true });

  it('starts out null', () => {
    expect(createAgentState(config).activeTool).toBeNull();
    expect(started().activeTool).toBeNull();
  });

  it('tool_start sets it, with the tool name, kind and the id that pairs it with its result', () => {
    const s = run(started(), todo());
    expect(s.activeTool).toEqual({ toolUseId: 'todo-1', tool: 'TodoWrite', kind: 'other' });
    // the visual state is still "thinking": planning is TodoWrite + thinking, not a new state
    expect(s.visual).toBe('thinking');
    expect(s.label).toBe('Planning the work');
  });

  it('tool_result for the same toolUseId clears it', () => {
    expect(run(started(), todo(), done()).activeTool).toBeNull();
  });

  it('tool_result for a different tool leaves it alone', () => {
    const s = run(started(), todo('todo-1'), done('some-other-tool'));
    expect(s.activeTool?.toolUseId).toBe('todo-1');
  });

  it('a newer tool replaces the active one; the older one finishing does not clear the newer', () => {
    const s = run(
      started(),
      todo('a'),
      ev('tool_start', { toolUseId: 'b', tool: 'Read', kind: 'read', target: 'x.ts' }),
      done('a'),
    );
    expect(s.activeTool).toEqual({ toolUseId: 'b', tool: 'Read', kind: 'read' });
    expect(run(s, done('b')).activeTool).toBeNull();
  });

  it('turn_end clears it, whatever the reason', () => {
    for (const reason of ['done', 'error', 'denied', 'stopped'] as const) {
      expect(run(started(), todo(), ev('turn_end', { reason })).activeTool).toBeNull();
    }
  });

  it('turn_start clears a stale one', () => {
    const stale = { ...run(started(), todo()), busy: false };
    expect(run(stale, ev('turn_start', { userMessage: 'again' })).activeTool).toBeNull();
  });

  it('a denied approval clears it; an allowed one does not', () => {
    const asked = run(
      started(),
      todo('t1'),
      ev('tool_request', {
        requestId: 'r1',
        toolUseId: 'tu-r1',
        tool: 'Bash',
        kind: 'command',
        target: 'git push',
        workspace: '/ws/scout',
        alwaysAllowKey: null,
      }),
    );
    expect(asked.activeTool?.tool).toBe('TodoWrite');
    expect(
      run(asked, ev('approval_resolved', { requestId: 'r1', decision: 'allow_once' })).activeTool,
    ).not.toBeNull();
    expect(
      run(asked, ev('approval_resolved', { requestId: 'r1', decision: 'deny' })).activeTool,
    ).toBeNull();
  });

  it('a tool that is still waiting for approval is not active yet', () => {
    const waiting = run(
      started(),
      ev('tool_request', {
        requestId: 'r1',
        toolUseId: 'tu-1',
        tool: 'Bash',
        kind: 'command',
        target: 'npm test',
        workspace: '/ws/scout',
        alwaysAllowKey: 'Bash',
      }),
      ev('tool_start', { toolUseId: 'tu-1', tool: 'Bash', kind: 'command', target: 'npm test' }),
    );
    expect(waiting.activeTool).toBeNull();
  });

  it('tools inside a subagent never become (or clear) the agent own active tool', () => {
    const s = run(
      started(),
      ev('subagent_start', { subagentId: 's1', description: 'Research' }),
      ev(
        'tool_start',
        { toolUseId: 'c1', tool: 'TodoWrite', kind: 'other', target: 'x' },
        { parentId: 's1' },
      ),
    );
    expect(s.activeTool).toBeNull();
    const own = run(
      started(),
      todo('mine'),
      ev('subagent_start', { subagentId: 's1', description: 'd' }),
    );
    expect(
      run(own, ev('tool_result', { toolUseId: 'mine', ok: true }, { parentId: 's1' })).activeTool,
    ).not.toBeNull();
  });

  it('never mutates the previous state', () => {
    const before = deepFreeze(started());
    expect(() => run(before, todo(), done())).not.toThrow();
  });
});

describe('a request carries its detail', () => {
  const request = (extra: Record<string, unknown> = {}) =>
    ev('tool_request', {
      requestId: 'r1',
      toolUseId: 'u1',
      tool: 'Edit',
      kind: 'edit',
      target: 'a.ts',
      workspace: '/ws',
      alwaysAllowKey: 'Edit',
      ...extra,
    });

  it('keeps the detail on the pending approval', () => {
    const s = run(started(), request({ detail: 'Replace\none\n\nwith\ntwo' }));
    expect(s.pendingApprovals[0]!.detail).toBe('Replace\none\n\nwith\ntwo');
  });

  it('an older request without detail (or with an empty one) has none', () => {
    expect(run(started(), request()).pendingApprovals[0]).not.toHaveProperty('detail');
    expect(run(started(), request({ detail: '' })).pendingApprovals[0]).not.toHaveProperty(
      'detail',
    );
  });
});
