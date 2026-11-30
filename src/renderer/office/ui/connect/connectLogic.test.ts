import { describe, expect, it } from 'vitest';
import type { DiscoveryMode } from '@shared/external';
import type { OpenFolderAsRoomResult } from '@shared/ipc';
import type { Room } from '@shared/rooms';
import {
  connectFolders,
  connectedLine,
  failureLine,
  nothingFoundLine,
  type ConnectDeps,
} from './connectLogic';

function fake(opts: { fail?: string[]; mode?: DiscoveryMode; dismissed?: string[] } = {}) {
  const log: string[] = [];
  const state = { mode: opts.mode ?? ('ask' as DiscoveryMode), dismissed: opts.dismissed ?? [] };
  const deps: ConnectDeps = {
    openFolderAsRoom: (folder) => {
      log.push(`room:${folder}`);
      const bad = opts.fail?.includes(folder);
      return Promise.resolve<OpenFolderAsRoomResult>(
        bad
          ? { ok: false, error: `No room for ${folder}.` }
          : { ok: true, room: { id: `r-${folder}` } as Room, existed: false },
      );
    },
    dismissedFolders: () => state.dismissed,
    setDismissedFolders: (f) => {
      log.push('dismissed');
      state.dismissed = f;
      return Promise.resolve();
    },
    discoveryMode: () => state.mode,
    setDiscoveryMode: (m) => {
      log.push(`mode:${m}`);
      state.mode = m;
      return Promise.resolve();
    },
  };
  return { deps, log, state };
}

describe('connectFolders (Add selected)', () => {
  it('makes one room per folder, then accepts discovery for exactly those folders', async () => {
    const { deps, log, state } = fake({ dismissed: ['C:\\old'] });
    const result = await connectFolders(deps, ['C:\\work\\shop', 'C:\\work\\blog']);
    expect(result.roomIds).toEqual(['r-C:\\work\\shop', 'r-C:\\work\\blog']);
    expect(result.connected).toEqual(['C:\\work\\shop', 'C:\\work\\blog']);
    expect(result.failed).toEqual([]);
    // rooms first, so they exist when the scan the mode change triggers runs
    expect(log).toEqual(['room:C:\\work\\shop', 'room:C:\\work\\blog', 'dismissed', 'mode:on']);
    expect(state.mode).toBe('on');
    expect(state.dismissed).toEqual(['C:\\old', 'C:\\work\\shop', 'C:\\work\\blog']);
  });

  it('leaves a folder that failed alone and still connects the others', async () => {
    const { deps, state } = fake({ fail: ['C:\\work\\bad'] });
    const result = await connectFolders(deps, ['C:\\work\\bad', 'C:\\work\\ok']);
    expect(result.connected).toEqual(['C:\\work\\ok']);
    expect(result.failed).toEqual([
      { folder: 'C:\\work\\bad', error: 'No room for C:\\work\\bad.' },
    ]);
    expect(state.dismissed).toEqual(['C:\\work\\ok']);
  });

  it('changes no setting when nothing could be added', async () => {
    const { deps, log, state } = fake({ fail: ['/a'] });
    await connectFolders(deps, ['/a']);
    expect(log).toEqual(['room:/a']);
    expect(state.mode).toBe('ask');
    expect(state.dismissed).toEqual([]);
  });

  it('does not touch the mode when it is already on, and counts a folder once however it is spelled', async () => {
    const { deps, log } = fake({ mode: 'on' });
    const result = await connectFolders(deps, ['C:\\Work\\Shop', 'c:/work/shop']);
    expect(result.connected).toHaveLength(1);
    expect(log).toEqual(['room:C:\\Work\\Shop', 'dismissed']);
  });

  it('treats a throwing call as a failed folder', async () => {
    const { deps } = fake();
    deps.openFolderAsRoom = () => Promise.reject(new Error('boom'));
    const result = await connectFolders(deps, ['/a']);
    expect(result.failed).toEqual([{ folder: '/a', error: 'boom' }]);
  });
});

describe('the words', () => {
  it('says what happened plainly', () => {
    expect(connectedLine([])).toBe('Nothing was connected.');
    expect(connectedLine(['shop'])).toBe('shop is connected.');
    expect(connectedLine(['a', 'b', 'c'])).toBe('3 projects are connected.');
    expect(failureLine([])).toBeNull();
    expect(failureLine([{ folder: '/a', error: 'Nope.' }])).toBe('Nope.');
    expect(
      failureLine([
        { folder: '/a', error: 'Nope.' },
        { folder: '/b', error: 'Nope.' },
      ]),
    ).toContain('2 folders');
    expect(nothingFoundLine('none')).toContain('Claude Code sessions run on this computer');
    expect(nothingFoundLine('none')).not.toContain('No recent sessions found');
    expect(nothingFoundLine('missing')).toContain('Claude app or a terminal');
    expect(nothingFoundLine('off')).toContain('switched off');
  });
});
