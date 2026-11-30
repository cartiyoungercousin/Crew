// What the Deliverables service keeps, fed with the agent events a real turn sends and an in-memory
// disk

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEvent, AgentEventPayloads } from '@shared/events';
import type { DeliverableItem, DeliverableList } from '@shared/deliverables/types';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { getDeliverable } from '../storage/deliverables';
import { DeliverableService, type AgentInfo, type RecentTurnFiles } from './DeliverableService';
import { MemFs } from './deliverablesTestKit';

const ROOT = '/work/app';
const REPLIES = '/data/deliverables/replies';

let db: Db;
let fs: MemFs;
let clock: number;
let service: DeliverableService;
let changes: DeliverableList[];
let fresh: DeliverableItem[][];
let agents: Map<string, AgentInfo>;
let chat: Map<string, { id: string; role: string; text: string }[]>;
let recent: RecentTurnFiles[];
let seq: number;

const MAYA: AgentInfo = {
  agentName: 'Maya',
  engine: 'claude-cli',
  roomId: 'room-1',
  workspacePath: ROOT,
  terminal: false,
};

function ev<K extends keyof AgentEventPayloads>(
  type: K,
  payload: AgentEventPayloads[K],
  options: { turnId?: string; agentId?: string; parentId?: string } = {},
): AgentEvent {
  seq += 1;
  return {
    seq,
    ts: clock,
    agentId: options.agentId ?? 'a1',
    turnId: options.turnId ?? 't1',
    ...(options.parentId !== undefined ? { parentId: options.parentId } : {}),
    type,
    payload,
  } as AgentEvent;
}

function build(): DeliverableService {
  return new DeliverableService({
    db,
    describe: (id) => agents.get(id) ?? null,
    roomName: (id) => (id === 'room-1' ? 'Billing' : null),
    roomFolder: (id) => (id === 'room-1' ? ROOT : null),
    roots: () => [ROOT],
    repliesDir: REPLIES,
    messagesOf: (id) => chat.get(id) ?? [],
    recentTurns: () => recent,
    onChanged: (list) => changes.push(list),
    onNew: (items) => fresh.push(items),
    fs,
    now: () => clock,
    platform: 'linux',
  });
}

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  fs = new MemFs();
  clock = 100_000;
  seq = 0;
  changes = [];
  fresh = [];
  agents = new Map([['a1', MAYA]]);
  chat = new Map();
  recent = [];
  service = build();
});
afterEach(() => db.close());

function turnWriting(path: string, tool = 'Write', prompt = 'write it down', turnId = 't1'): void {
  service.handleEvent(ev('turn_start', { userMessage: prompt }, { turnId }));
  service.handleEvent(
    ev('tool_start', { toolUseId: 'tu1', tool, kind: 'edit', target: path }, { turnId }),
  );
  service.handleEvent(ev('file_write', { path }, { turnId }));
  service.handleEvent(ev('tool_result', { toolUseId: 'tu1', ok: true }, { turnId }));
}
const end = (turnId = 't1', reason: 'done' | 'error' | 'stopped' = 'done') =>
  service.handleEvent(ev('turn_end', { reason }, { turnId }));

describe('a replay', () => {
  it('keeps nothing: a turn that only shows what a session last said made no file and no report', () => {
    fs.add(`${ROOT}/reports/old.md`, { text: '# Old\n\nSomething long.\n', birthtimeMs: 100_000 });
    const replay = (e: AgentEvent): AgentEvent => ({ ...e, replay: true }) as AgentEvent;
    service.handleEvent(replay(ev('turn_start', { userMessage: '' }, { turnId: 'r1' })));
    service.handleEvent(
      replay(
        ev('message_done', { text: '# A long report\n\n' + 'word '.repeat(300) }, { turnId: 'r1' }),
      ),
    );
    service.handleEvent(
      replay(ev('file_write', { path: `${ROOT}/reports/old.md` }, { turnId: 'r1' })),
    );
    service.handleEvent(replay(ev('turn_end', { reason: 'done' }, { turnId: 'r1' })));
    expect(service.list().items).toEqual([]);
    expect(fresh).toEqual([]);
  });
});

