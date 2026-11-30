import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HOUSE_BOT_CALLS,
  HOUSE_CHAT_CALLS,
  HOUSE_CREW_ALLOWLIST,
  HOUSE_CREW_FORBIDDEN,
  HOUSE_HOME_WRITES,
  HOUSE_PHOTO_CALLS,
  findDisallowedCrewCalls,
} from './crewAllowList';

const ipcTypes = readFileSync(resolve(import.meta.dirname, '../ipc.ts'), 'utf8');
function crewApiNames(): Set<string> {
  const start = ipcTypes.indexOf('export interface CrewApi {');
  const body = ipcTypes.slice(start, ipcTypes.indexOf('\n}\n', start));
  // methods, and the nested APIs that are properties
  return new Set([...body.matchAll(/^ {2}(\w+)[(:]/gm)].map((m) => m[1] as string));
}

describe('the house allow-list', () => {
  it('only names methods that really exist on window.crew', () => {
    const api = crewApiNames();
    expect(api.size).toBeGreaterThan(80);
    for (const name of HOUSE_CREW_ALLOWLIST) expect(api.has(name), name).toBe(true);
    for (const name of HOUSE_CREW_FORBIDDEN) expect(api.has(name), `${name} exists`).toBe(true);
  });

  it('has no duplicates and none of the forbidden names', () => {
    expect(new Set(HOUSE_CREW_ALLOWLIST).size).toBe(HOUSE_CREW_ALLOWLIST.length);
    for (const name of HOUSE_CREW_FORBIDDEN)
      expect((HOUSE_CREW_ALLOWLIST as readonly string[]).includes(name), name).toBe(false);
  });

  it('answerApproval is the only call of the approval family, and nothing starts, stops or removes (sendMessage is the one call of the chat panel)', () => {
    const family = HOUSE_CREW_ALLOWLIST.filter((n) => /approval|alwaysallow/i.test(n));
    expect(family).toEqual(['answerApproval']);
    const control = HOUSE_CREW_ALLOWLIST.filter((n) =>
      /^(send|stop|remove|create|update|start|cancel|pause|resume|retry|assign|delete|broadcast|revoke|install|uninstall|pick|download|transcribe|new)/i.test(
        n,
      ),
    );
    // the one send is the chat panel's: HOUSE_CHAT_CALLS, a message the user typed to an agent they
    // picked
    expect(control).toEqual([...HOUSE_CHAT_CALLS]);
    // reading chat history is not allowed either
    expect(HOUSE_CREW_ALLOWLIST).not.toContain('getMessages' as never);
  });

  it('none of the allowed calls mints a ticket or takes a confirm token (the interface says so)', () => {
    const start = ipcTypes.indexOf('export interface CrewApi {');
    const body = ipcTypes.slice(start, ipcTypes.indexOf('\n}\n', start));
    for (const name of HOUSE_CREW_ALLOWLIST) {
      const line = body.split('\n').find((l) => new RegExp(`^ {2}${name}\\(`).test(l)) ?? '';
      expect(line, name).not.toMatch(/ticket|confirmToken|proof/i);
    }
  });
});

describe('the home write calls (build mode, shop, tiers, fit-outs)', () => {
  it('are exactly the seven owner gestures, all on the allow-list, none forbidden', () => {
    expect([...HOUSE_HOME_WRITES].sort()).toEqual(
      [
        'buyExpansion',
        'buyItem',
        'moveHouse',
        'pinWorkSpot',
        'resetRoom',
        'saveLayout',
        'upgradeTier',
      ].sort(),
    );
    for (const name of HOUSE_HOME_WRITES) {
      expect(HOUSE_CREW_ALLOWLIST as readonly string[], name).toContain(name);
      expect(HOUSE_CREW_FORBIDDEN as readonly string[], name).not.toContain(name);
    }
  });

  it('none is a control call: no turn, chat, task, stop, remove or approval in the family', () => {
    for (const name of HOUSE_HOME_WRITES) {
      expect(name).not.toMatch(/send|start|stop|remove|task|handoff|workflow|approval|message/i);
    }
  });

  it('none takes a ticket or a confirm token, and each returns a plain result the UI can show', () => {
    const start = ipcTypes.indexOf('export interface CrewApi {');
    const body = ipcTypes.slice(start, ipcTypes.indexOf('\n}\n', start));
    for (const name of HOUSE_HOME_WRITES) {
      const line = body.split('\n').find((l) => new RegExp(`^ {2}${name}\\(`).test(l)) ?? '';
      expect(line, name).not.toMatch(/ticket|confirmToken|proof/i);
      expect(line, name).toMatch(
        /Promise<(SaveLayoutResult|BuyItemResult|UpgradeResult|MoveHouseResult|HomeActionResult)>/,
      );
    }
  });

  it('the scanner lets the write calls through and still flags the controls', () => {
    const ok = `await window.crew.saveLayout(input); await window.crew.buyItem(x);
      await window.crew.upgradeTier('villa'); await window.crew.buyExpansion('fitout4');
      await window.crew.pinWorkSpot(id, uid); await window.crew.resetRoom('kitchen');
      await window.crew.moveHouse('cottage');`;
    expect(findDisallowedCrewCalls(ok)).toEqual([]);
    expect(
      findDisallowedCrewCalls('window.crew.broadcastMessage(a, b); window.crew.stopAgent(a)'),
    ).toEqual(['crew.broadcastMessage', 'crew.stopAgent']);
  });
});

describe('the chat call (the house chat panel)', () => {
  it('is exactly sendMessage, on the allow-list and not on the forbidden list', () => {
    expect([...HOUSE_CHAT_CALLS]).toEqual(['sendMessage']);
    expect(HOUSE_CREW_ALLOWLIST as readonly string[]).toContain('sendMessage');
    expect(HOUSE_CREW_FORBIDDEN as readonly string[]).not.toContain('sendMessage');
  });

  it('is the owner-typed message call: it takes no ticket or token, and reading the chat history stays forbidden', () => {
    const start = ipcTypes.indexOf('export interface CrewApi {');
    const body = ipcTypes.slice(start, ipcTypes.indexOf('\n}\n', start));
    const line = body.split('\n').find((l) => /^ {2}sendMessage\(/.test(l)) ?? '';
    expect(line).toMatch(
      /sendMessage\(agentId: string, text: string\): Promise<SendMessageResult>/,
    );
    expect(line).not.toMatch(/ticket|confirmToken|proof/i);
    expect(HOUSE_CREW_FORBIDDEN as readonly string[]).toContain('getMessages');
    expect(HOUSE_CREW_FORBIDDEN as readonly string[]).toContain('broadcastMessage');
  });

  it('the scanner lets the call through and still flags the broadcast, hand-off, task and stop calls', () => {
    expect(findDisallowedCrewCalls('const r = await window.crew.sendMessage(id, text);')).toEqual(
      [],
    );
    for (const bad of [
      'window.crew.broadcastMessage(ids, text)',
      'window.crew.getMessages(id)',
      'window.crew.startHandoff(x)',
      'window.crew.assignTask(a, b)',
      'window.crew.stopAgent(id)',
    ]) {
      expect(findDisallowedCrewCalls(bad), bad).not.toEqual([]);
    }
  });
});

describe('the allow-list scanner', () => {
  it('passes code that uses only allowed calls', () => {
    const ok = `
      const view = await window.crew.getHome();
      window.crew.onHomeChanged((v) => set(v));
      await window.crew.answerApproval(agentId, requestId, 'allow_once');
      void window.crew.focusAgentInOffice(id);
    `;
    expect(findDisallowedCrewCalls(ok)).toEqual([]);
  });

  it('flags every control call', () => {
    for (const name of HOUSE_CREW_FORBIDDEN) {
      expect(findDisallowedCrewCalls(`window.crew.${name}(x)`), name).toEqual([`crew.${name}`]);
    }
    expect(findDisallowedCrewCalls('crew?.startHandoff(a, b)')).toEqual(['crew.startHandoff']);
  });

  it('flags crew passed around, destructured, aliased or indexed (not checkable by name)', () => {
    expect(findDisallowedCrewCalls('const { sendMessage } = window.crew;')).toHaveLength(1);
    expect(findDisallowedCrewCalls('const api = window.crew; api.sendMessage()')).toHaveLength(1);
    expect(findDisallowedCrewCalls("window.crew['sendMessage']()")).toHaveLength(1);
    expect(findDisallowedCrewCalls('helper(window.crew)')).toHaveLength(1);
  });

  it('flags electron and ipcRenderer access', () => {
    expect(findDisallowedCrewCalls("import { ipcRenderer } from 'electron';")).toEqual([
      'direct electron / ipcRenderer access',
    ]);
    expect(findDisallowedCrewCalls("ipcRenderer.invoke('agents:send')")).toContain(
      'direct electron / ipcRenderer access',
    );
  });

  it('ignores comments and the word in strings and paths', () => {
    expect(
      findDisallowedCrewCalls(`
        // window.crew.assignTask is forbidden here
        /* crew.stopAgent too */
        const p = 'crew-asset://x'; const q = '@shared/crew/thing';
      `),
    ).toEqual([]);
  });
});

describe('the photo album call (saving a photo to disk)', () => {
  it('is exactly wrapped.saveImage: a member of an existing namespace, not on the flat list, not forbidden', () => {
    expect([...HOUSE_PHOTO_CALLS]).toEqual(['wrapped.saveImage']);
    expect(crewApiNames().has('wrapped')).toBe(true);
    const wrappedTypes = readFileSync(resolve(import.meta.dirname, '../wrapped/ipc.ts'), 'utf8');
    expect(wrappedTypes).toMatch(
      /^ {2}saveImage\(input: WrappedSaveInput\): Promise<WrappedSaveResult>;/m,
    );
    // the namespace as a whole is NOT allowed: only that one member
    expect(HOUSE_CREW_ALLOWLIST as readonly string[]).not.toContain('wrapped');
  });

  it('the scanner lets saveImage through and flags every other member of the namespace and the bare namespace', () => {
    expect(
      findDisallowedCrewCalls('await window.crew.wrapped.saveImage({ png, fileName });'),
    ).toEqual([]);
    for (const member of ['get', 'copyImage', 'shareSite', 'shareNative', 'devSeed']) {
      expect(findDisallowedCrewCalls(`window.crew.wrapped.${member}(x)`), member).toEqual([
        `crew.wrapped.${member}`,
      ]);
    }
    expect(findDisallowedCrewCalls('const w = window.crew.wrapped; w.saveImage(x)')).toEqual([
      'crew.wrapped.?',
    ]);
    expect(findDisallowedCrewCalls("window.crew.wrapped['saveImage'](x)")).not.toEqual([]);
    // a flat call is unchanged
    expect(findDisallowedCrewCalls('window.crew.net.createInvite()')).toEqual(['crew.net']);
  });
});

describe('the bot street call (repairing a prank on the owner fence)', () => {
  it('is exactly payFenceRepair, on the allow-list, not forbidden, and not one of the six home writes', () => {
    expect([...HOUSE_BOT_CALLS]).toEqual(['payFenceRepair']);
    for (const name of HOUSE_BOT_CALLS) {
      expect(HOUSE_CREW_ALLOWLIST as readonly string[], name).toContain(name);
      expect(HOUSE_CREW_FORBIDDEN as readonly string[], name).not.toContain(name);
      expect(HOUSE_HOME_WRITES as readonly string[], name).not.toContain(name);
    }
  });

  it('takes no ticket or confirm token and returns a plain result the toast can show', () => {
    const start = ipcTypes.indexOf('export interface CrewApi {');
    const body = ipcTypes.slice(start, ipcTypes.indexOf('\n}\n', start));
    const line = body.split('\n').find((l) => /^ {2}payFenceRepair\(/.test(l)) ?? '';
    expect(line).not.toMatch(/ticket|confirmToken|proof/i);
    expect(line).toMatch(/Promise<PayFenceRepairResult>/);
    expect(findDisallowedCrewCalls('await window.crew.payFenceRepair({ prankId: id });')).toEqual(
      [],
    );
  });
});
