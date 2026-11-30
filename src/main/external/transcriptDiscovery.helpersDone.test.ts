import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  HELPER_ENDED_QUIET_MS,
  HELPER_NO_LIFE_MS,
  helperTailState,
  isTerminalStatus,
  readLeadSignals,
  scanTranscripts,
} from './transcriptDiscovery';
import { encodeProjectDir } from './transcriptPath';

// Finished helpers.

const j = (o: unknown) => JSON.stringify(o);
const NOW = Date.UTC(2026, 10, 18, 12, 0, 0);
const MIN = 60_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

let config: string;
let root: string;
beforeEach(() => {
  config = mkdtempSync(join(tmpdir(), 'crew-helpers-done-'));
  root = join(config, 'projects');
  mkdirSync(root, { recursive: true });
});
afterEach(() => rmSync(config, { recursive: true, force: true }));

const textReply = (text: string) =>
  j({
    type: 'assistant',
    message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] },
  });
const promptLine = (text: string) => j({ type: 'user', message: { role: 'user', content: text } });

const leadAgent = (toolUseId: string, background = true) =>
  j({
    type: 'assistant',
    timestamp: ago(600 * MIN),
    message: {
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id: toolUseId,
          name: 'Agent',
          input: {
            description: 'Check the module',
            prompt: 'go',
            ...(background ? { run_in_background: true } : {}),
          },
        },
      ],
    },
  });
const launched = (toolUseId: string, agentId: string) =>
  j({
    type: 'user',
    timestamp: ago(599 * MIN),
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: [{ type: 'text', text: 'Async agent launched' }],
        },
      ],
    },
    toolUseResult: { isAsync: true, status: 'async_launched', agentId },
  });
const notice = (agentId: string, toolUseId: string, status: string) =>
  `<task-notification>\n<task-id>${agentId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<output-file>/x/${agentId}.output</output-file>\n<status>${status}</status>\n<summary>Agent finished</summary>\n</task-notification>`;
const asUser = (text: string, at: number) =>
  j({
    type: 'user',
    timestamp: ago(at),
    origin: { kind: 'task-notification', producer: 'session-task' },
    message: { role: 'user', content: text },
  });
const asAttachment = (text: string, at: number) =>
  j({
    type: 'attachment',
    timestamp: ago(at),
    attachment: { type: 'queued_command', prompt: text, commandMode: 'task-notification' },
  });
const asQueue = (text: string, at: number) =>
  j({ type: 'queue-operation', operation: 'enqueue', timestamp: ago(at), content: text });
const filler = (n: number) =>
  Array.from({ length: n }, (_, i) => [promptLine(`turn ${i}`), textReply(`reply ${i}`)]).flat();

function helper(
  dir: string,
  agentId: string,
  toolUseId: string,
  end: 'answer' | 'tool' | 'text',
  quietMs: number,
) {
  writeFileSync(
    join(dir, `agent-${agentId}.meta.json`),
    j({
      agentType: 'general-purpose',
      description: `Helper ${agentId}`,
      toolUseId,
      spawnDepth: 1,
      requestShape: 'background',
      model: 'sonnet',
    }),
  );
  const at = ago(quietMs);
  const side = (o: Record<string, unknown>) => j({ isSidechain: true, timestamp: at, ...o });
  const last =
    end === 'answer'
      ? side({
          type: 'assistant',
          message: {
            role: 'assistant',
            stop_reason: 'end_turn',
            content: [{ type: 'text', text: 'All done' }],
          },
        })
      : end === 'tool'
        ? side({
            type: 'assistant',
            message: {
              role: 'assistant',
              stop_reason: 'tool_use',
              content: [
                {
                  type: 'tool_use',
                  id: `t-${agentId}`,
                  name: 'Bash',
                  input: { command: 'sleep 9999' },
                },
              ],
            },
          })
        : side({
            type: 'user',
            message: {
              role: 'user',
              content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }],
            },
          });
  const metadata = side({ type: 'attachment', attachment: { type: 'x' } }); // trailing metadata is not life
  const file = join(dir, `agent-${agentId}.jsonl`);
  writeFileSync(
    file,
    [side({ type: 'user', message: { role: 'user', content: 'go' } }), last, metadata].join('\n') +
      '\n',
  );
  const t = new Date(NOW - quietMs);
  utimesSync(file, t, t);
  utimesSync(join(dir, `agent-${agentId}.meta.json`), t, t);
}