describe('files an agent wrote', () => {
  it('keeps a new report as soon as its tool reports back, with who, where, which turn and what it says', () => {
    fs.add(`${ROOT}/reports/q3-summary.md`, {
      text: '# Q3 summary\n\nRevenue grew.\n',
      birthtimeMs: 100_000,
    });
    turnWriting(`${ROOT}/reports/q3-summary.md`, 'Write', 'Summarize Q3 for the board');
    const list = service.list();
    expect(list.items).toHaveLength(1);
    const item = list.items[0]!;
    expect(item).toMatchObject({
      source: 'file',
      kind: 'report',
      viewer: 'markdown',
      title: 'Q3 summary',
      name: 'q3-summary.md',
      relPath: 'reports/q3-summary.md',
      path: `${ROOT}/reports/q3-summary.md`,
      agentId: 'a1',
      agentName: 'Maya',
      engine: 'claude-cli',
      roomId: 'room-1',
      project: 'Billing',
      turnId: 't1',
      prompt: 'Summarize Q3 for the board',
      reason: 'output-folder',
      unseen: true,
      pinned: false,
      hidden: false,
      missing: false,
    });
    expect(item.excerpt).toContain('Revenue grew.');
    expect(item.size).toBeGreaterThan(0);
    expect(list.unseen).toBe(1);
    // the notice goes out once, with this item; the list changed
    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.map((i) => i.id)).toEqual([item.id]);
    expect(changes.length).toBeGreaterThan(0);
  });

  it('does not wait for the end of the turn, and does not announce a rewrite as new', () => {
    fs.add(`${ROOT}/reports/a.md`, { text: '# A', birthtimeMs: 100_000 });
    turnWriting(`${ROOT}/reports/a.md`);
    expect(service.list().items).toHaveLength(1);
    clock += 5000;
    service.handleEvent(ev('tool_start', { toolUseId: 'tu2', tool: 'Edit', kind: 'edit' }));
    service.handleEvent(ev('file_write', { path: `${ROOT}/reports/a.md` }));
    service.handleEvent(ev('tool_result', { toolUseId: 'tu2', ok: true }));
    end();
    expect(service.list().items).toHaveLength(1);
    expect(fresh).toHaveLength(1); // only the first time
    expect(service.list().items[0]!.updatedAt).toBe(105_000);
  });

  it('shows an item as unseen again when it is rewritten after the owner looked', () => {
    fs.add(`${ROOT}/reports/a.md`, { text: '# A', birthtimeMs: 100_000 });
    turnWriting(`${ROOT}/reports/a.md`);
    const id = service.list().items[0]!.id;
    clock += 1000;
    service.setViewed(id, true);
    expect(service.list().items[0]).toMatchObject({ unseen: false, viewedAt: 101_000 });
    expect(service.list().unseen).toBe(0);
    clock += 1000;
    service.handleEvent(ev('turn_start', { userMessage: 'again' }, { turnId: 't2' }));
    service.handleEvent(ev('file_write', { path: `${ROOT}/reports/a.md` }, { turnId: 't2' }));
    service.handleEvent(ev('turn_end', { reason: 'done' }, { turnId: 't2' }));
    expect(service.list().items[0]).toMatchObject({ unseen: true, turnId: 't2' });
    expect(service.list().unseen).toBe(1);
  });

  it('resolves a relative path against the agent folder', () => {
    fs.add(`${ROOT}/output/chart.png`, { size: 5000 });
    turnWriting('output/chart.png');
    expect(service.list().items[0]).toMatchObject({
      kind: 'image',
      viewer: 'image',
      relPath: 'output/chart.png',
    });
  });

  it('does not keep a source edit, a README, or a file that never came to exist', () => {
    fs.add(`${ROOT}/src/index.ts`, { text: 'export {}' });
    fs.add(`${ROOT}/README.md`, { text: '# Readme', birthtimeMs: 100_000 });
    fs.add(`${ROOT}/src/notes.md`, { text: '# notes', birthtimeMs: 100_000 });
    service.handleEvent(ev('turn_start', { userMessage: 'refactor' }));
    for (const [i, path] of [
      `${ROOT}/src/index.ts`,
      `${ROOT}/README.md`,
      `${ROOT}/src/notes.md`,
      `${ROOT}/reports/never.md`,
    ].entries()) {
      service.handleEvent(ev('tool_start', { toolUseId: `x${i}`, tool: 'Edit', kind: 'edit' }));
      service.handleEvent(ev('file_write', { path }));
      service.handleEvent(ev('tool_result', { toolUseId: `x${i}`, ok: true }));
    }
    end();
    expect(service.list().items).toHaveLength(0);
    expect(fresh).toHaveLength(0);
  });

  it('does not keep an edit of an existing Markdown note, but keeps one it created', () => {
    fs.add(`${ROOT}/ideas.md`, { text: '# Ideas', birthtimeMs: 1 }); // existed long before the turn
    fs.add(`${ROOT}/plan-b.md`, { text: '# Plan B', birthtimeMs: 100_000 });
    service.handleEvent(ev('turn_start', { userMessage: 'work' }));
    for (const [i, [tool, path]] of [
      ['Edit', `${ROOT}/ideas.md`],
      ['Write', `${ROOT}/plan-b.md`],
    ].entries()) {
      service.handleEvent(ev('tool_start', { toolUseId: `x${i}`, tool: tool!, kind: 'edit' }));
      service.handleEvent(ev('file_write', { path: path! }));
      service.handleEvent(ev('tool_result', { toolUseId: `x${i}`, ok: true }));
    }
    end();
    expect(service.list().items.map((i) => i.name)).toEqual(['plan-b.md']);
  });

  it('ignores a write that failed, an empty file, and a file outside every project folder', () => {
    fs.add(`${ROOT}/reports/failed.md`, { text: '# x', birthtimeMs: 100_000 });
    fs.add(`${ROOT}/reports/empty.md`, { text: '', size: 0, birthtimeMs: 100_000 });
    fs.add('/elsewhere/reports/out.md', { text: '# x', birthtimeMs: 100_000 });
    service.handleEvent(ev('turn_start', { userMessage: 'work' }));
    service.handleEvent(ev('tool_start', { toolUseId: 'f', tool: 'Write', kind: 'edit' }));
    service.handleEvent(ev('file_write', { path: `${ROOT}/reports/failed.md` }));
    service.handleEvent(ev('tool_result', { toolUseId: 'f', ok: false, error: 'denied' }));
    service.handleEvent(ev('tool_start', { toolUseId: 'e', tool: 'Write', kind: 'edit' }));
    service.handleEvent(ev('file_write', { path: `${ROOT}/reports/empty.md` }));
    service.handleEvent(ev('tool_result', { toolUseId: 'e', ok: true }));
    service.handleEvent(ev('tool_start', { toolUseId: 'o', tool: 'Write', kind: 'edit' }));
    service.handleEvent(ev('file_write', { path: '/elsewhere/reports/out.md' }));
    service.handleEvent(ev('tool_result', { toolUseId: 'o', ok: true }));
    end();
    expect(service.list().items).toHaveLength(0);
  });

  it('picks up a write whose tool never reported back at the end of the turn', () => {
    fs.add(`${ROOT}/reports/late.md`, { text: '# Late', birthtimeMs: 100_000 });
    service.handleEvent(ev('turn_start', { userMessage: 'x' }));
    service.handleEvent(ev('file_write', { path: `${ROOT}/reports/late.md` }));
    expect(service.list().items).toHaveLength(0);
    end('t1', 'stopped');
    expect(service.list().items.map((i) => i.name)).toEqual(['late.md']);
  });

  it('picks up files a shell command made, noted by the folder watcher, at the end of the turn', () => {
    fs.add(`${ROOT}/plots/latency.png`, { size: 9000, birthtimeMs: 100_000 });
    fs.add(`${ROOT}/render.mp4`, { size: 99_000, birthtimeMs: 100_000 });
    fs.add(`${ROOT}/src/gen.ts`, { text: 'x' });
    service.handleEvent(ev('turn_start', { userMessage: 'plot the latency and render a clip' }));
    service.noteWatchedWrite('a1', `${ROOT}/plots/latency.png`);
    service.noteWatchedWrite('a1', `${ROOT}/render.mp4`);
    service.noteWatchedWrite('a1', `${ROOT}/src/gen.ts`);
    expect(service.list().items).toHaveLength(0);
    end();
    expect(
      service
        .list()
        .items.map((i) => [i.name, i.kind])
        .sort(),
    ).toEqual([
      ['latency.png', 'image'],
      ['render.mp4', 'video'],
    ]);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toHaveLength(2);
  });

  it('does not look at a file twice when both a tool and the watcher reported it', () => {
    fs.add(`${ROOT}/reports/both.md`, { text: '# Both', birthtimeMs: 100_000 });
    service.handleEvent(ev('turn_start', { userMessage: 'x' }));
    service.handleEvent(ev('tool_start', { toolUseId: 'b', tool: 'Write', kind: 'edit' }));
    service.handleEvent(ev('file_write', { path: `${ROOT}/reports/both.md` }));
    service.handleEvent(ev('tool_result', { toolUseId: 'b', ok: true }));
    const viewedAt = clock + 10;
    clock = viewedAt;
    service.setViewed(service.list().items[0]!.id, true);
    clock += 100;
    service.noteWatchedWrite('a1', `${ROOT}/reports/both.md`);
    end();
    expect(service.list().items[0]!.unseen).toBe(false);
  });

  it('notes a watched write only for an agent whose turn is running', () => {
    fs.add(`${ROOT}/a.png`, { size: 10, birthtimeMs: 100_000 });
    service.noteWatchedWrite('a1', `${ROOT}/a.png`); // no turn yet
    service.handleEvent(ev('turn_start', { userMessage: 'x' }));
    end();
    service.noteWatchedWrite('a1', `${ROOT}/a.png`); // the turn is over
    service.handleEvent(ev('turn_start', { userMessage: 'y' }, { turnId: 't2' }));
    end('t2');
    expect(service.list().items).toHaveLength(0);
  });

  it('survives an agent that is gone and events of a turn it never saw begin', () => {
    expect(() => {
      service.handleEvent(ev('file_write', { path: `${ROOT}/a.png` }, { turnId: 'ghost' }));
      service.handleEvent(ev('turn_end', { reason: 'done' }, { agentId: 'nobody', turnId: 'x' }));
    }).not.toThrow();
    agents.delete('a1');
    fs.add(`${ROOT}/reports/a.md`, { text: '# A', birthtimeMs: 100_000 });
    turnWriting(`${ROOT}/reports/a.md`);
    end();
    expect(service.list().items).toHaveLength(0);
  });

  it('keeps an item a stale agent made after the agent is gone, and shows the file gone as missing', () => {
    fs.add(`${ROOT}/reports/a.md`, { text: '# A', birthtimeMs: 100_000 });
    turnWriting(`${ROOT}/reports/a.md`);
    agents.delete('a1');
    expect(service.list().items[0]).toMatchObject({ agentName: 'Maya', missing: false });
    fs.remove(`${ROOT}/reports/a.md`);
    clock += 10_000;
    expect(service.list().items[0]).toMatchObject({ title: 'A', missing: true });
    expect(service.view(service.list().items[0]!.id)).toEqual({ ok: false, code: 'missing' });
  });

  it('keeps a file the owner marked even when an agent writes it again as a "source" edit', () => {
    fs.add(`${ROOT}/src/assets/logo.png`, { size: 2000 });
    const marked = service.markFile({ path: `${ROOT}/src/assets/logo.png` });
    expect(marked).toMatchObject({
      ok: true,
      item: { reason: 'owner', agentName: 'You', unseen: false },
    });
    clock += 1000;
    turnWriting(`${ROOT}/src/assets/logo.png`, 'Edit', 'tweak the logo');
    const items = service.list().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      agentName: 'Maya',
      reason: 'owner',
      turnId: 't1',
      unseen: true,
    });
  });
});

