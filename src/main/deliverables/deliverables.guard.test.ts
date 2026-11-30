// The Deliverables space only READS what agents already did, and nothing leaves the computer.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AgentEventMessage } from '@shared/ipc';
import { loadRecentMessages, seedDefaultAgent } from '../storage/agents';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { mintTicket } from '../agents/tickets';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { DeliverableService } from './DeliverableService';
import { MemFs } from './deliverablesTestKit';

let db: Db;
let clock: ManualScheduler;
let meter: UsageMeter;
let agentId: string;
let manager: AgentManager;
let service: DeliverableService;
let seen: AgentEventMessage[];
let fs: MemFs;
let announced: number;

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  agentId = seedDefaultAgent(db, '/ws')!.id;
  clock = new ManualScheduler();
  meter = new UsageMeter();
  seen = [];
  announced = 0;
  fs = new MemFs();
  service = new DeliverableService({
    db,
    describe: (id) => {
      const state = manager.get(id);
      return state
        ? {
            agentName: state.config.name,
            engine: state.config.adapter,
            roomId: state.config.roomId ?? null,
            workspacePath: state.config.workspacePath,
            terminal: false,
          }
        : null;
    },
    roomName: () => null,
    roomFolder: () => null,
    roots: () => ['/ws'],
    repliesDir: '/data/deliverables/replies',
    messagesOf: (id) => manager.getMessages(id),
    recentTurns: () => [],
    onChanged: () => undefined,
    onNew: (items) => {
      announced += items.length;
    },
    fs,
    now: () => 1_000_000,
    platform: 'linux',
  });
  manager = new AgentManager({
    db,
    meter,
    workspaceRoot: '/ws',
    scheduler: clock,
    onEvent: (m) => {
      seen.push(m);
      service.handleEvent(m.event);
    },
    newTurnId: (() => {
      let n = 0;
      return () => `turn-${++n}`;
    })(),
  });
});
afterEach(() => {
  manager.dispose();
  db.close();
});

function finishTurn(): void {
  for (let i = 0; i < 20; i++) {
    clock.runAll();
    const pending = manager.get(agentId)!.pendingApprovals;
    if (pending.length === 0) break;
    manager.answerApproval(agentId, pending[0]!.requestId, 'allow_once');
  }
  clock.runAll();
}

describe('a real turn through the manager', () => {
  it('finds the report the practice agent writes, and starts nothing', () => {
    fs.add('/ws/reports/q3-summary.md', { text: '# Q3 summary\n\nAll good.\n', birthtimeMs: 1 });
    expect(
      manager.startTurn(agentId, 'write report /ws/reports/q3-summary.md', mintTicket('test')),
    ).toMatchObject({ ok: true });
    finishTurn();
    expect(manager.get(agentId)).toMatchObject({ busy: false, turnCount: 1 });

    const items = service.list().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'Q3 summary',
      kind: 'report',
      agentId,
      turnId: 'turn-1',
      engine: 'mock',
      unseen: true,
    });
    expect(announced).toBe(1);

    // finding it asked nothing of any model: the manager ran exactly the one turn the user started
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
    expect(seen.filter((m) => m.event.type === 'turn_start')).toHaveLength(1);
    expect(loadRecentMessages(db, agentId, 50).filter((m) => m.role === 'user')).toHaveLength(1);
  });

  it('keeps nothing for a turn that writes only source code', () => {
    fs.add('/ws/src/app.ts', { text: 'export {}', birthtimeMs: 1 });
    manager.startTurn(agentId, 'write report /ws/src/app.ts', mintTicket('test'));
    finishTurn();
    expect(service.list().items).toHaveLength(0);
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
  });

  it('saves a reply the owner picks, reading it from the chat, and starts nothing', () => {
    manager.startTurn(agentId, 'hello there', mintTicket('test'));
    finishTurn();
    const reply = manager.getMessages(agentId).find((m) => m.role === 'assistant')!;
    const saved = service.saveReply({ agentId, messageId: reply.id });
    expect(saved).toMatchObject({
      ok: true,
      item: { source: 'reply', kind: 'report', turnId: 'turn-1' },
    });
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
  });
});

