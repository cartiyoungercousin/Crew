import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AgentState } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import { HANDOFF_ARRIVAL_FALLBACK_MS, type Handoff, type StartHandoffInput } from '@shared/handoff';
import type { SendMessageResult } from '@shared/ipc';
import { ManualScheduler } from '../agents/Scheduler';
import { mintTicket, spendTicket, type UserActionTicket } from '../agents/tickets';
import { FILE_MEMORY_MS, FileTracker, pathKey, resolveAgentPath } from './fileTracker';
import {
  FILE_DELIVERY_MIN_GAP_MS,
  HandoffEngine,
  QUEUE_START_DELAY_MS,
  RECENT_HANDOFF_MS,
  WATCH_DEBOUNCE_MS,
  isWatchable,
} from './HandoffEngine';
import { realFileOps, type FileInfo, type FileOps } from './handoffFs';

type Fake = { busy: boolean; refuse?: string | undefined; config: AgentState['config'] };

function agentConfig(id: string, name: string, role: string, color: string, workspace: string) {
  return {
    id,
    name,
    role,
    color,
    voice: null,
    voiceMuted: false,
    workspacePath: workspace,
    model: null,
    adapter: 'mock' as const,
    permissionProfile: 'ask' as const,
  };
}

interface Rig {
  clock: ManualScheduler;
  engine: HandoffEngine;
  agents: Map<string, Fake>;
  turns: { agentId: string; text: string; spent: boolean }[];
  changes: Handoff[][];
  fileOps: FileOps & {
    copies: { source: string; destDir: string }[];
    files: Map<string, FileInfo>;
  };
  watchers: { dir: string; fire: (rel: string) => void; closed: boolean }[];
  now: { t: number };
  turnEnd(agentId: string): void;
  event(e: Partial<AgentEvent> & { type: AgentEvent['type']; agentId: string }): void;
  last(): Handoff;
}

function setup(platform: NodeJS.Platform = 'linux'): Rig {
  const clock = new ManualScheduler();
  const now = { t: 1_000_000 };
  const agents = new Map<string, Fake>();
  const sep = platform === 'win32' ? 'C:\\crew\\' : '/crew/ws/';
  agents.set('a', {
    busy: false,
    config: agentConfig('a', 'Scout', 'Researcher', '#4f8cff', `${sep}scout`),
  });
  agents.set('b', {
    busy: false,
    config: agentConfig('b', 'Writer', 'Editor', '#ef5350', `${sep}writer`),
  });
  agents.set('c', {
    busy: false,
    config: agentConfig('c', 'Coder', 'Dev', '#2fbf71', `${sep}coder`),
  });
  const turns: Rig['turns'] = [];
  const changes: Handoff[][] = [];
  const files = new Map<string, FileInfo>();
  const copies: { source: string; destDir: string }[] = [];
  const fileOps = {
    copies,
    files,
    stat: (path: string) => files.get(path) ?? null,
    copyUnique: (source: string, destDir: string) => {
      copies.push({ source, destDir });
      const name = source.split(/[\\/]/).pop() ?? 'file';
      return `${destDir}/${name}`;
    },
  };
  const watchers: Rig['watchers'] = [];
  const engine = new HandoffEngine({
    agents: {
      get: (id) => agents.get(id) as unknown as AgentState | undefined,
      startTurn: (id, text, ticket): SendMessageResult => {
        const spent = spendTicket(ticket);
        turns.push({ agentId: id, text, spent });
        if (!spent) return { ok: false, error: 'Refused' };
        const agent = agents.get(id);
        if (!agent || agent.busy) return { ok: false, error: 'busy' };
        if (agent.refuse) return { ok: false, error: agent.refuse };
        agent.busy = true;
        return { ok: true, turnId: `t${turns.length}` };
      },
    },
    scheduler: clock,
    fileOps,
    watch: (dir, onChange) => {
      const w = { dir, fire: onChange, closed: false };
      watchers.push(w);
      return { close: () => void (w.closed = true) };
    },
    onChanged: (list) => changes.push(list),
    now: () => now.t + clock.now,
    newId: (() => {
      let n = 0;
      return () => `h${++n}`;
    })(),
    platform,
  });
  const event: Rig['event'] = (e) => {
    engine.handleEvent({ seq: 1, turnId: 't', ts: 0, payload: {}, ...e } as unknown as AgentEvent);
  };
  return {
    clock,
    engine,
    agents,
    turns,
    changes,
    fileOps,
    watchers,
    now,
    event,
    turnEnd(agentId) {
      const agent = agents.get(agentId);
      if (agent) agent.busy = false;
      event({ type: 'turn_end', agentId, payload: { reason: 'done' } } as never);
    },
    last: () => changes.at(-1)!.at(-1)!,
  };
}