describe('replies', () => {
  const long = Array.from(
    { length: 30 },
    (_, i) => `Finding ${i + 1}: the settings screen reloads its form twice and drops the draft.`,
  ).join('\n');

  function replyTurn(
    prompt: string,
    reply: string,
    reason: 'done' | 'error' = 'done',
    turnId = 't1',
  ): void {
    service.handleEvent(ev('turn_start', { userMessage: prompt }, { turnId }));
    service.handleEvent(ev('message_done', { text: reply }, { turnId }));
    service.handleEvent(ev('turn_end', { reason }, { turnId }));
  }

  it('keeps a long final reply to a summary request as a Report, snapshotted as Markdown under Crew', () => {
    replyTurn(
      'Summarize the open problems in the settings screen',
      `# Settings problems\n\n${long}`,
    );
    const items = service.list().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      source: 'reply',
      kind: 'report',
      viewer: 'markdown',
      title: 'Settings problems',
      agentName: 'Maya',
      project: 'Billing',
      turnId: 't1',
      reason: 'reply',
      unseen: true,
    });
    expect(items[0]!.path.startsWith(REPLIES)).toBe(true);
    expect(fs.snapshots.get(items[0]!.path)).toContain('Finding 30');
    expect(fresh).toHaveLength(1);
    expect(service.view(items[0]!.id)).toMatchObject({ ok: true, mode: 'text' });
  });

  it('does not keep a long reply to a request that did not ask for a report, a short one, or a failed turn', () => {
    replyTurn('fix the failing test', long);
    replyTurn('Summarize the problems', 'Two problems. Both small.', 'done', 't2');
    replyTurn('Summarize the problems', long, 'error', 't3');
    expect(service.list().items).toHaveLength(0);
    expect(fs.snapshots.size).toBe(0);
  });

  it('judges the last top-level reply only, not a helper reply', () => {
    service.handleEvent(ev('turn_start', { userMessage: 'Review the module' }));
    service.handleEvent(ev('message_done', { text: long }, { parentId: 'helper-1' }));
    service.handleEvent(ev('message_done', { text: 'Done.' }));
    end();
    expect(service.list().items).toHaveLength(0);
  });

  it('keeps a reply that arrives after its turn ended (a terminal session transcript)', () => {
    service.handleEvent(ev('turn_start', { userMessage: 'Write a report on the outage' }));
    end();
    expect(service.list().items).toHaveLength(0);
    service.handleEvent(ev('message_done', { text: long }));
    expect(service.list().items).toHaveLength(1);
    // and the same reply again is not a second item
    service.handleEvent(ev('message_done', { text: long }));
    expect(service.list().items).toHaveLength(1);
    expect(fresh).toHaveLength(1);
  });

  it('saves a reply the owner picked, from the chat, as seen, and shows it again if it was hidden', () => {
    chat.set('a1', [
      { id: 't1:user', role: 'user', text: 'What do you think of the plan?' },
      { id: 't1:a5', role: 'assistant', text: `# My view\n\n${long}` },
      { id: 't1:a9', role: 'assistant', text: 'Anything else?' },
    ]);
    const saved = service.saveReply({ agentId: 'a1', messageId: 't1:a5' });
    expect(saved).toMatchObject({
      ok: true,
      item: {
        title: 'My view',
        kind: 'report',
        unseen: false,
        turnId: 't1',
        prompt: 'What do you think of the plan?',
      },
    });
    const id = saved.ok ? saved.item!.id : '';
    // saving the same reply again is the same item
    expect(service.saveReply({ agentId: 'a1', messageId: 't1:a5' })).toMatchObject({
      ok: true,
      item: { id },
    });
    expect(service.list().items).toHaveLength(1);
    service.setHidden(id, true);
    expect(service.list().items[0]!.hidden).toBe(true);
    expect(service.saveReply({ agentId: 'a1', messageId: 't1:a5' })).toMatchObject({
      ok: true,
      item: { hidden: false },
    });
    // no notice for the user's own click
    expect(fresh).toHaveLength(0);
  });

  it('saves the last reply of a turn when asked by the turn (the Run view)', () => {
    chat.set('a1', [
      { id: 't2:user', role: 'user', text: 'go' },
      { id: 't2:a3', role: 'assistant', text: 'Working on it.' },
      {
        id: 't2:a8',
        role: 'assistant',
        text: '# Final answer\n\nAll done, here is what I did and why.',
      },
    ]);
    expect(service.saveReply({ agentId: 'a1', turnId: 't2' })).toMatchObject({
      ok: true,
      item: { title: 'Final answer', turnId: 't2' },
    });
  });

  it('says plainly when the reply or the agent is gone', () => {
    expect(service.saveReply({ agentId: 'a1', messageId: 'nope' })).toMatchObject({ ok: false });
    expect(service.saveReply({ agentId: 'a1', turnId: 'nope' })).toMatchObject({ ok: false });
    expect(service.saveReply({ agentId: 'ghost', turnId: 't1' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('agent'),
    });
    chat.set('a1', [{ id: 't1:a1', role: 'assistant', text: '   ' }]);
    expect(service.saveReply({ agentId: 'a1', messageId: 't1:a1' })).toMatchObject({ ok: false });
    // a user message is never a reply
    chat.set('a1', [{ id: 't1:user', role: 'user', text: 'hello there' }]);
    expect(service.saveReply({ agentId: 'a1', messageId: 't1:user' })).toMatchObject({ ok: false });
  });

  it('removes a dropped reply snapshot with its row', () => {
    replyTurn('Summarize the problems', long);
    const path = service.list().items[0]!.path;
    expect(fs.snapshots.has(path)).toBe(true);
    db.run('UPDATE deliverables SET updated_at = 1');
    for (let i = 0; i < 2100; i++) {
      db.run(
        `INSERT INTO deliverables (id, source, kind, ext, title, name, path, root, rel_path, agent_id, agent_name, created_at, updated_at)
         VALUES (?, 'file', 'image', 'png', 'x', 'x.png', '/work/app/x.png', '/work/app', 'x.png', 'a', 'a', 5, ?)`,
        ['f' + i.toString(16).padStart(23, '0'), 1000 + i],
      );
    }
    service = build(); // trims at start
    expect(fs.snapshots.has(path)).toBe(false);
    expect(service.list().items.length).toBeLessThanOrEqual(2000);
  });
});

