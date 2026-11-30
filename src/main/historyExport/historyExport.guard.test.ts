import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const srcRoot = resolve(__dirname, '..', '..');
const strip = (code: string) =>
  code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const read = (p: string) => strip(readFileSync(p, 'utf8'));
const filesOf = (dir: string) =>
  readdirSync(dir)
    .filter((n) => /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n))
    .map((n) => ({ name: n, code: read(join(dir, n)) }));

const shared = filesOf(join(srcRoot, 'shared', 'historyExport')).filter(
  (f) => f.name !== 'exportFixture.ts',
);
const main = filesOf(join(srcRoot, 'main', 'historyExport'));
const win = filesOf(join(srcRoot, 'renderer', 'office', 'ui', 'historyExport'));
const all = [...shared, ...main, ...win];

const NO_RUN =
  /mintTicket|mintArmedTicket|mintConfirm|spendTicket|startTurn|\.send\(|buildArgs|ClaudeCodeCLIAdapter|AgentManager|answerApproval|stopAgent|sendMessage|broadcastMessage|startHandoff|startWorkflow|assignTask|rewind\(|createAgent|removeAgent|\bspawn\b|child_process|@anthropic-ai|anthropic\.com/;
const NO_NET =
  /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|window\.open|mailto:|navigator\.share|shell\.openExternal|node:https?|node:net|require\(['"]https?['"]\)/;

describe('the files it means to guard', () => {
  it('finds them (so an empty list is not a vacuous pass)', () => {
    expect(shared.map((f) => f.name)).toEqual(
      expect.arrayContaining([
        'build.ts',
        'phases.ts',
        'mermaid.ts',
        'markdown.ts',
        'html.ts',
        'svg.ts',
        'ipc.ts',
        'render.ts',
      ]),
    );
    expect(main.map((f) => f.name)).toEqual(
      expect.arrayContaining(['historyExportFiles.ts', 'historyExportIpc.ts']),
    );
    expect(win.map((f) => f.name)).toEqual(
      expect.arrayContaining([
        'HistoryExportModal.tsx',
        'exportActions.ts',
        'exportPng.ts',
        'exportState.ts',
      ]),
    );
    for (const f of all) expect(f.code.length, f.name).toBeGreaterThan(20);
  });
});

describe('zero AI, no turn, no network', () => {
  it('nothing starts, answers, sends, mints or spawns anything', () => {
    for (const f of all) expect(f.code, f.name).not.toMatch(NO_RUN);
  });

  it('nothing reaches the network or opens a link', () => {
    for (const f of all) expect(f.code, f.name).not.toMatch(NO_NET);
  });

  it('the shared model is pure: no clock, DOM, Node, Electron, timers or randomness', () => {
    for (const f of shared) {
      expect(f.code, f.name).not.toMatch(
        /Date\.now|performance\.now|Math\.random|setTimeout|setInterval|\bwindow\.|\bdocument\.|from 'node:|from 'electron'|requestAnimationFrame/,
      );
    }
  });

  it('the exported files hold no script, link, remote font or image', () => {
    for (const name of ['html.ts', 'svg.ts']) {
      const code = shared.find((f) => f.name === name)!.code;
      expect(code, name).not.toMatch(
        /<script|<link|<img|<iframe|@import|@font-face|<foreignObject|xlink:href/i,
      );
    }
  });
});

describe('the window: what it may ask main', () => {
  it('calls exactly historyExport.read, save and copyText, each once, and only exportActions.ts touches window.crew', () => {
    const used = win.flatMap((f) =>
      [...f.code.matchAll(/\bwindow\.crew\s*\??\.\s*(\w+(?:\.\w+)?)/g)].map((m) => m[1]!),
    );
    expect(used.sort()).toEqual([
      'historyExport.copyText',
      'historyExport.read',
      'historyExport.save',
    ]);
    for (const f of win)
      if (f.name !== 'exportActions.ts') expect(f.code, f.name).not.toMatch(/\bwindow\.crew\b/);
    expect(win.find((f) => f.name === 'exportActions.ts')!.code).not.toMatch(
      /window\s*\[|=\s*window\.crew\s*[;,)]/,
    );
  });

  it('Save… and Copy are reached from the two buttons only, and only exportPng.ts makes a picture', () => {
    const modal = win.find((f) => f.name === 'HistoryExportModal.tsx')!.code;
    expect(modal.match(/\bsaveExport\(/g)).toHaveLength(1);
    expect(modal.match(/\bcopyExportText\(/g)).toHaveLength(1);
    expect(modal.match(/void act\('(save|copy)'\)/g)).toHaveLength(2);
    for (const f of win) {
      if (f.name === 'exportPng.ts') continue;
      expect(f.code, f.name).not.toMatch(/\.toBlob\(|\.toDataURL\(|getContext\(/);
    }
    // a preview is an image of an SVG: never markup of ours put into the page
    for (const f of win)
      expect(f.code, f.name).not.toMatch(
        /dangerouslySetInnerHTML|innerHTML|srcDoc|document\.write/,
      );
  });

  it('only exportState.ts touches localStorage, and only for its own choices', () => {
    for (const f of win) {
      if (f.name === 'exportState.ts') continue;
      expect(f.code, f.name).not.toMatch(/localStorage|sessionStorage/);
    }
    expect(
      win.find((f) => f.name === 'exportState.ts')!.code.match(/localStorage\.(get|set)Item\(/g),
    ).toHaveLength(2);
  });
});

describe('main: saving only where the owner picked', () => {
  const files = main.find((f) => f.name === 'historyExportFiles.ts')!.code;
  const ipc = main.find((f) => f.name === 'historyExportIpc.ts')!.code;

  it('the decisions file has no Electron, file system or network', () => {
    expect(files).not.toMatch(/electron|node:fs|node:net|node:http|child_process/);
    // it writes only after the dialog answered, and to the path the dialog gave
    expect(files.match(/deps\.write\(/g)).toHaveLength(1);
    expect(files.indexOf('deps.choosePath(')).toBeLessThan(files.indexOf('deps.write('));
    expect(files).toMatch(/deps\.write\(path, checked\.data\)/);
    expect(files).toMatch(/const path = exportPath\(picked, checked\.format\)/);
  });

  it('the handlers write one file through the dialog and nothing else', () => {
    expect(ipc.match(/ipcMain\.handle\(/g)).toHaveLength(3);
    expect(ipc.match(/showSaveDialog\(/g)).toHaveLength(2); // with and without a parent window: one dialog
    expect(ipc.match(/writeFileSync\(/g)).toHaveLength(2);
    expect(ipc).toMatch(/write: \(path, data\) => writeFileSync\(path, data\)/);
    // the other write is the development copy path, behind the dev gate
    expect(ipc).toMatch(
      /const copyPath = deps\.dev\?\.copyPath\(\);[\s\S]*?if \(copyPath !== undefined\) writeFileSync\(copyPath, text/,
    );
    expect(ipc).not.toMatch(
      /appendFile|createWriteStream|mkdirSync|unlink|rmSync|copyFile|rename|openPath|showItemInFolder/,
    );
    expect(ipc.match(/deps\.dev\?\./g)).toHaveLength(2);
  });

  it('the read channel reads: no write, no dialog', () => {
    const block = ipc.slice(
      ipc.indexOf('HISTORY_EXPORT_IPC.read'),
      ipc.indexOf('HISTORY_EXPORT_IPC.save'),
    );
    expect(block).toMatch(/readExportTurns\(/);
    expect(block).not.toMatch(/writeFileSync|showSaveDialog|clipboard/);
  });

  it('the channels are the three of shared/historyExport/ipc.ts', () => {
    const channels = shared.find((f) => f.name === 'ipc.ts')!.code;
    expect([...channels.matchAll(/'history-export:([\w-]+)'/g)].map((m) => m[1])).toEqual([
      'read',
      'save',
      'copy-text',
    ]);
  });
});

describe('the shared wiring', () => {
  it('the preload block has the three calls and no ticket', () => {
    const preload = read(join(srcRoot, 'preload', 'index.ts'));
    const start = preload.indexOf('historyExport: {');
    const block = preload.slice(start, preload.indexOf('},', start));
    expect(block.match(/ipcRenderer\.invoke\(/g)).toHaveLength(3);
    expect(block).not.toMatch(/ticket|Ticket/);
  });

  it('mintTicket( is at exactly 9 sites in ipc.ts (the eight, plus the message queue one), and index.ts adds none', () => {
    const ipc = read(join(srcRoot, 'main', 'ipc.ts'));
    expect(ipc.match(/\bmintTicket\s*\(/g)).toHaveLength(9);
    expect(read(join(srcRoot, 'main', 'index.ts'))).not.toMatch(
      /historyExport[\s\S]{0,80}mintTicket/,
    );
  });

  it('the Run view, its history and the Dashboard only open the window', () => {
    const dir = join(srcRoot, 'renderer', 'office', 'ui');
    for (const [file, calls] of [
      ['runview/RunFlowView.tsx', 1],
      ['runview/RunHistory.tsx', 1],
      ['dashboard/updates/DashTabs.tsx', 1],
    ] as const) {
      const code = read(join(dir, file));
      expect(code.match(/openHistoryExport\(/g), file).toHaveLength(calls);
      expect(code, file).not.toMatch(/historyExport\.(read|save|copyText)/);
    }
  });
});