const input = (over: Partial<StartHandoffInput> = {}): StartHandoffInput => ({
  fromAgentId: 'a',
  toAgentId: 'b',
  content: 'Findings: the API is rate limited.',
  ...over,
});

let rig: Rig;
beforeEach(() => {
  rig = setup();
});

const startOwner = (over: Partial<StartHandoffInput> = {}) => {
  const ticket = mintTicket('test');
  const result = rig.engine.startOwnerHandoff(input(over), ticket);
  if (!result.ok) throw new Error(result.error);
  return { handoff: result.handoff, ticket };
};

describe('owner handoff', () => {
  it('creates a carrying handoff and starts NOTHING until the folder arrives', () => {
    const { handoff } = startOwner();
    expect(handoff).toMatchObject({
      kind: 'owner',
      from: 'a',
      to: 'b',
      color: '#4f8cff',
      status: 'carrying',
      toTray: false,
      title: 'Findings: the API is rate limited.',
    });
    expect(rig.turns).toEqual([]);
    expect(rig.changes).toHaveLength(1);
  });

  it('arrival starts exactly one turn for the receiver (and none for the sender), once', () => {
    const { handoff, ticket } = startOwner({ note: 'Please keep it short.' });
    expect(rig.engine.arrived(handoff.id)).toEqual({ ok: true });
    expect(rig.turns).toHaveLength(1);
    expect(rig.turns[0]).toMatchObject({ agentId: 'b', spent: true });
    expect(rig.turns[0]!.text).toBe(
      'Handoff from Scout (Researcher):\n\nFindings: the API is rate limited.\n\nNote from the owner: Please keep it short.',
    );
    expect(rig.last().status).toBe('started');
    expect(spendTicket(ticket)).toBe(false); // the engine spent it
    // Repeats change nothing: not the renderer's report, not the fallback timer
    rig.engine.arrived(handoff.id);
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS * 3);
    expect(rig.turns).toHaveLength(1);
  });

  it('without a note the message ends with the content', () => {
    const { handoff } = startOwner();
    rig.engine.arrived(handoff.id);
    expect(rig.turns[0]!.text).toBe(
      'Handoff from Scout (Researcher):\n\nFindings: the API is rate limited.',
    );
  });

  it('titles: default is the first non-empty line, custom wins, everything is clipped to 60', () => {
    expect(startOwner({ content: '\n\n  First line  \nsecond' }).handoff.title).toBe('First line');
    expect(startOwner({ content: 'x', title: '  My folder ' }).handoff.title).toBe('My folder');
    const long = startOwner({ content: 'y'.repeat(200) }).handoff.title;
    expect(long).toHaveLength(60);
    expect(long.endsWith('…')).toBe(true);
    expect(startOwner({ content: 'x', title: 'z'.repeat(100) }).handoff.title).toHaveLength(60);
  });

  it('rejects unknown agents, the same agent twice, and nothing-to-hand-off', () => {
    const t = () => mintTicket('test');
    expect(rig.engine.startOwnerHandoff(input({ toAgentId: 'zz' }), t())).toMatchObject({
      ok: false,
    });
    expect(rig.engine.startOwnerHandoff(input({ toAgentId: 'a' }), t())).toMatchObject({
      ok: false,
    });
    expect(rig.engine.startOwnerHandoff(input({ content: '   ' }), t())).toMatchObject({
      ok: false,
    });
    expect(rig.engine.list()).toEqual([]);
    expect(rig.turns).toEqual([]);
  });

  it('the fallback timer treats a missing arrival report as arrival: still exactly one turn', () => {
    const { handoff } = startOwner();
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS - 1);
    expect(rig.turns).toEqual([]);
    rig.clock.advance(2);
    expect(rig.turns).toHaveLength(1);
    expect(rig.last().status).toBe('started');
    rig.engine.arrived(handoff.id); // the window wakes up late: nothing more
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS);
    expect(rig.turns).toHaveLength(1);
  });

  it('a startTurn error becomes status failed with the reason; no second attempt', () => {
    const { handoff } = startOwner();
    rig.agents.get('b')!.refuse = 'No adapter available.';
    rig.engine.arrived(handoff.id);
    expect(rig.last()).toMatchObject({ status: 'failed', error: 'No adapter available.' });
    rig.agents.get('b')!.refuse = undefined;
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS * 2);
    rig.turnEnd('b');
    rig.clock.advance(5000);
    expect(rig.turns).toHaveLength(1);
    expect(rig.last().status).toBe('failed');
  });

  it('each handoff spends its own ticket: two handoffs, two tickets, two turns for different receivers', () => {
    const one = startOwner({ toAgentId: 'b' });
    const two = startOwner({ toAgentId: 'c' });
    rig.engine.arrived(one.handoff.id);
    rig.engine.arrived(two.handoff.id);
    expect(rig.turns.map((t) => [t.agentId, t.spent])).toEqual([
      ['b', true],
      ['c', true],
    ]);
    expect(spendTicket(one.ticket)).toBe(false);
    expect(spendTicket(two.ticket)).toBe(false);
  });
});

