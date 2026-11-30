// Static guard for the message queue (zero-AI, like src/main/agents/zeroAppAiCalls.test.ts).

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const main = join(here, '..');
const shared = join(here, '..', '..', 'shared', 'queue');

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}
const read = (path: string): string => strip(readFileSync(path, 'utf8'));
const files = (dir: string): { name: string; code: string }[] =>
  readdirSync(dir)
    .filter((f) => /\.ts$/.test(f) && !/\.test\.ts$/.test(f) && f !== 'queueTestKit.ts')
    .map((f) => ({ name: f, code: read(join(dir, f)) }));

function method(code: string, name: string): string {
  const start = code.search(
    new RegExp(`\\n {2}(?:private |public )?(?:readonly )?${name}\\b[^\\n]*[({=]`),
  );
  expect(start, `${name} exists`).toBeGreaterThanOrEqual(0);
  const rest = code.slice(start + 1);
  const next = rest
    .slice(1)
    .search(/\n {2}(?:private |public |readonly )?[a-zA-Z]+\(|\n {2}\/\*\*|\n {2}\/\/ ---/);
  const body = next < 0 ? rest : rest.slice(0, next + 1);
  expect(body.length, `${name} is not empty`).toBeGreaterThan(60);
  return body;
}

const service = read(join(here, 'QueueService.ts'));
const ipcQueue = read(join(here, 'queueIpc.ts'));
const FORBIDDEN =
  /mintTicket|mintArmedTicket|\.send\(\s*\{|ClaudeCodeCLIAdapter|child_process|\bspawn\b|buildArgs|\bfetch\s*\(|node:https?|node:net\b|net\.request|WebSocket|@anthropic-ai|\bstdin\b/;

describe('the queue code can neither mint authority nor reach a model or the network', () => {
  it('guards the files it means to', () => {
    expect(
      files(here)
        .map((f) => f.name)
        .sort(),
    ).toEqual(['QueueService.ts', 'queueIpc.ts']);
    expect(
      files(shared)
        .map((f) => f.name)
        .sort(),
    ).toEqual(['evaluate.ts', 'ipc.ts', 'model.ts', 'text.ts', 'types.ts', 'validate.ts']);
    expect(service.length).toBeGreaterThan(5000);
  });

  it('QueueService, queueIpc, the storage and the shared model never mint, spawn, fetch or call an adapter', () => {
    for (const f of [...files(here), ...files(shared)])
      expect(f.code, f.name).not.toMatch(FORBIDDEN);
    expect(read(join(main, 'storage', 'queue.ts'))).not.toMatch(FORBIDDEN);
  });

  it('the shared model is pure: no Node, no Electron, no clock of its own, no timers', () => {
    for (const f of files(shared)) {
      expect(f.code, f.name).not.toMatch(
        /from 'node:|from 'electron'|\brequire\s*\(|setTimeout|setInterval|Date\.now|new Date\(\)|startTurn|AgentManager/,
      );
    }
  });

  it('it only imports the ticket peek and the Ticket type, never mintTicket / spendTicket', () => {
    const imports = [...service.matchAll(/import[^;]*from '(\.\.\/agents\/tickets)'/g)];
    expect(imports).toHaveLength(1);
    expect(imports[0]![0]).toMatch(/ticketUnspent/);
    expect(service).not.toMatch(/spendTicket|mintTicket|mintArmedTicket|ticketKind|ticketReason/);
    expect(service).not.toMatch(/from '\.\.\/agents\/AgentManager'|from '\.\.\/agents\/cli/);
  });

  it('only index.ts and ipc.ts know the service, and only to wire it (index.ts never calls an owner gesture)', () => {
    const index = read(join(main, 'index.ts'));
    expect(index.match(/new QueueService\(/g)).toHaveLength(1);
    expect(index).not.toMatch(
      /queue\??\.(enqueue|duplicate|runNow|sendNow|resume|remove|update|move|pause|reorder|pin)\b/,
    );
    const calls = [...index.matchAll(/queue\??\.(\w+)\(/g)].map((m) => m[1]);
    expect(new Set(calls)).toEqual(
      new Set(['start', 'handleEvent', 'agentsChanged', 'wake', 'dispose', 'snapshot']),
    );
    const importers = readdirSync(main)
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .filter((f) => /from '\.\/queue\/QueueService'/.test(read(join(main, f))));
    expect(importers.sort()).toEqual(['index.ts', 'ipc.ts']);
  });
});

describe('startTurn is reached from one place, with the item’s own ticket, spent once', () => {
  it('startTurn( appears once in the service, in startItem', () => {
    expect(service.match(/\bstartTurn\s*\(/g)).toHaveLength(2); // the interface method and the one call
    expect(method(service, 'startItem')).toMatch(/this\.options\.agents\.startTurn\(/);
    expect(service.match(/this\.options\.agents\.startTurn\(/g)).toHaveLength(1);
  });

  it('startItem takes the ticket out of the map and marks the item running BEFORE the call, and passes only that ticket', () => {
    const body = method(service, 'startItem');
    const take = body.indexOf('this.tickets.delete(item.id)');
    const running = body.indexOf("item.status = 'running'");
    const call = body.indexOf('this.options.agents.startTurn(');
    expect(take).toBeGreaterThan(-1);
    expect(take).toBeLessThan(call);
    expect(running).toBeLessThan(call);
    expect(body).toMatch(/startTurn\(item\.agentId, item\.text, ticket\)/);
    expect(body).toMatch(/const ticket = this\.tickets\.get\(item\.id\)/);
    // it is only ever reached from the look (reconcileAgent), and only for the one item the
    // evaluator chose
    expect(service.match(/this\.startItem\(/g)).toHaveLength(1);
    expect(method(service, 'reconcileAgent')).toMatch(
      /if \(plan\.start\)[\s\S]*this\.startItem\(item\)/,
    );
  });

  it('a refused start fails the item and pauses the queue; nothing retries', () => {
    const body = method(service, 'startItem');
    expect(body).toMatch(/this\.failStart\(item, result\.error, true\)/);
    expect(method(service, 'failStart')).toMatch(/this\.pauseFor\(/);
    expect(service).not.toMatch(/retry|setInterval/i);
  });

  it('tickets enter the map in five places only: enqueue, duplicate, runNow, sendNow, resume, each after the door check', () => {
    const sets = [...service.matchAll(/this\.tickets\.set\(/g)];
    expect(sets).toHaveLength(5);
    for (const name of ['enqueue', 'duplicate', 'runNow', 'sendNow']) {
      const body = method(service, name);
      expect(body, name).toMatch(/this\.acceptTicket\(ticket\)/);
      expect(body.match(/this\.tickets\.set\(/g), name).toHaveLength(1);
      expect(body.indexOf('this.acceptTicket('), name).toBeLessThan(
        body.indexOf('this.tickets.set('),
      );
    }
    const resume = method(service, 'resume');
    expect(resume).toMatch(/ticketUnspent\(ticket\)/);
    expect(resume).toMatch(/this\.accepted\.has\(/);
    expect(resume.match(/this\.tickets\.set\(/g)).toHaveLength(1);
  });

  it('the door refuses a forged, spent or reused ticket', () => {
    const body = method(service, 'acceptTicket');
    expect(body).toMatch(/ticketUnspent\(ticket\)/);
    expect(body).toMatch(/this\.accepted\.has\(/);
    expect(body).toMatch(/this\.accepted\.add\(/);
  });
});

describe('no item makes another item', () => {
  it('items are made by create() only, and create() is called from enqueue, duplicate and sendNow only', () => {
    expect(service.match(/\bmakeItem\(/g)).toHaveLength(1);
    expect(method(service, 'create')).toMatch(/makeItem\(/);
    const callers = [...service.matchAll(/this\.create\(/g)];
    expect(callers).toHaveLength(3);
    for (const name of ['enqueue', 'duplicate', 'sendNow']) {
      expect(method(service, name), name).toMatch(/this\.create\(/);
    }
  });

  it('events, turn ends, the look, timers and the clock never create, enqueue, duplicate or send', () => {
    for (const name of [
      'handleEvent',
      'agentsChanged',
      'wake',
      'turnEnded',
      'finishRun',
      'reconcile',
      'reconcileAgent',
      'startItem',
      'failStart',
      'advanceClock',
      'tick',
      'requestEval',
      'rearm',
    ]) {
      expect(method(service, name), name).not.toMatch(
        /this\.create\(|\.enqueue\(|\.duplicate\(|\.sendNow\(|makeItem\(|this\.tickets\.set\(|acceptTicket|mintTicket/,
      );
    }
  });

  it('what a model writes never reaches an item: the service reads outcomes and test results, no message text', () => {
    expect(service).not.toMatch(/message_delta|message_done|payload\.text|userMessage|\.reply\b/);
    const events = method(service, 'handleEvent');
    expect(events).not.toMatch(/payload\.(text|message|userMessage)/);
  });
});

describe('the IPC: one mint site in ipc.ts, five owner clicks that get a ticket', () => {
  it('ipc.ts has the queue’s single mintTicket(‘queue-item’) inside the registerQueueIpc call and nowhere else', () => {
    const ipc = read(join(main, 'ipc.ts'));
    expect(ipc.match(/mintTicket\('queue-item'\)/g)).toHaveLength(1);
    const call = ipc.slice(
      ipc.indexOf('registerQueueIpc({'),
      ipc.indexOf('registerQueueIpc({') + 200,
    );
    expect(call).toMatch(/mint: \(\) => mintTicket\('queue-item'\)/);
    expect(ipc.match(/\bmintTicket\s*\(/g)).toHaveLength(9);
  });

  it('queueIpc.ts calls mint() in exactly the five gesture handlers, one ticket each (resume: one per waiting message)', () => {
    const handlers = ipcQueue.split('ipcMain.handle(').slice(1);
    const minting = handlers
      .filter((h) => /\bmint\(\)/.test(h))
      .map((h) => /QUEUE_IPC\.(\w+)/.exec(h)![1]);
    expect(minting.sort()).toEqual(['duplicate', 'enqueue', 'resume', 'runNow', 'sendNow']);
    for (const h of handlers) {
      const name = /QUEUE_IPC\.(\w+)/.exec(h)![1]!;
      const count = h.match(/\bmint\(\)/g)?.length ?? 0;
      expect(count, name).toBe(
        ['duplicate', 'enqueue', 'runNow', 'sendNow', 'resume'].includes(name) ? 1 : 0,
      );
    }
    expect(ipcQueue).toMatch(
      /Array\.from\(\{ length: queue\.needsResume\(agentId\) \}, \(\) => mint\(\)\)/,
    );
    // validation happens before the ticket is made for enqueue and send-now
    const enqueue = handlers.find((h) => /QUEUE_IPC\.enqueue/.test(h))!;
    expect(enqueue.indexOf('parseQueueText')).toBeLessThan(enqueue.indexOf('mint()'));
  });

  it('no queue IPC handler starts a turn, stops an agent, or answers an approval', () => {
    expect(ipcQueue).not.toMatch(
      /startTurn|\.stop\(|answerApproval|createAgent|removeAgent|sendMessage/,
    );
  });
});