/** Write a lead transcript and its helpers' folder, scan, and return the lead's discovered session */
async function run(lead: string[], build: (dir: string) => void) {
  const cwd = 'C:\\proj\\app';
  const projectDir = join(root, encodeProjectDir(cwd));
  mkdirSync(projectDir, { recursive: true });
  const file = join(projectDir, 'lead.jsonl');
  const first = j({
    type: 'user',
    cwd,
    entrypoint: 'cli',
    sessionId: 'lead',
    message: { role: 'user', content: 'Start the work now' },
  });
  writeFileSync(file, [first, ...lead].join('\n') + '\n');
  const when = new Date(NOW - MIN);
  utimesSync(file, when, when);
  const dir = join(projectDir, 'lead', 'subagents');
  mkdirSync(dir, { recursive: true });
  build(dir);
  const found = await scanTranscripts({
    root,
    configDir: config,
    now: NOW,
    cap: 16,
    folders: null,
  });
  return found.find((s) => s.sessionId === 'lead')!;
}

describe('helpers that finished', () => {
  it('a background helper that completed by task notification is finished, even when the notice came many turns later', async () => {
    const session = await run(
      [
        leadAgent('tu-a'),
        launched('tu-a', 'aaa1'),
        ...filler(40),
        asUser(notice('aaa1', 'tu-a', 'completed'), 30 * MIN),
      ],
      // its own file ends mid-tool: only the notice says it is over
      (dir) => helper(dir, 'aaa1', 'tu-a', 'tool', 35 * MIN),
    );
    expect(session.subagents).toEqual([]);
  });

  it('a helper that failed or was killed by task notification is finished; every carrier of the notice counts', async () => {
    const session = await run(
      [
        leadAgent('tu-f'),
        launched('tu-f', 'bbb1'),
        leadAgent('tu-k'),
        launched('tu-k', 'bbb2'),
        leadAgent('tu-q'),
        launched('tu-q', 'bbb3'),
        ...filler(5),
        asAttachment(notice('bbb1', 'tu-f', 'failed'), 20 * MIN),
        asQueue(notice('bbb2', 'tu-k', 'killed'), 20 * MIN),
        asUser(notice('bbb3', 'tu-q', 'completed'), 20 * MIN),
      ],
      (dir) => {
        helper(dir, 'bbb1', 'tu-f', 'tool', 22 * MIN);
        helper(dir, 'bbb2', 'tu-k', 'tool', 22 * MIN);
        helper(dir, 'bbb3', 'tu-q', 'tool', 22 * MIN);
      },
    );
    expect(session.subagents).toEqual([]);
  });

  it('a helper that is still running stays: no notice, a tool call open, a non-terminal or another helper’s notice', async () => {
    const session = await run(
      [
        leadAgent('tu-r'),
        launched('tu-r', 'ccc1'),
        leadAgent('tu-s'),
        launched('tu-s', 'ccc2'),
        ...filler(3),
        asUser(notice('zzz9', 'tu-other', 'completed'), 5 * MIN),
        asUser(notice('ccc2', 'tu-s', 'running'), 5 * MIN),
      ],
      (dir) => {
        helper(dir, 'ccc1', 'tu-r', 'tool', 40 * MIN);
        helper(dir, 'ccc2', 'tu-s', 'text', 1 * MIN); // between steps, writing now
      },
    );
    expect(session.subagents.map((x) => x.id).sort()).toEqual(['tu-r', 'tu-s']);
  });

  it('a helper written to again after its notice was woken: it counts as running', async () => {
    const session = await run(
      [
        leadAgent('tu-w'),
        launched('tu-w', 'ddd1'),
        asUser(notice('ddd1', 'tu-w', 'completed'), 60 * MIN),
      ],
      (dir) => helper(dir, 'ddd1', 'tu-w', 'tool', 1 * MIN),
    );
    expect(session.subagents.map((x) => x.id)).toEqual(['tu-w']);
  });

  it('a stale helper with no notice falls back to done: quiet after its answer, or quiet mid-work with no tool open', async () => {
    const session = await run(
      [
        leadAgent('tu-1'),
        launched('tu-1', 'eee1'),
        leadAgent('tu-2'),
        launched('tu-2', 'eee2'),
        leadAgent('tu-3'),
        launched('tu-3', 'eee3'),
      ],
      (dir) => {
        helper(dir, 'eee1', 'tu-1', 'answer', HELPER_ENDED_QUIET_MS + MIN);
        helper(dir, 'eee2', 'tu-2', 'text', HELPER_NO_LIFE_MS + MIN);
        helper(dir, 'eee3', 'tu-3', 'answer', 30_000); // just answered: stays until it has been quiet a while
      },
    );
    expect(session.subagents.map((x) => x.id)).toEqual(['tu-3']);
  });

  it('helpers days old (Crew joined later) are not shown at all', async () => {
    const session = await run(
      [leadAgent('tu-d'), launched('tu-d', 'fff1'), ...filler(2)],
      (dir) => {
        helper(dir, 'fff1', 'tu-d', 'tool', 8 * 24 * 60 * MIN);
        helper(dir, 'fff2', 'tu-e', 'answer', 8 * 24 * 60 * MIN);
      },
    );
    expect(session.subagents).toEqual([]);
  });

  it('a helper whose file was touched recently but whose last real line is days old is not alive', async () => {
    const session = await run([leadAgent('tu-t'), launched('tu-t', 'iii1')], (dir) => {
      helper(dir, 'iii1', 'tu-t', 'answer', 8 * 24 * 60 * MIN); // lines stamped 8 days ago
      const t = new Date(NOW - MIN); // a later write added only metadata lines
      utimesSync(join(dir, 'agent-iii1.jsonl'), t, t);
      utimesSync(join(dir, 'agent-iii1.meta.json'), t, t);
    });
    expect(session.subagents).toEqual([]);
  });

  it('a foreground helper is finished when its real tool result came back; before that it is running', async () => {
    const session = await run(
      [
        leadAgent('tu-fg1', false),
        j({
          type: 'user',
          timestamp: ago(2 * MIN),
          message: {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: 'tu-fg1', content: 'report' }],
          },
          toolUseResult: { status: 'completed', agentId: 'ggg1' },
        }),
        leadAgent('tu-fg2', false),
      ],
      (dir) => {
        helper(dir, 'ggg1', 'tu-fg1', 'tool', 2 * MIN);
        helper(dir, 'ggg2', 'tu-fg2', 'tool', 1 * MIN);
      },
    );
    expect(session.subagents.map((x) => x.id)).toEqual(['tu-fg2']);
  });
});