describe('busy receiver', () => {
  it('goes to the tray, queues on arrival and starts when the receiver is free, in order', () => {
    rig.agents.get('b')!.busy = true;
    const first = startOwner({ content: 'first' });
    const second = startOwner({ content: 'second' });
    const third = startOwner({ fromAgentId: 'c', content: 'third' });
    expect([first, second, third].map((h) => h.handoff.toTray)).toEqual([true, true, true]);

    // they arrive in this order: 2, 1, 3. Arrival order is the queue order.
    rig.engine.arrived(second.handoff.id);
    rig.engine.arrived(first.handoff.id);
    rig.engine.arrived(third.handoff.id);
    expect(rig.engine.list().map((h) => h.status)).toEqual(['queued', 'queued', 'queued']);
    expect(rig.turns).toEqual([]);

    // the current turn ends: the OLDEST queued (second) starts after a short pause.
    rig.turnEnd('b');
    expect(rig.turns).toEqual([]); // not inside the adapter's own turn_end call
    rig.clock.advance(QUEUE_START_DELAY_MS);
    expect(rig.turns).toHaveLength(1);
    expect(rig.turns[0]!.text).toContain('second');

    rig.turnEnd('b');
    rig.clock.advance(QUEUE_START_DELAY_MS);
    expect(rig.turns[1]!.text).toContain('first');
    rig.turnEnd('b');
    rig.clock.advance(QUEUE_START_DELAY_MS);
    expect(rig.turns[2]!.text).toContain('third');
    expect(rig.turns).toHaveLength(3); // exactly one per handoff
    expect(rig.turns.every((t) => t.spent)).toBe(true);
    rig.turnEnd('b');
    rig.clock.advance(60_000);
    expect(rig.turns).toHaveLength(3);
  });

  it('a second handoff to an idle receiver that already has one in flight goes to the tray', () => {
    const one = startOwner();
    expect(one.handoff.toTray).toBe(false);
    const two = startOwner({ content: 'two' });
    expect(two.handoff.toTray).toBe(true);
    rig.engine.arrived(one.handoff.id); // starts the first turn: b is busy now
    rig.engine.arrived(two.handoff.id);
    expect(rig.turns).toHaveLength(1);
    expect(rig.engine.list().map((h) => h.status)).toEqual(['started', 'queued']);
    rig.turnEnd('b');
    rig.clock.advance(QUEUE_START_DELAY_MS);
    expect(rig.turns).toHaveLength(2);
  });

  it('a handoff that finds its receiver busy on arrival (no tray at the start) queues instead', () => {
    const { handoff } = startOwner();
    expect(handoff.toTray).toBe(false);
    rig.agents.get('b')!.busy = true;
    rig.engine.arrived(handoff.id);
    expect(rig.last().status).toBe('queued');
    expect(rig.turns).toEqual([]);
  });

  it('if the receiver got busy again before the queued start fires, it keeps waiting without spending the ticket', () => {
    rig.agents.get('b')!.busy = true;
    const { handoff, ticket } = startOwner();
    rig.engine.arrived(handoff.id);
    rig.turnEnd('b');
    rig.agents.get('b')!.busy = true; // user started another turn in the 400 ms gap
    rig.clock.advance(QUEUE_START_DELAY_MS);
    expect(rig.turns).toEqual([]);
    expect(rig.last().status).toBe('queued');
    expect(spendTicket(ticket)).toBe(true); // untouched (this spends it, as the test's "later start")
  });

  it('turn ends of agents with nothing queued schedule nothing', () => {
    rig.turnEnd('b');
    rig.turnEnd('a');
    expect(rig.clock.pending).toBe(0);
  });
});