describe("the owner's marks", () => {
  beforeEach(() => {
    fs.add(`${ROOT}/reports/a.md`, { text: '# A', birthtimeMs: 100_000 });
    turnWriting(`${ROOT}/reports/a.md`);
  });

  it('pins, hides and views an item, and says when it is gone', () => {
    const id = service.list().items[0]!.id;
    expect(service.setPinned(id, true)).toEqual({ ok: true });
    expect(service.list().items[0]!.pinned).toBe(true);
    expect(service.setHidden(id, true)).toEqual({ ok: true });
    expect(service.list().items[0]).toMatchObject({ hidden: true, unseen: false });
    expect(service.list().unseen).toBe(0);
    expect(service.setViewed(id, true)).toEqual({ ok: true });
    expect(service.setViewed(id, false)).toEqual({ ok: true });
    expect(service.setPinned('f'.repeat(24), true)).toMatchObject({ ok: false });
    expect(service.setPinned('nope', true)).toMatchObject({ ok: false });
  });

  it('keeps a hidden item hidden when the agent writes it again', () => {
    const id = service.list().items[0]!.id;
    service.setHidden(id, true);
    turnWriting(`${ROOT}/reports/a.md`, 'Edit', 'again', 't2');
    expect(service.list().items[0]).toMatchObject({ hidden: true, turnId: 't2' });
  });

  it('marks a file inside a project folder, and refuses everything else with a reason', () => {
    fs.add(`${ROOT}/src/assets/logo.png`, { size: 100 });
    fs.add(`${ROOT}/src/index.ts`, { text: 'x' });
    fs.add('/elsewhere/a.png', { size: 100 });
    fs.add(`${ROOT}/.ssh/id.png`, { size: 100 });
    fs.add(`${ROOT}/empty.png`, { size: 0 });
    fs.add('/outside/real.png', { size: 100 }).link(`${ROOT}/link.png`, '/outside/real.png');
    expect(service.markFile({ path: `${ROOT}/src/assets/logo.png` })).toMatchObject({ ok: true });
    expect(service.markFile({ path: `${ROOT}/src/index.ts` })).toMatchObject({
      ok: false,
      error: expect.stringContaining('pictures'),
    });
    expect(service.markFile({ path: '/elsewhere/a.png' })).toMatchObject({
      ok: false,
      error: expect.stringContaining('project folders'),
    });
    expect(service.markFile({ path: `${ROOT}/.ssh/id.png` })).toMatchObject({ ok: false });
    expect(service.markFile({ path: `${ROOT}/nope.png` })).toMatchObject({
      ok: false,
      error: expect.stringContaining('not there'),
    });
    expect(service.markFile({ path: `${ROOT}/empty.png` })).toMatchObject({
      ok: false,
      error: expect.stringContaining('empty'),
    });
    expect(service.markFile({ path: `${ROOT}/link.png` })).toMatchObject({ ok: false });
    expect(service.markFile({ path: `${ROOT}/../elsewhere/a.png` })).toMatchObject({ ok: false });
    expect(service.markFile({ path: 'relative.png' })).toMatchObject({ ok: false });
  });

  it('marks a relative path against the agent folder and credits that agent', () => {
    fs.add(`${ROOT}/docs/spec.pdf`, { size: 100 });
    expect(service.markFile({ path: 'docs/spec.pdf', agentId: 'a1', turnId: 't7' })).toMatchObject({
      ok: true,
      item: { agentName: 'Maya', turnId: 't7', kind: 'document', reason: 'owner' },
    });
  });

  it('offers recent file changes that did not become deliverables, as candidates', () => {
    fs.add(`${ROOT}/src/assets/logo.png`, { size: 100 });
    fs.add(`${ROOT}/src/index.ts`, { text: 'x' });
    fs.add(`${ROOT}/docs/design.md`, { text: '# d', birthtimeMs: 1 });
    recent = [
      {
        agentId: 'a1',
        agentName: 'Maya',
        turnId: 't5',
        at: 99_000,
        files: [
          'src/assets/logo.png',
          'src/index.ts',
          'reports/a.md',
          'docs/design.md',
          'src/gone.png',
        ],
      },
    ];
    expect(service.candidates().map((c) => c.relPath)).toEqual([
      'src/assets/logo.png',
      'docs/design.md',
    ]);
  });
});

