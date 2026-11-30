import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOUSE_CREW_ALLOWLIST,
  HOUSE_CREW_FORBIDDEN,
  HOUSE_HOME_WRITES,
  findDisallowedCrewCalls,
} from '@shared/house/crewAllowList';

const house = resolve(import.meta.dirname, '..');
const buildDir = join(house, 'build');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const ui = ['BuildHud', 'CatalogDrawer', 'HousePanel', 'ComfortMeter', 'ConfirmDialog'].map((n) =>
  join(house, 'ui', `${n}.tsx`),
);
const camera = join(house, 'camera', 'BuildCamera.ts');
const sources = [...files(buildDir), ...ui, camera];
const text = (file: string): string => stripComments(readFileSync(file, 'utf8'));
const rel = (file: string): string => relative(house, file).replace(/\\/g, '/');

describe('build mode, the shop and the House panel start nothing', () => {
  it('there are files to read (the guard is not vacuous)', () => {
    expect(sources.length).toBeGreaterThan(18);
    expect(sources.map(rel)).toEqual(
      expect.arrayContaining([
        'build/BuildMode.ts',
        'build/homeActions.ts',
        'ui/CatalogDrawer.tsx',
        'ui/HousePanel.tsx',
      ]),
    );
  });

  it('every window.crew call in them is on the house allow-list', () => {
    for (const file of sources) {
      expect(findDisallowedCrewCalls(readFileSync(file, 'utf8')), rel(file)).toEqual([]);
    }
  });

  it('only homeActions.ts touches window.crew, and only for the six home write calls', () => {
    const users = sources.filter((f) => /\bwindow\.crew\b/.test(text(f)));
    expect(users.map(rel)).toEqual(['build/homeActions.ts']);
    const used = [...text(join(buildDir, 'homeActions.ts')).matchAll(/window\.crew\.(\w+)/g)]
      .map((m) => m[1])
      .sort();
    expect(used).toEqual([...HOUSE_HOME_WRITES].sort());
    for (const name of used) expect(HOUSE_CREW_ALLOWLIST as readonly string[]).toContain(name);
  });

  it('no file names a forbidden call, imports electron, reaches the network or says always-allow', () => {
    for (const file of sources) {
      const code = text(file);
      for (const name of HOUSE_CREW_FORBIDDEN) {
        expect(code.includes(name), `${rel(file)} mentions ${name}`).toBe(false);
      }
      expect(code, rel(file)).not.toMatch(
        /from ['"]electron['"]|ipcRenderer|child_process|XMLHttpRequest|fetch\(|WebSocket/,
      );
      expect(code, rel(file)).not.toMatch(
        /allow_always|alwaysAllow|listAlwaysAllow|revokeAlwaysAllow|answerApproval/,
      );
    }
  });
});

describe('spending is always a confirmed owner action', () => {
  const calls = (file: string, name: string): number =>
    [...text(file).matchAll(new RegExp(`\\b${name}\\(`, 'g'))].length;

  it('build mode never buys, upgrades or buys an expansion (the drawer and the panel do, after a confirm)', () => {
    const mode = join(buildDir, 'BuildMode.ts');
    for (const name of ['buyItem', 'upgradeTier', 'buyExpansion']) {
      expect(calls(mode, name), `BuildMode ${name}`).toBe(0);
    }
    // what it may call: save, pin, reset
    expect(calls(mode, 'saveLayout')).toBeGreaterThan(0);
    expect(calls(mode, 'pinWorkSpot')).toBeGreaterThan(0);
  });

  it('buyItem is called only by the catalog drawer, and only inside its purchase flow with a PurchaseConfirm', () => {
    const callers = sources.filter((f) => !f.endsWith('homeActions.ts') && calls(f, 'buyItem') > 0);
    expect(callers.map(rel)).toEqual(['ui/CatalogDrawer.tsx']);
    const drawer = text(join(house, 'ui', 'CatalogDrawer.tsx'));
    expect(drawer).toMatch(/PurchaseConfirm/);
    expect(drawer).toMatch(/confirmCopy\(/);
    // the call sits in `buy`, which only the confirm's button runs
    expect(drawer).toMatch(/onConfirm=\{onBuy\}/);
    expect(drawer).toMatch(/const buy = async/);
  });

  it('the upgrade and the expansion are only called by the controller, which the House panel reaches after a ConfirmDialog', () => {
    const controller = join(house, 'HouseController.ts');
    const callers = [...sources, controller].filter(
      (f) =>
        !f.endsWith('homeActions.ts') &&
        (calls(f, 'upgradeTier') > 0 || calls(f, 'buyExpansion') > 0),
    );
    expect(callers.map(rel).sort()).toEqual(['HouseController.ts', 'ui/HousePanel.tsx']);
    const panel = text(join(house, 'ui', 'HousePanel.tsx'));
    // the panel never imports the calls: it asks the controller, from the confirm's handler
    expect(panel).not.toMatch(/homeActions/);
    expect(panel).toMatch(/ConfirmDialog/);
    expect(panel).toMatch(/onConfirm=\{\(\) => void confirmUpgrade\(\)\}/);
    expect(panel).toMatch(/onConfirm=\{\(\) => void confirmSlot\(\)\}/);
    expect(panel).toMatch(/Costs \$\{formatBeans\(preview\.price\)\} Beans\. You have/);
    // the upgrade button opens the confirm (it never calls upgradeTo itself)
    expect(panel).toMatch(/setPending\(\{ kind: 'upgrade'/);
  });

  it('a room is put back only from the reset confirm', () => {
    const hud = text(join(house, 'ui', 'BuildHud.tsx'));
    expect(hud).toMatch(/confirmReset/);
    expect(hud).toMatch(/onConfirm=\{\(\) =>\s*void controller\.build\.resetRoom/);
    expect(calls(join(buildDir, 'BuildMode.ts'), 'resetRoom')).toBeGreaterThan(0);
  });

  it('leaving with edits asks first, and a destructive confirm never answers Enter by itself', () => {
    const dialog = text(join(house, 'ui', 'ConfirmDialog.tsx'));
    expect(dialog).toMatch(/if \(cur\.danger\) return;/);
    expect(dialog).toMatch(/autoFocus=\{p\.messageOnly \|\| p\.danger\}/);
    const mode = text(join(buildDir, 'BuildMode.ts'));
    expect(mode).toMatch(
      /if \(this\.session\?\.dirty\) this\.store\.set\(\{ confirmLeave: true \}\)/,
    );
  });
});

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
}
