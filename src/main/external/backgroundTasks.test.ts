import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BACKGROUND_MAX_AGE_MS,
  MAX_SCANS,
  completionsIn,
  hasCachedScan,
  newBackgroundScan,
  pushBackgroundLines,
  readBackgroundTasks,
  runningTasks,
} from './backgroundTasks';

// Shapes copied from a real desktop-app transcript (keys only, invented content).
const j = (o: unknown) => JSON.stringify(o);
const T0 = Date.parse('2026-11-23T09:10:00.000Z');
const stamp = (ms: number) => new Date(T0 + ms).toISOString();

const startBash = (id: string, description: string, ms = 0, background = true) =>
  j({
    type: 'assistant',
    timestamp: stamp(ms),
    message: {
      role: 'assistant',
      stop_reason: 'tool_use',
      content: [
        {
          type: 'tool_use',
          id,
          name: 'Bash',
          input: { command: 'sleep 5 && echo hi', description, run_in_background: background },
        },
      ],
    },
  });
const started = (id: string, taskId: string, ms = 1000) =>
  j({
    type: 'user',
    timestamp: stamp(ms),
    message: {
      role: 'user',
      content: [
        {
          tool_use_id: id,
          type: 'tool_result',
          content: `Command running in background with ID: ${taskId}. Output is being written to: X. You will be notified when it completes.`,
          is_error: false,
        },
      ],
    },
  });