describe('cancel', () => {
  it('cancelling an in-flight handoff means zero turns, even after arrival and the fallback', () => {
    const { handoff, ticket } = startOwner();
    expect(rig.engine.cancel(handoff.id)).toEqual({ ok: true });
    expect(rig.last().status).toBe('cancelled');
    rig.engine.arrived(handoff.id);
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS * 2);
    expect(rig.turns).toEqual([]);
    expect(spendTicket(ticket)).toBe(true); // never spent by the engine
  });

  it('cancelling a queued handoff removes it from the queue: the next one starts instead', () => {
    rig.agents.get('b')!.busy = true;
    const first = startOwner({ content: 'first' });
    const second = startOwner({ content: 'second' });
    rig.engine.arrived(first.handoff.id);
    rig.engine.arrived(second.handoff.id);
    expect(rig.engine.cancel(first.handoff.id)).toEqual({ ok: true });
    rig.turnEnd('b');
    rig.clock.advance(QUEUE_START_DELAY_MS);
    expect(rig.turns).toHaveLength(1);
    expect(rig.turns[0]!.text).toContain('second');
  });

  it('cannot cancel a finished, unknown or file handoff', () => {
    const { handoff } = startOwner();
    rig.engine.arrived(handoff.id);
    expect(rig.engine.cancel(handoff.id)).toMatchObject({ ok: false });
    expect(rig.engine.cancel('nope')).toMatchObject({ ok: false });
    rig.event({ type: 'file_write', agentId: 'a', payload: { path: 'x.md' } } as never);
    rig.event({
      type: 'file_read',
      agentId: 'c',
      payload: { path: '/crew/ws/scout/x.md' },
    } as never);
    const file = rig.last();
    expect(file.kind).toBe('file');
    expect(rig.engine.cancel(file.id)).toMatchObject({ ok: false });
  });

  it('removing an agent cancels its handoffs', () => {
    rig.agents.get('b')!.busy = true;
    const queued = startOwner();
    rig.engine.arrived(queued.handoff.id);
    const flying = startOwner({ fromAgentId: 'c', toAgentId: 'a' });
    rig.agents.delete('b');
    rig.engine.agentsChanged(['a', 'c']);
    const statuses = Object.fromEntries(rig.engine.list().map((h) => [h.id, h.status]));
    expect(statuses[queued.handoff.id]).toBe('cancelled');
    expect(statuses[flying.handoff.id]).toBe('carrying');
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS);
    expect(rig.turns.map((t) => t.agentId)).toEqual(['a']);
  });
});

describe('a file dropped on a character', () => {
  const SRC = 'C:\\Users\\me\\Desktop\\notes.pdf';
  beforeEach(() => {
    rig.fileOps.files.set(SRC, { isFile: true, isSymlink: false, size: 1234 });
  });

  it('is copied into <receiver workspace>/handoffs on arrival and referenced by relative path', () => {
    const { handoff } = startOwner({ content: '', filePath: SRC });
    expect(handoff.title).toBe('notes.pdf');
    expect(rig.fileOps.copies).toEqual([]);
    rig.engine.arrived(handoff.id);
    expect(rig.fileOps.copies).toEqual([{ source: SRC, destDir: '/crew/ws/writer/handoffs' }]);
    expect(rig.turns).toHaveLength(1);
    expect(rig.turns[0]!.text).toBe(
      'Handoff from Scout (Researcher):\n\nAttached file (in your workspace): handoffs/notes.pdf',
    );
  });

  it('keeps any text and the note next to the attachment', () => {
    const { handoff } = startOwner({ content: 'Please summarise.', filePath: SRC, note: 'Thanks' });
    rig.engine.arrived(handoff.id);
    expect(rig.turns[0]!.text).toBe(
      'Handoff from Scout (Researcher):\n\nPlease summarise.\n\nAttached file (in your workspace): handoffs/notes.pdf\n\nNote from the owner: Thanks',
    );
  });

  it('a queued file handoff copies only when it actually starts', () => {
    rig.agents.get('b')!.busy = true;
    const { handoff } = startOwner({ content: '', filePath: SRC });
    rig.engine.arrived(handoff.id);
    expect(rig.fileOps.copies).toEqual([]);
    rig.turnEnd('b');
    rig.clock.advance(QUEUE_START_DELAY_MS);
    expect(rig.fileOps.copies).toHaveLength(1);
    expect(rig.turns).toHaveLength(1);
  });

  it('refuses missing files, folders, symlinks, huge files and files from key folders', () => {
    const t = () => mintTicket('test');
    const run = (p: string) =>
      rig.engine.startOwnerHandoff(input({ content: '', filePath: p }), t());
    expect(run('C:\\nope.txt')).toMatchObject({ ok: false });
    rig.fileOps.files.set('C:\\dir', { isFile: false, isSymlink: false, size: 0 });
    expect(run('C:\\dir')).toMatchObject({ ok: false });
    rig.fileOps.files.set('C:\\link', { isFile: true, isSymlink: true, size: 1 });
    expect(run('C:\\link')).toMatchObject({ ok: false });
    rig.fileOps.files.set('C:\\big', { isFile: true, isSymlink: false, size: 26 * 1024 * 1024 });
    expect(run('C:\\big')).toMatchObject({ ok: false });
    rig.fileOps.files.set('C:\\Users\\me\\.ssh\\id_x', { isFile: true, isSymlink: false, size: 5 });
    expect(run('C:\\Users\\me\\.ssh\\id_x')).toMatchObject({ ok: false });
    rig.fileOps.files.set('C:\\Users\\me\\.claude\\x.json', {
      isFile: true,
      isSymlink: false,
      size: 5,
    });
    expect(run('C:\\Users\\me\\.claude\\x.json')).toMatchObject({ ok: false });
    expect(rig.engine.list()).toEqual([]);
  });

  it('a copy failure fails the handoff without starting a turn', () => {
    const { handoff } = startOwner({ content: '', filePath: SRC });
    rig.fileOps.copyUnique = () => {
      throw new Error('disk full');
    };
    rig.engine.arrived(handoff.id);
    expect(rig.turns).toEqual([]);
    expect(rig.last()).toMatchObject({
      status: 'failed',
      error: 'Could not copy the file: disk full',
    });
  });
});