describe('reading an item', () => {
  it('gives text its text, a picture or a PDF its read-only address, and an Office file "external"', () => {
    fs.add(`${ROOT}/reports/a.md`, { text: '# A\nhello', birthtimeMs: 100_000 });
    fs.add(`${ROOT}/reports/chart.png`, { size: 4000 });
    fs.add(`${ROOT}/reports/paper.pdf`, { size: 4000 });
    fs.add(`${ROOT}/reports/memo.docx`, { size: 4000 });
    fs.add(`${ROOT}/reports/t.csv`, { text: 'a,b\n1,2' });
    service.handleEvent(ev('turn_start', { userMessage: 'x' }));
    for (const f of ['a.md', 'chart.png', 'paper.pdf', 'memo.docx', 't.csv'])
      service.handleEvent(ev('file_write', { path: `${ROOT}/reports/${f}` }));
    end();
    const byName = new Map(service.list().items.map((i) => [i.name, i]));
    expect(service.view(byName.get('a.md')!.id)).toMatchObject({
      ok: true,
      mode: 'text',
      text: '# A\nhello',
      truncated: false,
    });
    expect(service.view(byName.get('t.csv')!.id)).toMatchObject({ ok: true, mode: 'text' });
    const png = service.view(byName.get('chart.png')!.id);
    expect(png).toMatchObject({ ok: true, mode: 'url' });
    expect(png.ok && png.mode === 'url' ? png.url : '').toBe(
      `crew-deliverable://${byName.get('chart.png')!.id}/chart.png?v=1000`,
    );
    expect(service.view(byName.get('paper.pdf')!.id)).toMatchObject({ ok: true, mode: 'url' });
    expect(service.view(byName.get('memo.docx')!.id)).toMatchObject({ ok: true, mode: 'external' });
    expect(service.textOf(byName.get('a.md')!.id)).toBe('# A\nhello');
    expect(service.textOf(byName.get('chart.png')!.id)).toBeNull();
    expect(service.view('0'.repeat(24))).toEqual({ ok: false, code: 'unknown' });
    expect(service.view('not-an-id')).toEqual({ ok: false, code: 'unknown' });
  });

  it('refuses to read an item whose file now leads out of the project', () => {
    fs.add(`${ROOT}/reports/a.md`, { text: '# A', birthtimeMs: 100_000 });
    turnWriting(`${ROOT}/reports/a.md`);
    const id = service.list().items[0]!.id;
    fs.remove(`${ROOT}/reports/a.md`);
    fs.add('/outside/secret.md', { text: 'secret' }).link(
      `${ROOT}/reports/a.md`,
      '/outside/secret.md',
    );
    expect(service.view(id)).toEqual({ ok: false, code: 'blocked' });
    expect(service.textOf(id)).toBeNull();
    expect(service.servable(id)).toMatchObject({ ok: false, code: 'blocked' });
  });
});