describe('static guard: the Deliverables code can neither act nor leave the computer', () => {
  const srcRoot = resolve(__dirname, '..', '..');
  const mainDir = join(srcRoot, 'main', 'deliverables');
  const sharedDir = join(srcRoot, 'shared', 'deliverables');
  const rendererDir = join(srcRoot, 'renderer', 'office', 'ui', 'deliverables');
  const strip = (code: string) =>
    code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const read = (p: string) => strip(readFileSync(p, 'utf8'));
  const sources = (dir: string, skip: RegExp = /(?!)/): { name: string; code: string }[] =>
    readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f) && !skip.test(f))
      .map((f) => ({ name: f, code: read(join(dir, f)) }));

  const FORBIDDEN =
    /mintTicket|mintArmedTicket|mintConfirm|spendTicket|startTurn|buildArgs|ClaudeCodeCLIAdapter|AgentManager|answerApproval|stopAgent|sendMessage|\bspawn\b|execFile|child_process|\bfetch\s*\(|XMLHttpRequest|WebSocket|node:https?|node:net\b|net\.request|@anthropic-ai|anthropic\.com|\beval\s*\(|new Function\s*\(|dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write/;

  const mainFiles = sources(mainDir, /^deliverablesTestKit/);
  const sharedFiles = sources(sharedDir);
  const rendererFiles = sources(rendererDir);

  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect(mainFiles.map((f) => f.name).sort()).toEqual([
      'DeliverableService.ts',
      'deliverableProtocol.ts',
      'deliverableServer.ts',
      'deliverablesIpc.ts',
      'fileOps.ts',
      'ids.ts',
      'safeFile.ts',
    ]);
    expect(sharedFiles.map((f) => f.name).sort()).toEqual([
      'csv.ts',
      'detect.ts',
      'filters.ts',
      'format.ts',
      'highlight.ts',
      'ipc.ts',
      'kinds.ts',
      'markdown.ts',
      'safePath.ts',
      'types.ts',
    ]);
    expect(rendererFiles.length).toBeGreaterThanOrEqual(13);
    expect(mainFiles.find((f) => f.name === 'DeliverableService.ts')!.code.length).toBeGreaterThan(
      8000,
    );
  });

  it('the main, shared and window code never mint, start, answer, fetch, spawn or run what an agent wrote', () => {
    for (const f of [...mainFiles, ...sharedFiles, ...rendererFiles]) {
      expect(f.code, f.name).not.toMatch(FORBIDDEN);
    }
    expect(read(join(srcRoot, 'main', 'storage', 'deliverables.ts'))).not.toMatch(FORBIDDEN);
    expect(read(join(srcRoot, 'renderer', 'shared', 'deliverablesStore.ts'))).not.toMatch(
      FORBIDDEN,
    );
  });

  it('the shared modules are plain functions: no Node, no Electron, no DOM, no clock, no randomness', () => {
    for (const f of sharedFiles) {
      expect(f.code, f.name).not.toMatch(
        /from 'node:|from 'electron'|\brequire\s*\(|\bwindow\.|\bdocument\.|Date\.now|performance\.now|Math\.random|setTimeout|setInterval/,
      );
    }
  });

  it("the service and the route only read the disk (the one write is a saved reply under Crew's own folder)", () => {
    for (const f of mainFiles.filter((f) => f.name !== 'fileOps.ts')) {
      expect(f.code, f.name).not.toMatch(
        /\bwriteFile|\bappendFile|\bunlink|\brmSync|\brename|\bmkdirSync|\bcopyFile|\btruncateSync|\bftruncate/,
      );
    }
    const ops = mainFiles.find((f) => f.name === 'fileOps.ts')!.code;
    // writing is only ever the snapshot
    expect(ops.match(/writeFileSync\(/g)).toHaveLength(1);
    expect(ops.match(/rmSync\(/g)).toHaveLength(1);
    expect(ops).not.toMatch(/\bunlinkSync|\brenameSync|\bcopyFileSync|\bappendFileSync/);
  });

  it("the service writes a snapshot only inside the replies folder and removes only a row's own snapshot", () => {
    const service = mainFiles.find((f) => f.name === 'DeliverableService.ts')!.code;
    expect(service.match(/\.writeSnapshot\(/g)).toHaveLength(1);
    expect(service).toMatch(/joinPath\(this\.options\.repliesDir, name\)/);
    expect(service.match(/\.removeSnapshot\(/g)).toHaveLength(1);
  });

  it('the route is read-only, asks for an id (not a path) and answers only GET, HEAD and OPTIONS', () => {
    const route = mainFiles.find((f) => f.name === 'deliverableServer.ts')!.code;
    expect(route).toMatch(/request\.method !== 'GET' && request\.method !== 'HEAD'/);
    expect(route).toMatch(/isDeliverableId\(id\)/);
    expect(route).toMatch(/found\.type\.served/);
    expect(route).toMatch(/nosniff/);
    expect(route).toMatch(/sandbox/);
    expect(route).not.toMatch(/createWriteStream|writeFile|\bPOST\b|\bPUT\b|\bDELETE\b/);
    // the only file it opens is the one the gate resolved
    expect(route.match(/createReadStream\(/g)).toHaveLength(1);
    expect(route).toMatch(/createReadStream\(found\.file/);
  });

  it('every read of an item goes through the one gate (safeFile.ts), and the gate checks the real path again', () => {
    const service = mainFiles.find((f) => f.name === 'DeliverableService.ts')!.code;
    const gate = mainFiles.find((f) => f.name === 'safeFile.ts')!.code;
    expect(service.match(/resolveServable\(/g)!.length).toBeGreaterThanOrEqual(2);
    // no other way to read an item's bytes
    expect(gate).toMatch(/realpath/);
    expect(gate).toMatch(/hasSensitiveSegment/);
    expect(gate).toMatch(/placeInRoots/);
    const ipc = mainFiles.find((f) => f.name === 'deliverablesIpc.ts')!.code;
    // open, reveal and thumbnail hand the system only a path that came out of the gate
    expect(ipc.match(/service\.servable\(/g)!.length).toBeGreaterThanOrEqual(3);
    expect(ipc).toMatch(/shell\.openPath\(found\.file\)/);
    expect(ipc).toMatch(/shell\.showItemInFolder\(found\.file\)/);
  });

  it('the window shows HTML and SVG without a script: an empty sandbox, and the viewers never write markup', () => {
    const media = rendererFiles.find((f) => f.name === 'MediaViews.tsx')!.code;
    expect(media).toMatch(/sandbox=""/);
    expect(media).not.toMatch(/allow-scripts|allow-same-origin|allow-top-navigation/);
    const all = rendererFiles.map((f) => f.code).join('\n');
    expect(all).not.toMatch(/srcDoc|srcdoc|dangerouslySetInnerHTML|innerHTML/);
    // a link in a report is drawn, never followed
    expect(all).not.toMatch(/<a\s|window\.open|location\.(href|assign)|openExternal/);
  });

  it('the window code calls only the Deliverables API on window.crew, from one file', () => {
    const calls = new Set<string>();
    for (const f of rendererFiles) {
      for (const m of f.code.matchAll(/window\.crew\s*\.\s*(\w+)/g)) calls.add(m[1]!);
      if (f.name !== 'deliverableActions.ts')
        expect(f.code, f.name).not.toMatch(/\bwindow\.crew\b/);
    }
    expect([...calls]).toEqual(['deliverables']);
    const actions = rendererFiles.find((f) => f.name === 'deliverableActions.ts')!.code;
    const used = [...actions.matchAll(/api\(\)\.(\w+)\(/g)].map((m) => m[1]!);
    expect(new Set(used)).toEqual(
      new Set([
        'view',
        'thumbnail',
        'open',
        'reveal',
        'copyPath',
        'copyText',
        'setPinned',
        'setViewed',
        'setHidden',
        'markFile',
        'pickFile',
        'candidates',
        'saveReply',
      ]),
    );
  });

  it('mintTicket( is untouched: the same nine call sites in ipc.ts, and none in the Deliverables files', () => {
    const ipc = read(join(srcRoot, 'main', 'ipc.ts'));
    expect(ipc.match(/\bmintTicket\s*\(/g)).toHaveLength(9);
    for (const f of [...mainFiles, ...sharedFiles, ...rendererFiles]) {
      expect(f.code, f.name).not.toMatch(/\bmintTicket\b/);
    }
    // and the hooks into other code are one line each
    const index = read(join(srcRoot, 'main', 'index.ts'));
    expect(index.match(/deliverables\?\.handleEvent\(/g)).toHaveLength(1);
    expect(index.match(/deliverables\?\.noteWatchedWrite\(/g)).toHaveLength(1);
  });

  it('is one registered view: in shared/views.ts and ui/nav/views.tsx, and not listed by the toolbar, the console bar or a palette', () => {
    const views = read(join(srcRoot, 'shared', 'views.ts'));
    expect(views).toMatch(/VIEW_IDS = \['office', 'board', 'chats', 'deliverables', 'dashboard'\]/);
    expect(views).toMatch(/deliverables: \{\s*id: 'deliverables'/);
    const ui = read(join(srcRoot, 'renderer', 'office', 'ui', 'nav', 'views.tsx'));
    expect(ui).toMatch(
      /deliverables: \{ icon: FileStack, Page: DeliverablesPage, Badge: DeliverablesBadge \}/,
    );
    // the entries are the switcher's, the palette's and the Back labels' job
    for (const rel of [
      ['renderer', 'office', 'ui', 'Hud.tsx'],
      ['renderer', 'office', 'pro', 'ProBar.tsx'],
      ['renderer', 'office', 'ui', 'nav', 'CommandPalette.tsx'],
      ['renderer', 'office', 'ui', 'nav', 'commands.ts'],
    ]) {
      const file = join(srcRoot, ...rel);
      if (existsSync(file))
        expect(read(file), rel.join('/')).not.toMatch(
          /DeliverablesPage|DeliverablesBadge|DELIVERABLES_VIEW/,
        );
    }
  });

  it('the one scheme it adds is declared next to crew-asset:// in a single registration', () => {
    const assets = read(join(srcRoot, 'main', 'assets', 'assetProtocol.ts'));
    expect(assets.match(/registerSchemesAsPrivileged\(/g)).toHaveLength(1);
    expect(assets).toMatch(/DELIVERABLE_SCHEME_REGISTRATION/);
    const html = existsSync(join(srcRoot, 'renderer', 'office', 'index.html'))
      ? readFileSync(join(srcRoot, 'renderer', 'office', 'index.html'), 'utf8')
      : '';
    // the window may FRAME the route (PDF, HTML) and load pictures and media from it
    expect(html).toMatch(/frame-src crew-deliverable:/);
    expect(html).not.toMatch(/script-src[^;]*crew-deliverable/);
    expect(html).not.toMatch(/connect-src[^;]*crew-deliverable/);
  });
});