describe('realFileOps.copyUnique', () => {
  it('never overwrites: a taken name gets (2), (3)...', () => {
    const dir = mkdtempSync(join(tmpdir(), 'crew-handoff-'));
    try {
      const src = join(dir, 'report.md');
      writeFileSync(src, 'v1');
      const dest = join(dir, 'ws', 'handoffs');
      const first = realFileOps.copyUnique(src, dest);
      writeFileSync(src, 'v2');
      const second = realFileOps.copyUnique(src, dest);
      const third = realFileOps.copyUnique(src, dest);
      expect([first, second, third].map((p) => p.slice(dest.length + 1))).toEqual([
        'report.md',
        'report (2).md',
        'report (3).md',
      ]);
      expect(readFileSync(first, 'utf8')).toBe('v1');
      expect(readFileSync(second, 'utf8')).toBe('v2');
      expect(existsSync(src)).toBe(true);
      expect(realFileOps.stat(src)).toMatchObject({ isFile: true, isSymlink: false, size: 2 });
      expect(realFileOps.stat(join(dir, 'missing'))).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('file handoff (visual only)', () => {
  const write = (agentId: string, path: string) =>
    rig.event({ type: 'file_write', agentId, payload: { path } } as never);
  const read = (agentId: string, path: string) =>
    rig.event({ type: 'file_read', agentId, payload: { path } } as never);

  it('a different agent reading what another wrote makes a delivery that starts nothing', () => {
    write('a', '/crew/ws/shared/report.md');
    read('b', '/crew/ws/shared/report.md');
    const h = rig.last();
    expect(h).toMatchObject({
      kind: 'file',
      from: 'a',
      to: 'b',
      title: 'report.md',
      color: '#4f8cff',
      status: 'carrying',
      toTray: false,
    });
    // No ticket anywhere, no turn: not on arrival, not on the fallback, not when turns end
    rig.engine.arrived(h.id);
    expect(rig.last().status).toBe('delivered');
    rig.turnEnd('b');
    rig.turnEnd('a');
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS * 5);
    expect(rig.turns).toEqual([]);
  });

  it('relative paths resolve against each agent’s workspace, so the same file name in two workspaces is two files', () => {
    write('a', 'report.md'); // /crew/ws/scout/report.md
    read('b', 'report.md');
    expect(rig.engine.list()).toEqual([]);
    read('b', '/crew/ws/scout/report.md'); // the real one
    expect(rig.engine.list()).toHaveLength(1);
  });

  it('the writer reading its own file, or an unrelated read, shows nothing', () => {
    write('a', '/crew/ws/shared/x.md');
    read('a', '/crew/ws/shared/x.md');
    read('b', '/crew/ws/shared/other.md');
    expect(rig.engine.list()).toEqual([]);
  });

  it('a file is delivered once per version: re-reads are quiet until it is written again', () => {
    write('a', '/crew/ws/shared/x.md');
    read('b', '/crew/ws/shared/x.md');
    read('b', '/crew/ws/shared/x.md');
    expect(rig.engine.list()).toHaveLength(1);
    rig.clock.advance(FILE_DELIVERY_MIN_GAP_MS + 1);
    write('a', '/crew/ws/shared/x.md');
    read('b', '/crew/ws/shared/x.md');
    expect(rig.engine.list()).toHaveLength(2);
  });

  it('is rate limited to one delivery per writer/reader pair per 10 s', () => {
    write('a', '/crew/ws/shared/one.md');
    write('a', '/crew/ws/shared/two.md');
    read('b', '/crew/ws/shared/one.md');
    read('b', '/crew/ws/shared/two.md'); // too soon
    expect(rig.engine.list()).toHaveLength(1);
    read('c', '/crew/ws/shared/two.md'); // a different pair is fine
    expect(rig.engine.list()).toHaveLength(2);
    rig.clock.advance(FILE_DELIVERY_MIN_GAP_MS);
    write('a', '/crew/ws/shared/three.md');
    read('b', '/crew/ws/shared/three.md');
    expect(rig.engine.list()).toHaveLength(3);
  });

  it('forgets writes after 30 minutes', () => {
    write('a', '/crew/ws/shared/old.md');
    rig.clock.advance(FILE_MEMORY_MS + 1000);
    read('b', '/crew/ws/shared/old.md');
    expect(rig.engine.list()).toEqual([]);
  });

  it('the most recent writer is the one who delivers', () => {
    write('a', '/crew/ws/shared/x.md');
    write('c', '/crew/ws/shared/x.md');
    read('b', '/crew/ws/shared/x.md');
    expect(rig.last()).toMatchObject({ from: 'c', to: 'b' });
  });

  it('finished file deliveries disappear from the list after a couple of minutes', () => {
    write('a', '/crew/ws/shared/x.md');
    read('b', '/crew/ws/shared/x.md');
    rig.engine.arrived(rig.last().id);
    rig.clock.advance(RECENT_HANDOFF_MS + 1000);
    write('a', '/crew/ws/shared/y.md');
    read('c', '/crew/ws/shared/y.md');
    expect(rig.engine.list().map((h) => h.title)).toEqual(['y.md']);
  });
});

describe('file handoff on Windows paths', () => {
  it('same file under different case, slashes and dots is the same file', () => {
    const r = setup('win32');
    r.event({
      type: 'file_write',
      agentId: 'a',
      payload: { path: 'C:\\Shared\\Docs\\Report.MD' },
    } as never);
    r.event({
      type: 'file_read',
      agentId: 'b',
      payload: { path: 'c:/shared/docs/./report.md' },
    } as never);
    expect(r.engine.list()).toHaveLength(1);
    expect(r.engine.list()[0]).toMatchObject({ from: 'a', to: 'b', title: 'Report.MD' });
  });

  it('relative tool paths resolve against the agent workspace', () => {
    const r = setup('win32');
    // Scout's workspace is C:\crew\scout; Writer reads Scout's file by absolute path.
    r.event({ type: 'file_write', agentId: 'a', payload: { path: 'notes\\a.md' } } as never);
    r.event({
      type: 'file_read',
      agentId: 'b',
      payload: { path: 'C:\\CREW\\Scout\\notes\\A.md' },
    } as never);
    expect(r.engine.list()).toHaveLength(1);
  });
});

describe('fileTracker helpers', () => {
  it('pathKey / resolveAgentPath normalise per platform', () => {
    expect(pathKey('C:\\A\\b\\..\\C.txt', 'win32')).toBe('c:/a/c.txt');
    expect(pathKey('/a/b/../c.txt', 'linux')).toBe('/a/c.txt');
    expect(pathKey('/A/c.txt', 'linux')).not.toBe(pathKey('/a/c.txt', 'linux'));
    expect(resolveAgentPath('C:\\ws', 'x\\y.md', 'win32')).toBe('C:\\ws\\x\\y.md');
    expect(resolveAgentPath('/ws', 'x/y.md', 'linux')).toBe('/ws/x/y.md');
    expect(resolveAgentPath('/ws', '/abs/y.md', 'linux')).toBe('/abs/y.md');
  });

  it('FileTracker returns the writer once per version and never for the writer itself', () => {
    let t = 0;
    const tracker = new FileTracker(() => t, 'linux');
    tracker.recordWrite('a', '/x/f.md');
    expect(tracker.recordRead('a', '/x/f.md')).toBeNull();
    expect(tracker.recordRead('b', '/x/f.md')).toEqual({ writer: 'a', path: '/x/f.md' });
    expect(tracker.recordRead('b', '/x/f.md')).toBeNull();
    expect(tracker.recordRead('c', '/x/f.md')).toEqual({ writer: 'a', path: '/x/f.md' });
    tracker.forgetAgent('a');
    expect(tracker.size).toBe(0);
    t = 1;
  });
});

describe('watching a workspace while a turn runs', () => {
  const start = (agentId: string) =>
    rig.event({ type: 'turn_start', agentId, payload: { userMessage: 'go' } } as never);
  const markFile = (path: string, isFile = true) =>
    rig.fileOps.files.set(path, { isFile, isSymlink: false, size: 3 });

  it('watches only while the agent has a turn, and closes when it ends', () => {
    expect(rig.watchers).toHaveLength(0);
    start('a');
    expect(rig.watchers).toHaveLength(1);
    expect(rig.watchers[0]!.dir).toBe('/crew/ws/scout');
    expect(rig.watchers[0]!.closed).toBe(false);
    rig.turnEnd('a');
    expect(rig.watchers[0]!.closed).toBe(true);
  });

  it('a file created by a shell command (no file_write) counts as that agent’s write', () => {
    start('a');
    markFile('/crew/ws/scout/out/result.csv');
    rig.watchers[0]!.fire('out/result.csv');
    rig.watchers[0]!.fire('out/result.csv'); // bursts are debounced
    rig.clock.advance(WATCH_DEBOUNCE_MS);
    rig.event({
      type: 'file_read',
      agentId: 'b',
      payload: { path: '/crew/ws/scout/out/result.csv' },
    } as never);
    expect(rig.engine.list()).toHaveLength(1);
    expect(rig.last()).toMatchObject({ kind: 'file', from: 'a', to: 'b', title: 'result.csv' });
    expect(rig.turns).toEqual([]);
  });

  it('ignores .git, node_modules, directories, vanished files and the engine’s own copies', () => {
    start('a');
    const w = rig.watchers[0]!;
    markFile('/crew/ws/scout/.git/index');
    markFile('/crew/ws/scout/node_modules/x/y.js');
    markFile('/crew/ws/scout/sub', false);
    w.fire('.git/index');
    w.fire('node_modules/x/y.js');
    w.fire('sub');
    w.fire('gone.txt'); // never stat-able
    rig.clock.advance(WATCH_DEBOUNCE_MS * 2);
    for (const p of ['.git/index', 'node_modules/x/y.js', 'sub', 'gone.txt']) {
      rig.event({
        type: 'file_read',
        agentId: 'b',
        payload: { path: `/crew/ws/scout/${p}` },
      } as never);
    }
    expect(rig.engine.list()).toEqual([]);
  });

  it('does not report the copy the engine made for an owner handoff', () => {
    // b receives a file; b's turn starts; the copy lands in b's workspace/handoffs
    const SRC = 'C:\\Users\\me\\Desktop\\notes.pdf';
    rig.fileOps.files.set(SRC, { isFile: true, isSymlink: false, size: 5 });
    const { handoff } = startOwner({ content: '', filePath: SRC });
    rig.engine.arrived(handoff.id); // copy -> /crew/ws/writer/handoffs/notes.pdf, turn starts
    start('b'); // the manager's turn_start event
    markFile('/crew/ws/writer/handoffs/notes.pdf');
    rig.watchers.at(-1)!.fire('handoffs/notes.pdf');
    rig.clock.advance(WATCH_DEBOUNCE_MS);
    rig.event({
      type: 'file_read',
      agentId: 'c',
      payload: { path: '/crew/ws/writer/handoffs/notes.pdf' },
    } as never);
    expect(rig.engine.list().filter((h) => h.kind === 'file')).toEqual([]);
  });

  it('two agents running in one shared folder: changes cannot be attributed, so the watcher stays out of it (tool events still work)', () => {
    rig.agents.get('b')!.config.workspacePath = '/crew/ws/scout';
    start('a');
    start('b');
    expect(rig.watchers).toHaveLength(1);
    markFile('/crew/ws/scout/shared.txt');
    rig.watchers[0]!.fire('shared.txt');
    rig.clock.advance(WATCH_DEBOUNCE_MS);
    rig.event({
      type: 'file_read',
      agentId: 'c',
      payload: { path: '/crew/ws/scout/shared.txt' },
    } as never);
    expect(rig.engine.list()).toEqual([]);
    rig.turnEnd('a');
    expect(rig.watchers[0]!.closed).toBe(false); // b still running
    rig.turnEnd('b');
    expect(rig.watchers[0]!.closed).toBe(true);
  });

  it('never watches drive roots, top-level folders or a home folder', () => {
    expect(isWatchable('C:\\')).toBe(false);
    expect(isWatchable('C:\\Users')).toBe(false);
    expect(isWatchable('C:\\Users\\me')).toBe(false);
    expect(isWatchable('/home/me')).toBe(false);
    expect(isWatchable('C:\\Users\\me\\Crew Workspaces\\scout')).toBe(true);
    expect(isWatchable('/crew/ws/scout')).toBe(true);
    rig.agents.get('a')!.config.workspacePath = 'C:\\Users\\me';
    start('a');
    expect(rig.watchers).toHaveLength(0);
  });

  it('dispose closes watchers and cancels pending timers', () => {
    start('a');
    rig.watchers[0]!.fire('x.txt');
    startOwner();
    rig.engine.dispose();
    expect(rig.watchers[0]!.closed).toBe(true);
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS * 2);
    expect(rig.turns).toEqual([]);
    expect(rig.clock.pending).toBe(0);
  });
});

// A tiny ticket-shape check so a refactor cannot hand the engine something forgeable.
describe('tickets', () => {
  it('a forged ticket never starts a turn', () => {
    const forged = {} as UserActionTicket;
    const result = rig.engine.startOwnerHandoff(input(), forged);
    if (!result.ok) throw new Error('setup');
    rig.engine.arrived(result.handoff.id);
    expect(rig.turns).toEqual([{ agentId: 'b', text: expect.any(String), spent: false }]);
    expect(rig.last().status).toBe('failed');
  });
});

describe('workflow handoff', () => {
  const startWorkflow = (onArrived: (id: string) => void = () => {}) => {
    const result = rig.engine.startWorkflowHandoff(
      { fromAgentId: 'a', toAgentId: 'b', title: 'Pipeline: step 2' },
      onArrived,
    );
    if (!result.ok) throw new Error(result.error);
    return result.handoff;
  };

  it('creates a ticketless carrying handoff in the sender color, and starts nothing', () => {
    const h = startWorkflow();
    expect(h).toMatchObject({
      kind: 'workflow',
      from: 'a',
      to: 'b',
      title: 'Pipeline: step 2',
      color: '#4f8cff',
      status: 'carrying',
      toTray: false,
    });
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS - 1);
    expect(rig.turns).toEqual([]);
  });

  it('on arrival it only tells the runner (and waits, queued): the engine never starts the turn', () => {
    const arrived: string[] = [];
    const h = startWorkflow((id) => arrived.push(id));
    expect(rig.engine.arrived(h.id)).toEqual({ ok: true });
    expect(arrived).toEqual([h.id]);
    expect(rig.last().status).toBe('queued');
    expect(rig.turns).toEqual([]);
    // Arriving again, or the fallback timer, calls the runner only once.
    rig.engine.arrived(h.id);
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS * 2);
    expect(arrived).toHaveLength(1);
    expect(rig.turns).toEqual([]);
  });

  it('the fallback timer (window hidden) counts as arrival, once', () => {
    const arrived: string[] = [];
    startWorkflow((id) => arrived.push(id));
    rig.clock.advance(HANDOFF_ARRIVAL_FALLBACK_MS + 1);
    expect(arrived).toHaveLength(1);
  });

  it('the runner closes it when the step started (or was cancelled)', () => {
    const h = startWorkflow();
    rig.engine.arrived(h.id);
    rig.engine.finishWorkflowHandoff(h.id, 'started');
    expect(rig.last().status).toBe('started');
    rig.engine.finishWorkflowHandoff(h.id, 'cancelled');
    expect(rig.last().status).toBe('started');

    const second = startWorkflow();
    rig.engine.finishWorkflowHandoff(second.id, 'cancelled');
    const statuses = Object.fromEntries(rig.engine.list().map((x) => [x.id, x.status]));
    expect(statuses[second.id]).toBe('cancelled');
    rig.engine.arrived(second.id);
    expect(rig.engine.list().find((x) => x.id === second.id)?.status).toBe('cancelled');
  });

  it('the owner cannot cancel it from the handoff list (the run owns it)', () => {
    const h = startWorkflow();
    expect(rig.engine.cancel(h.id)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/workflow run/),
    });
    expect(rig.last().status).toBe('carrying');
  });

  it('uses the tray when the receiver is busy, rejects the same agent twice and unknown agents', () => {
    rig.agents.get('b')!.busy = true;
    expect(startWorkflow().toTray).toBe(true);
    expect(
      rig.engine.startWorkflowHandoff({ fromAgentId: 'a', toAgentId: 'a', title: 'x' }, () => {}),
    ).toMatchObject({ ok: false });
    expect(
      rig.engine.startWorkflowHandoff({ fromAgentId: 'a', toAgentId: 'zzz', title: 'x' }, () => {}),
    ).toMatchObject({ ok: false });
  });

  it('removing an agent cancels it', () => {
    const h = startWorkflow();
    rig.agents.delete('b');
    rig.engine.agentsChanged(['a', 'c']);
    expect(rig.engine.list().find((x) => x.id === h.id)?.status).toBe('cancelled');
  });

  it('a Room handoff carries its chute and never goes to the tray, even when the receiver is busy', () => {
    rig.agents.get('b')!.busy = true;
    const result = rig.engine.startWorkflowHandoff(
      { fromAgentId: 'a', toAgentId: 'b', title: 'Pipeline: to Docs', chute: { roomName: 'Docs' } },
      () => {},
    );
    if (!result.ok) throw new Error(result.error);
    expect(result.handoff).toMatchObject({
      kind: 'workflow',
      toTray: false,
      chute: { roomName: 'Docs' },
    });
    expect(rig.turns).toEqual([]);
    // an ordinary workflow handoff has no chute
    expect(startWorkflow().chute).toBeUndefined();
  });

  it('does not take part in the owner handoff queue', () => {
    const flying = startWorkflow();
    const { handoff } = startOwner();
    expect(handoff.toTray).toBe(false);
    expect(flying.status).toBe('carrying');
  });
});