describe('the first look back', () => {
  it('turns what the Run history shows agents wrote into seen deliverables, once, and only when the list is empty', () => {
    fs.add(`${ROOT}/reports/old.md`, { text: '# Old', birthtimeMs: 90_000, mtimeMs: 95_000 });
    fs.add(`${ROOT}/src/index.ts`, { text: 'x' });
    recent = [
      {
        agentId: 'a1',
        agentName: 'Maya',
        turnId: 't1',
        at: 90_000,
        files: ['reports/old.md', 'src/index.ts'],
      },
    ];
    expect(service.backfill()).toBe(1);
    expect(service.list().items).toHaveLength(1);
    expect(service.list().items[0]).toMatchObject({
      title: 'Old',
      unseen: false,
      agentName: 'Maya',
    });
    expect(service.list().unseen).toBe(0);
    expect(fresh).toHaveLength(0);
    expect(service.backfill()).toBe(0);
  });

  it('leaves turns older than two weeks alone', () => {
    fs.add(`${ROOT}/reports/old.md`, { text: '# Old', birthtimeMs: 1 });
    recent = [
      {
        agentId: 'a1',
        agentName: 'Maya',
        turnId: 't1',
        at: clock - 20 * 24 * 3600 * 1000,
        files: ['reports/old.md'],
      },
    ];
    expect(service.backfill()).toBe(0);
  });
});

