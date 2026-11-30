// Guards for deliverable requests: asking an agent for a file is the user's own Send, never Crew's
// idea.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const srcRoot = join(__dirname, '..', '..');
const strip = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const read = (p: string) => strip(readFileSync(p, 'utf8'));
const sources = (dir: string): { name: string; code: string }[] =>
  readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
    .map((f) => ({ name: f, code: read(join(dir, f)) }));

const mainFiles = sources(join(srcRoot, 'main', 'deliverableRequests'));
const sharedFiles = sources(join(srcRoot, 'shared', 'deliverableRequests'));
const rendererFiles = sources(join(srcRoot, 'renderer', 'office', 'ui', 'deliverableRequests'));
const storage = read(join(srcRoot, 'main', 'storage', 'deliverableRequests.ts'));
const store = read(join(srcRoot, 'renderer', 'shared', 'deliverableRequestsStore.ts'));

const FORBIDDEN =
  /mintTicket|mintArmedTicket|mintConfirm|spendTicket|startTurn|buildArgs|ClaudeCodeCLIAdapter|AgentManager|answerApproval|stopAgent|broadcastMessage|startHandoff|startWorkflow|assignTask|\bspawn\b|execFile|child_process|\bfetch\s*\(|XMLHttpRequest|WebSocket|node:https?|node:net\b|net\.request|@anthropic-ai|anthropic\.com|\beval\s*\(|new Function\s*\(|dangerouslySetInnerHTML|innerHTML/;

describe('deliverable requests start nothing by themselves', () => {
  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect(mainFiles.map((f) => f.name).sort()).toEqual([
      'DeliverableRequestService.ts',
      'deliverableRequestsIpc.ts',
    ]);
    expect(sharedFiles.map((f) => f.name).sort()).toEqual(['ipc.ts', 'model.ts', 'types.ts']);
    expect(rendererFiles.map((f) => f.name).sort()).toEqual([
      'RequestButton.tsx',
      'RequestDialog.tsx',
      'RequestToasts.tsx',
      'RequestsSection.tsx',
      'index.ts',
      'requestActions.ts',
      'requestDialogState.ts',
      'typeIcons.ts',
    ]);
    expect(
      mainFiles.find((f) => f.name === 'DeliverableRequestService.ts')!.code.length,
    ).toBeGreaterThan(5000);
  });

  it('no request file mints a ticket, starts a turn, answers, fetches or spawns', () => {
    for (const f of [...mainFiles, ...sharedFiles, ...rendererFiles]) {
      expect(f.code, f.name).not.toMatch(FORBIDDEN);
    }
    expect(storage).not.toMatch(FORBIDDEN);
    expect(store).not.toMatch(FORBIDDEN);
  });

  it('main imports no ticket and no agent manager, and has no clock of its own', () => {
    for (const f of mainFiles) {
      expect(f.code, f.name).not.toMatch(/agents\/tickets|AgentManager|\bsendMessage\b/);
    }
    const service = mainFiles.find((f) => f.name === 'DeliverableRequestService.ts')!.code;
    // time comes only from the injected clock and scheduler
    expect(service).not.toMatch(/(?<!scheduler\.)\bsetTimeout\s*\(|\bsetInterval\s*\(/);
    expect(service).toMatch(/this\.options\.scheduler\.setTimeout\(/);
    expect(service.match(/Date\.now/g) ?? []).toHaveLength(1);
  });

  it('the shared modules are plain functions: no Node, no Electron, no DOM, no clock, no randomness', () => {
    for (const f of sharedFiles) {
      expect(f.code, f.name).not.toMatch(
        /from 'node:|from 'electron'|\brequire\s*\(|\bwindow\.|\bdocument\.|Date\.now|performance\.now|Math\.random|setTimeout|setInterval|new Date\(\)/,
      );
    }
  });

  it('the window code reaches main through one file, and only the request API', () => {
    const calls = new Set<string>();
    for (const f of rendererFiles) {
      for (const m of f.code.matchAll(/window\.crew\s*\.\s*(\w+)/g)) calls.add(m[1]!);
      if (f.name !== 'requestActions.ts') expect(f.code, f.name).not.toMatch(/window\.crew\b/);
    }
    expect([...calls]).toEqual(['deliverableRequests']);
    const actions = rendererFiles.find((f) => f.name === 'requestActions.ts')!.code;
    expect(new Set([...actions.matchAll(/api\(\)\.(\w+)\(/g)].map((m) => m[1]))).toEqual(
      new Set([
        'create',
        'markSent',
        'reassign',
        'update',
        'cancel',
        'remove',
        'markDelivered',
        'reopen',
      ]),
    );
  });

  it('the only message a request sends goes through the chat send path, from two owner-click functions in one file', () => {
    for (const f of rendererFiles) {
      expect(f.code, f.name).not.toMatch(
        /window\.crew\.(sendMessage|queue)\b|enqueueMessage|stopAndSend/,
      );
    }
    const importers = rendererFiles.filter((f) => /\bsendText\b/.test(f.code)).map((f) => f.name);
    expect(importers).toEqual(['requestActions.ts']);
    const actions = rendererFiles.find((f) => f.name === 'requestActions.ts')!.code;
    expect(actions.match(/\bsendText\(/g)).toHaveLength(2);
    expect(actions).toMatch(/export async function submitRequest/);
    expect(actions).toMatch(/export async function reassignRequest/);
    // the two callers are buttons: the form's Send and the reassign panel's confirm
    const dialog = rendererFiles.find((f) => f.name === 'RequestDialog.tsx')!.code;
    expect(dialog.match(/\bsubmitRequest\(/g)).toHaveLength(1);
    expect(dialog).toMatch(/onSubmit=/);
    const section = rendererFiles.find((f) => f.name === 'RequestsSection.tsx')!.code;
    expect(section.match(/\breassignRequest\(/g)).toHaveLength(1);
    // the notice, the list's other buttons and the page header never send anything
    for (const name of ['RequestToasts.tsx', 'RequestButton.tsx']) {
      expect(rendererFiles.find((f) => f.name === name)!.code).not.toMatch(
        /submitRequest|reassignRequest|sendText/,
      );
    }
  });

  it('the chat folder still has exactly one sendMessage call, and mintTicket( has the same call sites in ipc.ts', () => {
    const sendDraft = read(join(srcRoot, 'renderer', 'office', 'ui', 'chat', 'sendDraft.ts'));
    expect(sendDraft.match(/window\.crew\.sendMessage\(/g)).toHaveLength(1);
    const ipc = read(join(srcRoot, 'main', 'ipc.ts'));
    expect(ipc.match(/\bmintTicket\s*\(/g)).toHaveLength(9);
  });

  it('the hooks into other code are small: one reconcile on the deliverables change, one service, one registration', () => {
    const index = read(join(srcRoot, 'main', 'index.ts'));
    expect(index.match(/deliverableRequests\?\.reconcile\(/g)).toHaveLength(1);
    expect(index.match(/new DeliverableRequestService\(/g)).toHaveLength(1);
    expect(index.match(/registerDeliverableRequestsIpc\(/g)).toHaveLength(1);
    // the notice is mounted once in each interface
    for (const rel of [
      ['renderer', 'office', 'App.tsx'],
      ['renderer', 'office', 'pro', 'ProApp.tsx'],
    ]) {
      expect(read(join(srcRoot, ...rel)).match(/<RequestToasts \/>/g)).toHaveLength(1);
    }
  });

  it('the notice stays quiet in focus mode and while the Deliverables view is in front', () => {
    const toast = rendererFiles.find((f) => f.name === 'RequestToasts.tsx')!.code;
    expect(toast).toMatch(/useFocusMode\(\)/);
    expect(toast).toMatch(/focusRef\.current \|\| getView\(\) === 'deliverables'/);
    // a calm card: no sound
    expect(toast).not.toMatch(/Audio|play\(|sfx|sound/i);
  });
});