const notification = (taskId: string, toolUseId: string, status = 'completed') =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<tool-use-id>${toolUseId}</tool-use-id>\n<status>${status}</status>\n<summary>Background command "x" completed (exit code 0)</summary>\n</task-notification>`;
const monitorEvent = (taskId: string) =>
  `<task-notification>\n<task-id>${taskId}</task-id>\n<summary>Monitor event: "files"</summary>\n<event>changed: a.py</event>\n</task-notification>`;

describe('background shell commands from the transcript', () => {
  it('a command started with run_in_background is running until its notification arrives', () => {
    const scan = newBackgroundScan();
    pushBackgroundLines(scan, [
      startBash('tu1', 'Bisect Theorem 6.4 by stage', 0),
      started('tu1', 'bfhy02trl'),
      startBash('tu2', 'Depth 2 on the 6 stuck strip', 5000),
      started('tu2', 'b22nofsem', 6000),
    ]);
    expect(runningTasks(scan, T0 + 10_000).map((t) => t.description)).toEqual([
      'Depth 2 on the 6 stuck strip',
      'Bisect Theorem 6.4 by stage',
    ]);
    expect(runningTasks(scan, T0 + 10_000)[1]).toMatchObject({
      taskId: 'bfhy02trl',
      startedAt: T0,
    });
    // completion arrives as a queue-operation line
    pushBackgroundLines(scan, [
      j({
        type: 'queue-operation',
        operation: 'enqueue',
        timestamp: stamp(9000),
        content: notification('bfhy02trl', 'tu1'),
      }),
    ]);
    expect(runningTasks(scan, T0 + 10_000).map((t) => t.id)).toEqual(['tu2']);
  });

  it('a completion in a user line, an attachment, or by task id alone finishes it', () => {
    const scan = newBackgroundScan();
    pushBackgroundLines(scan, [
      startBash('a', 'A'),
      started('a', 'ta'),
      startBash('b', 'B'),
      started('b', 'tb'),
      startBash('c', 'C'),
      started('c', 'tc'),
    ]);
    pushBackgroundLines(scan, [
      j({ type: 'user', message: { role: 'user', content: notification('ta', 'a', 'failed') } }),
      j({
        type: 'attachment',
        attachment: { type: 'queued_command', prompt: notification('tb', '', 'killed') },
      }),
      j({
        type: 'user',
        message: {
          role: 'user',
          content: [
            {
              type: 'text',
              text: notification('tc', 'c').replace('<tool-use-id>c</tool-use-id>', ''),
            },
          ],
        },
      }),
    ]);
    expect(runningTasks(scan, T0 + 5000)).toEqual([]);
  });

  it('a Monitor event (no status) is not a completion, and foreground commands are ignored', () => {
    const scan = newBackgroundScan();
    pushBackgroundLines(scan, [
      startBash('m', 'Watch files'),
      started('m', 'bxpw4e87c'),
      startBash('fg', 'Run now', 0, false),
    ]);
    pushBackgroundLines(scan, [
      j({ type: 'queue-operation', operation: 'enqueue', content: monitorEvent('bxpw4e87c') }),
    ]);
    expect(runningTasks(scan, T0 + 2000).map((t) => t.id)).toEqual(['m']);
    expect(completionsIn(monitorEvent('x'))).toEqual([]);
    expect(completionsIn(notification('x', 'y'))).toEqual([{ taskId: 'x', toolUseId: 'y' }]);
  });

  it('TaskStop / KillShell finish a command by its task id; a failed start is not shown', () => {
    const scan = newBackgroundScan();
    pushBackgroundLines(scan, [
      startBash('s', 'S'),
      started('s', 'ts'),
      startBash('e', 'E'),
      j({
        type: 'user',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'e', content: 'boom', is_error: true }],
        },
      }),
      j({
        type: 'assistant',
        message: {
          role: 'assistant',
          content: [{ type: 'tool_use', id: 'k', name: 'TaskStop', input: { task_id: 'ts' } }],
        },
      }),
    ]);
    expect(runningTasks(scan, T0 + 3000)).toEqual([]);
  });

  it('forgets a command older than a day, and sidechain lines never count', () => {
    const scan = newBackgroundScan();
    pushBackgroundLines(scan, [
      startBash('old', 'Old one', 0),
      started('old', 'to'),
      j({ ...JSON.parse(startBash('side', 'Sub')), isSidechain: true }),
    ]);
    expect(runningTasks(scan, T0 + BACKGROUND_MAX_AGE_MS + 1)).toEqual([]);
    expect(runningTasks(scan, T0 + 60_000).map((t) => t.id)).toEqual(['old']);
  });

  it('survives junk lines and a description-less command (the first command line is used)', () => {
    const scan = newBackgroundScan();
    pushBackgroundLines(scan, [
      'not json run_in_background',
      '{"run_in_background":',
      j({
        type: 'assistant',
        timestamp: stamp(0),
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'n',
              name: 'PowerShell',
              input: { command: '\nlake build --wfail', run_in_background: true },
            },
          ],
        },
      }),
    ]);
    expect(runningTasks(scan, T0 + 1)[0]?.description).toBe('lake build --wfail');
  });
});

describe('reading the file (read-only, incremental)', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'crew-bg-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the whole file once, then only what was appended; a partial last line waits', async () => {
    const file = join(dir, 'a.jsonl');
    writeFileSync(
      file,
      [
        j({ type: 'user', message: { content: 'hi' } }),
        startBash('t1', 'One'),
        started('t1', 'x1'),
      ].join('\n') + '\n',
    );
    expect((await readBackgroundTasks(file, T0 + 5000)).map((t) => t.description)).toEqual(['One']);
    const half = startBash('t2', 'Two', 2000);
    appendFileSync(file, half.slice(0, 40));
    expect((await readBackgroundTasks(file, T0 + 5000)).map((t) => t.description)).toEqual(['One']);
    appendFileSync(file, half.slice(40) + '\n' + started('t2', 'x2', 3000) + '\n');
    expect((await readBackgroundTasks(file, T0 + 5000)).map((t) => t.id)).toEqual(['t2', 't1']);
    appendFileSync(
      file,
      j({ type: 'user', message: { content: notification('x1', 't1') } }) + '\n',
    );
    expect((await readBackgroundTasks(file, T0 + 5000)).map((t) => t.id)).toEqual(['t2']);
  });

  it('a missing file is an empty list, never an error', async () => {
    expect(await readBackgroundTasks(join(dir, 'nope.jsonl'), T0)).toEqual([]);
  });

  it('keeps the scan of a file that is read again and again while many others come and go', async () => {
    const hot = join(dir, 'hot.jsonl');
    writeFileSync(hot, startBash('t1', 'One') + '\n');
    await readBackgroundTasks(hot, T0);
    for (let i = 0; i < MAX_SCANS + 10; i++) {
      const other = join(dir, `other-${i}.jsonl`);
      writeFileSync(other, '\n');
      await readBackgroundTasks(other, T0);
      await readBackgroundTasks(hot, T0); // the 3 s refresh keeps reading it
    }
    expect(hasCachedScan(hot)).toBe(true);
    expect(hasCachedScan(join(dir, 'other-0.jsonl'))).toBe(false);
  });
});
