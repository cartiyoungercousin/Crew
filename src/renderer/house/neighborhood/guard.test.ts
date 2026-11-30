// the zero-AI and zero-ledger guard for the bot street and its toys (Crew House)

import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOUSE_BOT_CALLS,
  HOUSE_CREW_FORBIDDEN,
  findDisallowedCrewCalls,
} from '@shared/house/crewAllowList';

const house = resolve(import.meta.dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const sources = [
  ...files(join(house, 'neighborhood')),
  ...files(join(house, 'toys')),
  join(house, 'ui', 'NeighborhoodUi.tsx'),
];
const strip = (src: string): string =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const text = (file: string): string => strip(readFileSync(file, 'utf8'));
const rel = (file: string): string => relative(house, file).replace(/\\/g, '/');
const botsScene = ['botBrain.ts', 'BotResident.ts', 'BotNeighborhood.ts', 'BotHouse.ts'].map((f) =>
  join(house, 'neighborhood', f),
);

describe('the bot street starts nothing and never touches the owner ledger on its own', () => {
  it('there are files to read (the guard is not vacuous)', () => {
    expect(sources.length).toBeGreaterThanOrEqual(20);
    expect(sources.map(rel)).toEqual(
      expect.arrayContaining([
        'neighborhood/BotNeighborhood.ts',
        'neighborhood/repairActions.ts',
        'toys/ToyKit.ts',
        'toys/physics.ts',
        'ui/NeighborhoodUi.tsx',
      ]),
    );
  });

  it('only repairActions.ts touches window.crew, with one call, payFenceRepair', () => {
    const touching = sources.filter((f) => /\bwindow\.crew\b/.test(text(f)));
    expect(touching.map(rel)).toEqual(['neighborhood/repairActions.ts']);
    const calls = [...text(touching[0] as string).matchAll(/window\.crew\.(\w+)/g)].map(
      (m) => m[1],
    );
    expect(calls).toEqual([...HOUSE_BOT_CALLS]);
    for (const file of sources)
      expect(findDisallowedCrewCalls(readFileSync(file, 'utf8')), rel(file)).toEqual([]);
  });

  it('payFenceRepair is called by the toast only, from the confirm dialog confirm', () => {
    const callers = sources.filter(
      (f) => /payFenceRepair\(/.test(text(f)) && !f.endsWith('repairActions.ts'),
    );
    expect(callers.map(rel)).toEqual(['ui/NeighborhoodUi.tsx']);
    const ui = text(callers[0] as string);
    // one call, inside `pay`
    expect(ui.match(/payFenceRepair\(/g)).toHaveLength(1);
    expect(ui).toMatch(/const pay = async/);
    expect(ui).toMatch(/<ConfirmDialog[\s\S]*?onConfirm=\{\(\) => void pay\(\)\}/);
    expect(ui.match(/\bpay\(\)/g)).toHaveLength(1);
    expect(ui).toMatch(/confirmRepair: true/);
    // nothing else on the street can reach it
    for (const f of botsScene) expect(text(f), rel(f)).not.toMatch(/payFenceRepair|repairActions/);
  });

  it('the bots repair with pretend Beans: the scene code imports no economy, ledger, wallet or Beans store', () => {
    for (const f of [...botsScene, ...files(join(house, 'toys')).map((x) => x)]) {
      expect(text(f), rel(f)).not.toMatch(
        /beansStore|shared\/home\/economy|@shared\/home\/economy|ledger|getWallet|onWalletChanged|WalletChip/i,
      );
    }
  });

  it('none names a forbidden call, a ticket or a turn, imports electron or reaches the network', () => {
    for (const file of sources) {
      const code = text(file);
      for (const name of HOUSE_CREW_FORBIDDEN)
        expect(code.includes(name), `${rel(file)} mentions ${name}`).toBe(false);
      expect(code, rel(file)).not.toMatch(
        /mintTicket|spendTicket|startTurn|confirmToken|sendMessage/,
      );
      expect(code, rel(file)).not.toMatch(
        /from ['"]electron['"]|ipcRenderer|child_process|XMLHttpRequest|fetch\(|WebSocket|navigator\.sendBeacon/,
      );
    }
  });

  it('the toys cannot be used indoors or inside a panel (the belt asks the world first)', () => {
    const player = text(join(house, 'player', 'HousePlayer.ts'));
    // the key and the click only reach the toys in first person
    expect(player).toMatch(/this\.mode === 'first' && this\.host\.bots\?\.\(\)\?\.toys\.key\(/);
    expect(player).toMatch(
      /this\.mode === 'first'\s*&&\s*this\.host\.bots\?\.\(\)\?\.toys\.pointerDown\(\)/,
    );
    expect(player).toMatch(
      /!this\.panelFreeze &&[\s\S]*?state\.card === null &&[\s\S]*?!this\.wheelOpen/,
    );
    expect(player).toMatch(/outdoors: this\.outsideNow/);
  });
});
