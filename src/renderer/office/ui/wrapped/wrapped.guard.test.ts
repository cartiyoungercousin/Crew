// static guard for Crew Wrapped (zero-AI, like src/main/agents/zeroAppAiCalls.test.ts).

import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

// Whole-tree source scans: slow when the machine is busy (full-suite runs).
vi.setConfig({ testTimeout: 60_000 });

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(here, '..', '..', '..', '..');

function strip(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}

function folder(dir: string): Map<string, string> {
  const files = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f));
  return new Map(files.map((f) => [f, strip(readFileSync(join(dir, f), 'utf8'))]));
}

const ui = folder(here);
const shared = folder(join(srcRoot, 'shared', 'wrapped'));
const main = folder(join(srcRoot, 'main', 'wrapped'));
const uiAll = [...ui.values()].join('\n');
const every = [...ui, ...shared, ...main];

const NEVER_START_ANYTHING =
  /sendMessage|broadcastMessage|startHandoff|startWorkflow|retryWorkflowStep|mintTicket|mintArmedTicket|spendTicket|startTurn|assignTask|createTask|updateTask|acceptReview|discardReview|sendBackReview|stopAgent|removeAgent|createAgent|answerApproval|buyItem|upgradeTier|buyLevel|buyDecor/;

describe('what Crew Wrapped is made of', () => {
  it('guards the files it means to (so an empty list is not a vacuous pass)', () => {
    expect(ui.size).toBeGreaterThanOrEqual(9);
    expect(shared.size).toBeGreaterThanOrEqual(8);
    expect(main.size).toBeGreaterThanOrEqual(5);
    for (const [file, text] of every) expect(text.length, file[0]).toBeGreaterThan(20);
    for (const name of ['wrappedActions.ts', 'WrappedModal.tsx', 'cardRender.ts', 'cardExport.ts'])
      expect(ui.has(name), name).toBe(true);
  });
});

