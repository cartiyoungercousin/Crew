import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FirstMessage } from '@shared/oneBox';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { RoomService } from '../rooms/RoomService';
import { ScratchService } from '../scratch/ScratchService';
import type { Db } from '../storage';
import type { AgentAdapter } from './AgentAdapter';
import { AgentManager } from './AgentManager';
import { mintTicket } from './tickets';
import { UsageMeter } from './UsageMeter';

const mainRoot = resolve(__dirname, '..');
const sharedRoot = resolve(__dirname, '..', '..', 'shared');
const rendererRoot = resolve(__dirname, '..', '..', 'renderer');

// (a call that prettier split over two lines, "window.crew\n .sendMessage(", reads as one line
const strip = (code: string): string =>
  code
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
    .replace(/\s*\n\s*\./g, '.');
const read = (path: string): string => strip(readFileSync(path, 'utf8'));

function tsFiles(dir: string, root = dir): { name: string; code: string }[] {
  return readdirSync(dir).flatMap((n) => {
    const full = join(dir, n);
    if (statSync(full).isDirectory()) return tsFiles(full, root);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.tsx?$/.test(n)
      ? [{ name: relative(root, full).split(sep).join('/'), code: read(full) }]
      : [];
  });
}

const FORBIDDEN =
  /mintTicket|mintConfirm|spendTicket|startTurn|buildArgs|ClaudeCodeCLIAdapter|AgentManager|\bspawn\b|child_process|\bfetch\s*\(|node:https?|\bnet\.request/;
const crewCalls = (code: string): string[] => [
  ...new Set([...code.matchAll(/window\.crew\.(\w+)/g)].map((m) => m[1]!)),
];

let db: Db;
let meter: UsageMeter;
let manager: AgentManager;
let rooms: RoomService;
const spy = { send: vi.fn(), approve: vi.fn(), stop: vi.fn(), dispose: vi.fn() };

beforeEach(() => {
  Object.values(spy).forEach((fn) => fn.mockReset());
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  meter = new UsageMeter();
  manager = new AgentManager({
    db,
    meter,
    workspaceRoot: '/ws',
    onEvent: () => {},
    adapterFactory: (): AgentAdapter => spy,
  });
  rooms = new RoomService({
    db,
    onChanged: () => {},
    agentCount: (roomId) => manager.list().filter((a) => a.config.roomId === roomId).length,
  });
});

afterEach(() => {
  manager.dispose();
  db.close();
});

describe('the first message of a project made from the one-box is one ticket and one turn', () => {
  const hire = (): string => {
    const made = manager.createAgent({
      name: 'Nova',
      role: 'Lead',
      color: '#f28b82',
      voice: null,
      adapter: 'mock',
      model: null,
      permissionProfile: 'ask',
    });
    if (!made.ok) throw new Error(made.error);
    return made.agent.config.id;
  };

  it('hiring the crew starts nothing: the sentence waits for the owner-gesture path', () => {
    const lead = hire();
    const first = new FirstMessage(lead, 'Build me a recipe app');
    expect(first.waiting).toBe(true);
    expect(spy.send).not.toHaveBeenCalled();
    expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
  });

  it('every path that asks (the intro ending, the fallback timer, a retry) together gives one send', () => {
    const lead = hire();
    const first = new FirstMessage(lead, '  Build me a recipe app  ');
    // what the window does at each path: take the message and send it with one fresh ticket
    const path = () => {
      const m = first.take();
      if (m) manager.startTurn(m.agentId, m.text, mintTicket('send-message'));
    };
    path();
    path(); // the fallback timer fired too
    path(); // a retry
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(spy.send).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Build me a recipe app' }),
    );
    expect(meter.snapshot()).toEqual({ userTurns: 1, appInitiatedCalls: 0 });
  });

  it('a message that was refused is not sent again by a second path', () => {
    const lead = hire();
    const first = new FirstMessage(lead, 'go');
    const m = first.take()!;
    // the first send was refused (no valid ticket): that is counted, and nothing else starts it
    expect(manager.startTurn(m.agentId, m.text, undefined)).toMatchObject({ ok: false });
    expect(first.take()).toBeNull();
    expect(spy.send).not.toHaveBeenCalled();
    expect(meter.snapshot().appInitiatedCalls).toBe(1);
  });
});