describe('readLeadSignals and helperTailState', () => {
  it('a "launched" result alone never finishes a background helper', () => {
    const signals = readLeadSignals([leadAgent('tu-a'), launched('tu-a', 'hhh1')]);
    expect(signals.returned.size).toBe(0);
    expect(signals.notices.size).toBe(0);
  });

  it('reads notices by task id and tool call id, only terminal ones, from all three carriers', () => {
    const signals = readLeadSignals([
      asUser(notice('id1', 'tool1', 'completed'), 5 * MIN),
      asQueue(notice('id2', 'tool2', 'running'), 5 * MIN),
      asAttachment(notice('id3', 'tool3', 'killed'), 5 * MIN),
      '{"type":"assistant","message":{"content":"<task-id>x</task-id>"}}',
    ]);
    expect([...signals.notices.keys()].sort()).toEqual(['id1', 'id3', 'tool1', 'tool3']);
    expect(isTerminalStatus('Failed')).toBe(true);
    expect(isTerminalStatus('running')).toBe(false);
  });

  it('reads the end of a helper transcript, skipping metadata lines', () => {
    const tool = j({
      type: 'assistant',
      timestamp: ago(MIN),
      message: {
        role: 'assistant',
        content: [{ type: 'tool_use', id: 't', name: 'Bash', input: {} }],
      },
    });
    const junk = j({ type: 'attachment', timestamp: ago(0) });
    expect(helperTailState([tool, junk])).toEqual({ kind: 'tool', at: NOW - MIN });
    expect(helperTailState([textReply('x'), junk]).kind).toBe('ended');
    expect(helperTailState([junk]).kind).toBe('none');
  });
});

describe('an ended helper with a background command that never reports its end', () => {
  it('is waited on for a while, then counts as finished', async () => {
    const { HELPER_ENDED_MAX_WAIT_MS, helperIsFinished } = await import('./transcriptDiscovery');
    const now = 10_000_000_000;
    const ended = (quietMs: number) =>
      helperIsFinished({ kind: 'ended', at: now - quietMs }, now - quietMs, now, ['a1'], undefined);
    expect(ended(HELPER_ENDED_QUIET_MS - 1)).toBe('no');
    expect(ended(HELPER_ENDED_QUIET_MS + 1)).toBe('ask-commands');
    expect(ended(HELPER_ENDED_MAX_WAIT_MS - 1)).toBe('ask-commands');
    expect(ended(HELPER_ENDED_MAX_WAIT_MS)).toBe('yes');
  });
});