describe('storage', () => {
  it('keeps a row after the run history forgets the turn: the row stands alone', () => {
    fs.add(`${ROOT}/reports/a.md`, { text: '# A', birthtimeMs: 100_000 });
    turnWriting(`${ROOT}/reports/a.md`);
    const row = getDeliverable(db, service.list().items[0]!.id)!;
    expect(row).toMatchObject({
      agentName: 'Maya',
      project: 'Billing',
      turnId: 't1',
      root: ROOT,
      relPath: 'reports/a.md',
    });
    // a new service on the same database (an app restart) still has it
    const again = build();
    expect(again.list().items.map((i) => i.title)).toEqual(['A']);
  });
});

describe('items saved with no room', () => {
  const report = Array.from(
    { length: 30 },
    (_, i) => `Finding ${i + 1}: the settings screen reloads its form twice and drops the draft.`,
  ).join('\n');
  function replyTurn(): void {
    service.handleEvent(
      ev('turn_start', { userMessage: 'Summarize the open problems in the settings screen' }),
    );
    service.handleEvent(ev('message_done', { text: `# Problems\n\n${report}` }));
    service.handleEvent(ev('turn_end', { reason: 'done' }));
  }

  it("takes the agent's room once the agent has one, and keeps it", () => {
    agents.set('a1', { ...MAYA, roomId: null });
    replyTurn();
    const id = service.list().items[0]!.id;
    expect(getDeliverable(db, id)?.roomId).toBeNull();
    agents.set('a1', MAYA);
    expect(service.list().items[0]!.roomId).toBe('room-1');
    agents.delete('a1');
    expect(getDeliverable(db, id)?.roomId).toBe('room-1');
    expect(service.list().items[0]!.roomId).toBe('room-1');
  });

  it('falls back to the room of the same name when the agent is gone, and otherwise stays unfiled', () => {
    agents.set('a1', { ...MAYA, roomId: null });
    replyTurn();
    agents.delete('a1');
    const first = service.list().items[0]!;
    expect(first.roomId).toBeNull();
    const rebuilt = (named: string | null) =>
      new DeliverableService({
        db,
        describe: () => null,
        roomName: () => null,
        roomFolder: () => null,
        roomOfFolder: () => null,
        roomNamed: (name) => (name === first.project ? named : null),
        roots: () => [ROOT],
        repliesDir: REPLIES,
        messagesOf: () => [],
        recentTurns: () => [],
        onChanged: () => undefined,
        onNew: () => undefined,
        fs,
        now: () => clock,
        platform: 'linux',
      });
    expect(rebuilt(null).list().items[0]!.roomId).toBeNull();
    expect(rebuilt('room-2').list().items[0]!.roomId).toBe('room-2');
    expect(getDeliverable(db, first.id)?.roomId).toBe('room-2');
  });
});
