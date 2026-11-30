import { readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOUSE_CREW_ALLOWLIST,
  HOUSE_CREW_FORBIDDEN,
  findDisallowedCrewCalls,
} from '@shared/house/crewAllowList';

const house = resolve(import.meta.dirname, '..');
const playerDir = join(house, 'player');

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? files(join(dir, e.name))
      : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)
        ? [join(dir, e.name)]
        : [],
  );
}

const sources = [...files(playerDir), join(house, 'ui', 'PlayerHud.tsx')];

describe('the first-person player starts nothing', () => {
  it('there are player files to read (the guard is not vacuous)', () => {
    expect(sources.length).toBeGreaterThan(10);
  });

  it('every window.crew call in the player and its HUD is on the house allow-list', () => {
    for (const file of sources) {
      expect(findDisallowedCrewCalls(readFileSync(file, 'utf8')), relative(house, file)).toEqual(
        [],
      );
    }
  });

  it('only actions.ts touches window.crew at all, and only for the three calls', () => {
    const users = sources.filter((f) =>
      /\bwindow\.crew\b/.test(stripComments(readFileSync(f, 'utf8'))),
    );
    expect(users.map((f) => relative(house, f).replace(/\\/g, '/'))).toEqual(['player/actions.ts']);
    const code = stripComments(readFileSync(join(playerDir, 'actions.ts'), 'utf8'));
    const used = [...code.matchAll(/window\.crew\.(\w+)/g)].map((m) => m[1]).sort();
    expect(used).toEqual(['answerApproval', 'focusAgentInOffice', 'setViewMode']);
    for (const name of used) expect(HOUSE_CREW_ALLOWLIST as readonly string[]).toContain(name);
  });

  it('an approval answered from the house is allow-once or deny: there is no always-allow', () => {
    const actions = readFileSync(join(playerDir, 'actions.ts'), 'utf8');
    expect(actions).toMatch(/export type HouseDecision = 'allow_once' \| 'deny';/);
    for (const file of sources) {
      const code = stripComments(readFileSync(file, 'utf8'));
      expect(code, relative(house, file)).not.toMatch(
        /allow_always|alwaysAllow|listAlwaysAllow|revokeAlwaysAllow/,
      );
    }
  });

  it('no player file names a forbidden call, imports electron or sends the owner anywhere else', () => {
    for (const file of sources) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const name of HOUSE_CREW_FORBIDDEN) {
        expect(code.includes(name), `${relative(house, file)} mentions ${name}`).toBe(false);
      }
      expect(code, relative(house, file)).not.toMatch(
        /from ['"]electron['"]|ipcRenderer|child_process|XMLHttpRequest|fetch\(/,
      );
    }
  });

  it('the HUD and the player send nothing: talking to an agent opens the chat panel (its own guard), the approval card answers allow-once or deny', () => {
    const hud = stripComments(readFileSync(join(house, 'ui', 'PlayerHud.tsx'), 'utf8'));
    expect(hud).toMatch(/openInOffice/);
    expect(hud).toMatch(/answerApproval\(agentId, first\.requestId, decision\)/);
    expect(hud).not.toMatch(/sendMessage|startTurn|<textarea|<input/);
    for (const file of sources) {
      expect(stripComments(readFileSync(file, 'utf8')), relative(house, file)).not.toMatch(
        /sendMessage|sendChat|chatActions/,
      );
    }
    // E on an agent opens the panel through the host; the player has no card of its own for it
    const player = stripComments(readFileSync(join(playerDir, 'HousePlayer.ts'), 'utf8'));
    expect(player).toMatch(/this\.host\.openChat\(String\(t\.ref\)\)/);
  });
});

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}