describe('the window: what it may ask main', () => {
  it('calls only wrapped.get, saveImage, copyImage, shareSite and shareNative, and only wrappedActions.ts touches window.crew', () => {
    const used = new Set(
      [...uiAll.matchAll(/\bwindow\.crew\s*\??\.\s*(\w+)(?:\s*\??\.\s*(\w+))?/g)].map(
        (m) => `${m[1]}.${m[2]}`,
      ),
    );
    expect([...used].sort()).toEqual([
      'wrapped.copyImage',
      'wrapped.get',
      'wrapped.saveImage',
      'wrapped.shareNative',
      'wrapped.shareSite',
    ]);
    for (const [file, text] of ui) {
      if (file === 'wrappedActions.ts') continue;
      expect(text, `${file} must not touch window.crew`).not.toMatch(/\bwindow\.crew\b/);
    }
    const actions = ui.get('wrappedActions.ts')!;
    for (const name of ['get', 'saveImage', 'copyImage', 'shareSite', 'shareNative'])
      expect(actions.match(new RegExp(`window\\.crew\\.wrapped\\.${name}\\(`, 'g'))).toHaveLength(
        1,
      );
    // and not the dev seed, nor another way into the API
    expect(uiAll).not.toMatch(/devSeed/);
    expect(uiAll).not.toMatch(
      /window\s*\[|\bcrew\s*\[|=\s*window\.crew\s*[;,)]|\{[^}]*\}\s*=\s*window\.crew|ipcRenderer|from\s+['"]electron['"]/,
    );
  });

  it('starts nothing: no turn, message, ticket, review, task, approval or purchase', () => {
    for (const [file, text] of every) expect(text, file[0]).not.toMatch(NEVER_START_ANYTHING);
  });

  it('makes no network request, has no link element, no new window and no web share', () => {
    for (const [file, text] of every) {
      expect(text, file[0]).not.toMatch(
        /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|navigator\.share|navigator\.clipboard|window\.open|mailto:|<a[\s>]|\bhref\b|net\.request|node:https?|node:net\b|child_process|\bspawn\b|@anthropic-ai|anthropic\.com/,
      );
    }
  });

  it('the only web addresses are the two pages of share.ts, and only wrappedIpc.ts hands one to the system', () => {
    for (const [file, text] of every) {
      if (file === 'share.ts') continue;
      expect(text, file).not.toMatch(/https?:\/\//);
      if (file === 'wrappedIpc.ts') continue;
      expect(text, file).not.toMatch(/openExternal|\bshell\./);
    }
    const share = shared.get('share.ts')!;
    // the address is built from `https://${page.host}`
    expect(share).not.toMatch(/https?:\/\/[a-z]/i);
    expect(share.match(/https:\/\/\$\{page\.host\}/g)).toHaveLength(1);
    expect([...share.matchAll(/host: '([^']+)'/g)].map((m) => m[1])).toEqual([
      'x.com',
      'www.linkedin.com',
    ]);
    const ipc = main.get('wrappedIpc.ts')!;
    expect(ipc.match(/shell\.openExternal\(/g)).toHaveLength(1);
    expect(ipc.match(/\bshell\.\w+/g)).toEqual(['shell.openExternal']);
    // the address it opens was built and checked by wrappedShare.ts, never taken from the window
    const site = main.get('wrappedShare.ts')!;
    expect(site).toMatch(/isAllowedShareUrl\(url\)/);
    expect(site).toMatch(/shareUrl\(raw\.target/);
  });

  it('draws with a 2D canvas: no WebGL, no second renderer', () => {
    for (const [file, text] of ui)
      expect(text, file).not.toMatch(
        /WebGLRenderer|getContext\(\s*['"](webgl|webgl2|experimental-webgl)/,
      );
    expect(ui.get('cardRender.ts')!).not.toMatch(/from 'three'/);
    expect(uiAll).not.toMatch(/\bcharacterPortrait\b/); // the face comes through AgentSticker's hook
    expect(uiAll).toMatch(/useCharacterPortrait/);
  });

  it('only cardExport.ts turns the canvas into a picture', () => {
    for (const [file, text] of ui) {
      if (file === 'cardExport.ts') continue;
      expect(text, file).not.toMatch(/\.toDataURL\(|\.toBlob\(|convertToBlob/);
    }
    expect(ui.get('cardExport.ts')!.match(/\.toBlob\(/g)).toHaveLength(1);
  });

  it('only wrappedState.ts touches localStorage (the remembered period, look and shape)', () => {
    for (const [file, text] of ui) {
      if (file === 'wrappedState.ts') continue;
      expect(text, file).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    }
  });
});

describe("saving and copying are the owner's own click", () => {
  const modal = ui.get('WrappedModal.tsx')!;

  it('each action is called once, inside `act`, which only the buttons and the Share menu reach', () => {
    for (const call of ['saveCardPng', 'copyCardPng', 'shareCardToSite', 'shareCardNatively'])
      expect(modal.match(new RegExp(`\\b${call}\\(`, 'g')), call).toHaveLength(1);
    const act = modal.slice(modal.indexOf('const act = async'));
    const body = act.slice(0, act.indexOf('const shareItems'));
    for (const call of ['saveCardPng', 'copyCardPng', 'shareCardToSite', 'shareCardNatively'])
      expect(body, call).toMatch(new RegExp(`await ${call}\\(`));
    const uses = [...modal.matchAll(/void act\('(\w+)'\)/g)].map((m) => m[1]);
    expect(uses.sort()).toEqual(['copy', 'instagram', 'linkedin', 'native', 'save', 'x']);
    expect(modal).toMatch(/onClick=\{\(\) => void act\('copy'\)\}/);
    expect(modal).toMatch(/onClick=\{\(\) => void act\('save'\)\}/);
    expect(modal.match(/onSelect: \(\) => void act\(/g)).toHaveLength(4);
    // nothing else imports the actions: no effect, timer or shortcut can save, copy or share a
    // picture
    for (const [file, text] of ui) {
      if (file === 'WrappedModal.tsx' || file === 'wrappedActions.ts') continue;
      expect(text, file).not.toMatch(/saveCardPng|copyCardPng|shareCardToSite|shareCardNatively/);
    }
    // the Post to... line is built from the card's numbers only (shareText), never from names
    expect(modal).toMatch(/shareText\(model\)/);
  });

  it('opening the window and changing a choice read and draw only', () => {
    for (const name of [
      'wrappedState.ts',
      'WrappedHost.tsx',
      'useWrappedBundle.ts',
      'cardRender.ts',
    ]) {
      expect(ui.get(name)!, name).not.toMatch(/saveCardPng|copyCardPng|saveImage|copyImage/);
    }
    // the read is the only call the hook makes
    expect(ui.get('useWrappedBundle.ts')!).toMatch(/readWrapped\(/);
  });
});

describe('the Wallet preview and the toolbar button only open the window', () => {
  it('the preview draws small, makes no picture and calls nothing but the read', () => {
    const preview = ui.get('WrappedPreview.tsx')!;
    expect(preview).toMatch(/previewWidth/);
    expect(preview).toMatch(/useWrappedBundle\(/);
    expect(preview).not.toMatch(
      /canvasToPng|saveCardPng|copyCardPng|shareCard|toBlob|window\.crew/,
    );
    expect(preview.match(/onClick=\{openWrapped\}/g)).toHaveLength(3); // the card, Open Wrapped and Share...
  });

  it('the top bar button calls openWrapped and nothing else', () => {
    const hud = strip(readFileSync(join(srcRoot, 'renderer', 'office', 'ui', 'Hud.tsx'), 'utf8'));
    const button = hud.slice(hud.indexOf('className="ghost hud-wrapped"') - 80);
    expect(button.slice(0, 500)).toMatch(/onClick=\{openWrapped\}/);
    expect(hud.match(/\bopenWrapped\b/g)).toHaveLength(2); // the import and the one use
    expect(hud).toMatch(/\{!quiet && <span>Wrapped<\/span>\}/); // icon only from the first density step
  });
});

describe('the model and the main side', () => {
  it('the shared model is pure: no clock, randomness, DOM, Node or Electron', () => {
    for (const [file, text] of shared) {
      expect(text, file).not.toMatch(
        /Date\.now|Math\.random|\bwindow\b|\bdocument\b|\bprocess\.|require\(|from 'node:|from 'electron'|setTimeout|setInterval|requestAnimationFrame|from '\.\.\/\.\.\/(renderer|main)/,
      );
    }
  });

  it('the main side only reads, and only the IPC file touches Electron, the dialog, the clipboard and the disk', () => {
    for (const [file, text] of main) {
      if (file === 'wrappedIpc.ts') continue;
      expect(text, file).not.toMatch(/from 'electron'|dialog\.|clipboard\./);
    }
    const ipc = main.get('wrappedIpc.ts')!;
    expect(ipc.match(/dialog\.showSaveDialog/g)).toHaveLength(2);
    // the picked path, the dev stand-in for the clipboard, and the share menu's own temp copy
    expect(ipc.match(/writeFileSync\(/g)).toHaveLength(3);
    expect(ipc.match(/clipboard\.write\(/g)).toHaveLength(1);
    expect(ipc.match(/new ShareMenu\(/g)).toHaveLength(1);
    expect(ipc).toMatch(/join\(app\.getPath\('userData'\), SHARE_TEMP\)/);
    expect(ipc.match(/rmSync\(/g)!.length).toBeGreaterThanOrEqual(2);
    expect(ipc).toMatch(/app\.once\('will-quit', purgeShareTemp\)/);
    // the handlers: the read, the four clicks, and the dev seed behind its gate
    const channels = [...ipc.matchAll(/ipcMain\.handle\(\s*WRAPPED_IPC\.(\w+)/g)].map((m) => m[1]);
    expect(channels.sort()).toEqual([
      'copyImage',
      'devSeed',
      'get',
      'saveImage',
      'shareNative',
      'shareSite',
    ]);
    expect(ipc).toMatch(/if \(deps\.dev\) \{[\s\S]*WRAPPED_IPC\.devSeed/);
  });

  it('the service and the SQL reads write nothing', () => {
    expect(main.get('WrappedService.ts')!).not.toMatch(/\.run\(|INSERT|UPDATE|DELETE|\.exec\(/);
    const sql = strip(readFileSync(join(srcRoot, 'main', 'storage', 'wrapped.ts'), 'utf8'));
    expect(sql).not.toMatch(/\.run\(|INSERT|UPDATE |DELETE|\.exec\(|DROP/);
    expect(sql.match(/SELECT/g)).toHaveLength(2);
  });

  it('the lifetime archive (migration 21) is written only by RunRecorder and the dev seed, and keeps no file path', () => {
    const writers = ['archiveWrappedRows', 'deleteWrappedArchive', 'pruneWrappedArchive'];
    const users: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, name.name);
        if (name.isDirectory()) walk(full);
        else if (/\.tsx?$/.test(name.name) && !/\.test\.tsx?$/.test(name.name)) {
          const text = strip(readFileSync(full, 'utf8'));
          if (writers.some((w) => new RegExp(`\\b${w}\\(`).test(text))) users.push(name.name);
        }
      }
    };
    walk(srcRoot);
    expect(users.sort()).toEqual(['RunRecorder.ts', 'wrappedArchive.ts', 'wrappedDev.ts']);
    const archive = strip(
      readFileSync(join(srcRoot, 'main', 'storage', 'wrappedArchive.ts'), 'utf8'),
    );
    expect(archive).toMatch(/toArchived\(row\)/); // every kept row goes through the fingerprinting
    expect(main.get('WrappedService.ts')!).not.toMatch(/wrappedArchive/);
  });

  it('the dev seed exists only behind CREW_WRAPPED_DEV in an unpackaged run, and is wired through that gate alone', () => {
    const dev = main.get('wrappedDev.ts')!;
    expect(dev).toMatch(/packaged \|\| env\['CREW_WRAPPED_DEV'\] !== '1'\) return null/);
    const index = strip(readFileSync(join(srcRoot, 'main', 'index.ts'), 'utf8'));
    expect(index).toMatch(/wrappedDevEnv\(app\.isPackaged\)/);
    expect(index.match(/seedWrappedHistory\(/g)).toHaveLength(1);
    expect(index.match(/registerWrappedIpc\(/g)).toHaveLength(1);
  });

  it('the preload block mints nothing and offers exactly the six calls', () => {
    const preload = strip(readFileSync(join(srcRoot, 'preload', 'index.ts'), 'utf8'));
    const block = preload.slice(preload.indexOf('wrapped: {'));
    const body = block.slice(0, block.indexOf('\n  },'));
    expect([...body.matchAll(/^\s{4}(\w+):/gm)].map((m) => m[1])).toEqual([
      'get',
      'saveImage',
      'copyImage',
      'shareSite',
      'shareNative',
      'devSeed',
    ]);
    expect(body).not.toMatch(/ticket|mint|confirm/i);
  });
});

describe('words', () => {
  it('say nothing about licences, and never promise a number the data does not hold', () => {
    for (const [file, text] of every) {
      expect(text, file[0]).not.toMatch(/licen[cs]e/i);
      // no money: Crew has no prices
      expect(text, file[0]).not.toMatch(/\$\d|\bUSD\b|\bcost\s+(of|in)\b|\bdollars?\b/i);
    }
  });
});