describe('the scratch room starts no turn', () => {
  it('making it, reusing it and asking for a fresh chat never call send, mint a ticket or count a turn', () => {
    const scratch = new ScratchService({
      folder: resolve('/data/scratch'),
      rooms,
      agents: manager,
      cliReady: () => false,
      ensureFolder: () => undefined,
    });
    const first = scratch.ensure(false);
    expect(first).toMatchObject({ ok: true, created: true });
    scratch.ensure(true);
    scratch.ensure(true);
    scratch.ensure(false);
    expect(manager.list()).toHaveLength(1);
    expect(rooms.list()).toHaveLength(1);
    expect(spy.send).not.toHaveBeenCalled();
    expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
  });
});

describe('mintTicket( has the call sites it had before (none of the quick-start features added one)', () => {
  it('ipc.ts: the same eight sites, and no other file calls it', () => {
    const ipc = read(join(mainRoot, 'ipc.ts'));
    expect([...ipc.matchAll(/\bmintTicket\s*\(/g)]).toHaveLength(9); // the eight user gestures + the message queue's one
    const others = tsFiles(mainRoot).filter(
      (f) =>
        f.name !== 'ipc.ts' && f.name !== 'agents/tickets.ts' && /\bmintTicket\s*\(/.test(f.code),
    );
    expect(others.map((f) => f.name)).toEqual([]);
  });
});

describe('static guard: the quick-chat window, its replies, the scratch room and the project folder', () => {
  const dirs = ['quickChat', 'scratch'].map((d) => ({ d, files: tsFiles(join(mainRoot, d)) }));

  it('finds the files', () => {
    expect(dirs[0]!.files.map((f) => f.name).sort()).toEqual([
      'QuickChatReplies.ts',
      'QuickChatWindow.ts',
      'quickChatElectron.ts',
      'quickChatIpc.ts',
    ]);
    expect(dirs[1]!.files.map((f) => f.name).sort()).toEqual([
      'ScratchService.ts',
      'projectParent.ts',
    ]);
  });

  it('have no ticket, turn, adapter, process or network code', () => {
    for (const { files } of dirs)
      for (const f of files) {
        expect(f.code, f.name).not.toMatch(FORBIDDEN);
        expect(f.code, f.name).not.toMatch(/sendMessage|setInterval|setTimeout|getManager/);
      }
  });

  it('the reply tracker only reads events: it is built from a deliver function and a clock, never an agent or a manager', () => {
    const code = read(join(mainRoot, 'quickChat', 'QuickChatReplies.ts'));
    expect(code).toMatch(/constructor\(\s*private readonly deliver:/);
    expect(code).not.toMatch(/import .*agents\//);
  });

  it('every call from the bar’s page is checked to come from the bar’s own window', () => {
    const code = read(join(mainRoot, 'quickChat', 'quickChatIpc.ts'));
    for (const channel of ['close', 'resize', 'expect', 'cancel', 'shown']) {
      const handler = code.slice(code.indexOf(`QS_IPC.${channel},`));
      expect(handler.slice(0, 260), channel).toMatch(/fromBar\(event\.sender\)/);
    }
    expect(code).toMatch(/qc\?\.owns\(sender\)/);
  });

  it('the scratch room only ever works in the one folder it was given', () => {
    const code = read(join(mainRoot, 'scratch', 'ScratchService.ts'));
    expect([...code.matchAll(/ensureFolder\(/g)]).toHaveLength(1);
    expect(code).not.toMatch(/node:fs|rmSync|unlink|rename|writeFile/);
  });

  it('the index wires the bar without a ticket, a turn or a second pointer read', () => {
    const index = read(join(mainRoot, 'index.ts'));
    expect([...index.matchAll(/getCursorScreenPoint\(/g)]).toHaveLength(1);
    expect(index).not.toMatch(/mintTicket|startTurn/);
    // the hotkey only toggles the window
    expect(index).toMatch(/quickchat: \(\) => quickChat\?\.toggle\(\)/);
  });
});

describe('static guard: the pure models', () => {
  it('shared/oneBox, quickChat, planChecklist, setupChecklist and quickStart have no DOM, Node, window, timer or turn code', () => {
    for (const name of ['oneBox', 'quickChat', 'planChecklist', 'setupChecklist', 'quickStart']) {
      const code = read(join(sharedRoot, `${name}.ts`));
      expect(code, name).not.toMatch(FORBIDDEN);
      expect(code, name).not.toMatch(/window\.|document\.|node:|setInterval|setTimeout|Date\.now/);
    }
  });
});

describe('static guard: the one-box start in the office window', () => {
  const files = tsFiles(join(rendererRoot, 'office', 'ui', 'onebox'));
  const count = (re: RegExp) => files.flatMap((f) => [...f.code.matchAll(re)].map(() => f.name));

  it('finds the files', () => {
    expect(files.map((f) => f.name).sort()).toEqual([
      'OneBoxInput.tsx',
      'ProjectSheet.tsx',
      'StartHost.tsx',
      'firstMessage.ts',
      'oneBoxState.ts',
    ]);
  });

  it('sendMessage appears once, in firstMessage.ts, after a FirstMessage.take() (which gives its text out once)', () => {
    expect(count(/window\.crew\.sendMessage\(/g)).toEqual(['firstMessage.ts']);
    const code = files.find((f) => f.name === 'firstMessage.ts')!.code;
    expect(code.indexOf('first.take()')).toBeGreaterThan(-1);
    expect(code.indexOf('first.take()')).toBeLessThan(code.indexOf('window.crew.sendMessage('));
  });

  it('the project is made only by the sheet’s submit, and by no other path', () => {
    expect(count(/window\.crew\.createProject\(/g)).toEqual(['ProjectSheet.tsx']);
    const sheet = files.find((f) => f.name === 'ProjectSheet.tsx')!.code;
    expect(sheet).toMatch(/onSubmit=\{\(e\) => void submit\(e\)\}/);
    expect(sheet).toMatch(/if \(blocked !== null \|\| busy\) return;/);
    // a key held down does not create twice
    expect(sheet).toMatch(/if \(!e\.repeat\) void submit\(\);/);
  });

  it('nothing here broadcasts, hands off, assigns, answers, hires by itself or reaches a workflow', () => {
    for (const f of files)
      expect(f.code, f.name).not.toMatch(
        /broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|mintTicket|startTurn|assignTask|answerApproval|createAgent\(|stopAgent|removeAgent/,
      );
  });

  it('the calls it makes to main are a short list, none of which starts a turn', () => {
    const used = new Set(files.flatMap((f) => crewCalls(f.code)));
    expect([...used].sort()).toEqual([
      'createProject',
      'inspectProjectPath',
      'openFolderAsRoom',
      'pickFolder',
      'quickStart',
      'sendMessage',
    ]);
  });

  it('RoomsHost builds the first message once per created project and delivers it through the guarded path only', () => {
    const host = read(join(rendererRoot, 'office', 'ui', 'rooms', 'RoomsHost.tsx'));
    expect([...host.matchAll(/new FirstMessage\(/g)]).toHaveLength(1);
    expect([...host.matchAll(/deliverFirstMessage\(/g)]).toHaveLength(1);
    expect(host).not.toMatch(/window\.crew\.sendMessage/);
  });

  it('the lobby, the empty office and the toolbar only open the panel (no IPC of their own for it)', () => {
    // (the toolbar's "New project" is the `+` of the project bar under it now, and an entry of the
    // command palette)
    for (const rel of ['EmptyOffice.tsx', 'nav/ProjectBar.tsx', 'nav/commands.ts']) {
      const code = read(join(rendererRoot, 'office', 'ui', rel));
      expect(code, rel).toMatch(/openStart\(/);
      expect(code, rel).not.toMatch(/createProject|sendMessage/);
    }
    expect(read(join(rendererRoot, 'office', 'ui', 'Hud.tsx'))).not.toMatch(
      /createProject|sendMessage/,
    );
    const panel = read(join(rendererRoot, 'office', 'ui', 'rooms', 'RoomsPanel.tsx'));
    expect(panel).toMatch(/openStart\(/);
    expect(panel).not.toMatch(/createProject|sendMessage/);
  });
});

describe('static guard: the quick-chat bar page and its toast', () => {
  const page = tsFiles(join(rendererRoot, 'quickchat'));
  const bar = page.find((f) => f.name === 'QuickChat.tsx')!.code;

  it('finds the page', () => {
    expect(page.map((f) => f.name).sort()).toEqual(['QuickChat.tsx', 'barDraft.ts', 'main.tsx']);
  });

  it('sends one message, from the send step the submit handler reaches, with the owner’s text', () => {
    expect([...bar.matchAll(/window\.crew\.sendMessage\(/g)]).toHaveLength(1);
    expect(bar).toMatch(/const send = async \(row: QuickRow, message: string\)/);
    expect([...bar.matchAll(/void send\(/g)]).toHaveLength(1);
    expect(bar).toMatch(/const action = resolveSubmit\(text, rows, index\);/);
    // the send is never reached from a timer, an event or an effect
    expect(bar).not.toMatch(/setTimeout\([^)]*send|useEffect\([^)]*send\(/);
  });

  it('watches the agent BEFORE it sends, and stops watching when the send fails', () => {
    const at = (s: string) => bar.indexOf(s);
    expect(at('chat.expect(agentId)')).toBeGreaterThan(-1);
    expect(at('chat.expect(agentId)')).toBeLessThan(at('window.crew.sendMessage('));
    expect(at('chat.cancel(agentId')).toBeGreaterThan(-1);
    expect(at('fail(result.error, agentId)')).toBeGreaterThan(at('window.crew.sendMessage('));
  });

  it('calls only its own short list on window.crew', () => {
    expect(crewCalls(bar).sort()).toEqual(['focusAgentInOffice', 'quickStart', 'sendMessage']);
    expect(bar).not.toMatch(
      /broadcastMessage|startHandoff|startWorkflow|mintTicket|startTurn|answerApproval|createAgent\(|removeAgent/,
    );
  });

  it('"Open chat" on a reply panel only brings the office to the agent', () => {
    expect([...bar.matchAll(/focusAgentInOffice\(/g)]).toHaveLength(1);
  });

  it('the reply toast in the overlay and its store never send, answer or start anything', () => {
    const toast = read(join(rendererRoot, 'overlay', 'QuickReplyToasts.tsx'));
    const store = read(join(rendererRoot, 'shared', 'quickReply', 'quickReplyStore.ts'));
    expect(toast).not.toMatch(/window\.crew/);
    expect(toast).not.toMatch(/sendMessage|answerApproval|mintTicket|startTurn/);
    expect(crewCalls(store)).toEqual(['quickStart']);
    expect(store).not.toMatch(/sendMessage|answerApproval/);
  });
});

describe('static guard: the plan checklist and the guided setup only show', () => {
  it('the plan checklist makes no call at all (it reads the agent’s own list)', () => {
    const code = read(join(rendererRoot, 'office', 'ui', 'PlanChecklist.tsx'));
    expect(code).not.toMatch(/window\.crew/);
  });

  it('the setup checklist only reads, re-checks and opens the existing install preview; it never installs by itself', () => {
    const code = read(join(rendererRoot, 'office', 'ui', 'ClaudeCodeSetup.tsx'));
    expect(crewCalls(code)).toEqual(['externalHooksStatus']);
    expect(code).not.toMatch(
      /externalHooksInstall|externalHooksUninstall|sendMessage|spawn|child_process/,
    );
    expect(code).toMatch(/HooksPreviewDialog/);
    // the one thing that installs is the dialog's own Install button, as before
    const dialog = read(join(rendererRoot, 'office', 'ui', 'rooms', 'HooksPreviewDialog.tsx'));
    expect([...dialog.matchAll(/externalHooksInstall\(/g)]).toHaveLength(1);
  });

  it('the commands it shows are text to copy: it runs none', () => {
    const model = read(join(sharedRoot, 'setupChecklist.ts'));
    expect(model).toMatch(/INSTALL_COMMAND_WINDOWS/);
    expect(model).not.toMatch(/exec|spawn|child_process|clipboard/);
    const code = read(join(rendererRoot, 'office', 'ui', 'ClaudeCodeSetup.tsx'));
    expect(code).not.toMatch(/exec\(|spawn\(/);
  });
});
