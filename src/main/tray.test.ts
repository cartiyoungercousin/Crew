import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { MonitorAgent } from '@shared/monitor';
import { SETTING_DEFAULTS, validateSetting } from '@shared/settings';

// tray.ts builds the real tray from electron (createCrewTray); everything tested here takes fakes
// instead.
vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '' } }));

import {
  CrewTray,
  canHideToTray,
  closeAction,
  noticeOnce,
  trayModel,
  trayNotice,
  trayTooltip,
  withDot,
  type TrayAction,
  type TrayItem,
  type TrayLike,
} from './tray';

const agent = (id: string, visual: string, approvals: number[] = []): MonitorAgent =>
  ({
    config: { id, name: id, color: '#fff' },
    visual,
    pendingApprovals: approvals.map((ts, i) => ({ id: `${id}-${i}`, ts })),
  }) as unknown as MonitorAgent;

const actionIds = (items: readonly TrayItem[]) =>
  items.flatMap((i) => (i.kind === 'action' ? [i.id] : []));

describe('trayModel', () => {
  it('says "Crew" with no dot when nobody needs the owner, and the jump is greyed out', () => {
    const m = trayModel([agent('a', 'idle'), agent('b', 'working')], false);
    expect(m.tooltip).toBe('Crew');
    expect(m.needs).toBe(0);
    expect(m.dot).toBe(false);
    const jump = m.items.find((i) => i.kind === 'action' && i.id === 'jump');
    expect(jump).toMatchObject({ enabled: false });
  });

  it('counts approvals and errors once per agent, in the tooltip and as the amber dot', () => {
    const m = trayModel(
      [agent('a', 'needs_approval', [5, 9]), agent('b', 'error'), agent('c', 'idle')],
      true,
    );
    expect(m.needs).toBe(2);
    expect(m.tooltip).toBe('Crew: a and b need you');
    expect(m.dot).toBe(true);
    expect(m.items.find((i) => i.kind === 'action' && i.id === 'jump')).toMatchObject({
      enabled: true,
    });
    expect(trayTooltip(1)).toBe('Crew: 1 needs you');
  });

  it('names who needs the owner in the tooltip, and stays within the 127 characters Windows shows', () => {
    expect(trayTooltip(1, ['Scout'])).toBe('Crew: Scout needs you');
    expect(trayTooltip(2, ['Scout', 'Maya'])).toBe('Crew: Scout and Maya need you');
    expect(trayTooltip(3, ['Scout', 'Maya', 'Ana'])).toBe('Crew: 3 need you: Scout, Maya, Ana');
    expect(trayTooltip(0, ['Scout'])).toBe('Crew');
    const long = trayTooltip(
      30,
      Array.from({ length: 30 }, (_, i) => `Agent number ${i}`),
    );
    expect(long.length).toBeLessThanOrEqual(127);
    expect(long.endsWith('…')).toBe(true);
    // idle and working agents are not named
    expect(trayModel([agent('Idle', 'idle'), agent('Busy', 'working')], false).tooltip).toBe(
      'Crew',
    );
  });

  it('has Show Crew, the desk switch, Jump to what needs you, and Quit Crew, in that order', () => {
    const m = trayModel([], true);
    expect(actionIds(m.items)).toEqual(['show', 'desk', 'jump', 'quit']);
    expect(m.items.map((i) => (i.kind === 'action' ? i.label : '-'))).toEqual([
      'Show Crew',
      'Desk buddies',
      'Jump to what needs you',
      '-',
      'Quit Crew',
    ]);
    expect(m.items.find((i) => i.kind === 'action' && i.id === 'desk')).toMatchObject({
      checked: true,
    });
    expect(trayModel([], false).items[1]).toMatchObject({ checked: false });
  });

  it('calls the switch "Status strip" in Professional mode (no desk buddies there)', () => {
    expect(trayModel([], true, { pro: true }).items[1]).toMatchObject({
      label: 'Status strip',
      checked: true,
    });
  });

  it('never offers to answer anything: no approve, allow or deny in the menu', () => {
    const m = trayModel([agent('a', 'needs_approval', [1])], true);
    for (const item of m.items) {
      if (item.kind === 'action') expect(item.label).not.toMatch(/approve|allow|deny|reject/i);
    }
  });
});

describe('closeAction (hide or quit)', () => {
  it('hides when the setting is on and the owner closed a window on screen', () => {
    expect(closeAction({ leaving: false, keepInTray: true, reachable: true })).toBe('hide');
  });

  it('lets a real quit through: once Crew is leaving, the window closes', () => {
    expect(closeAction({ leaving: true, keepInTray: true, reachable: true })).toBe('quit');
    expect(closeAction({ leaving: true, keepInTray: false, reachable: true })).toBe('quit');
  });

  it('quits when the close reaches a hidden window (the installer, Windows)', () => {
    expect(closeAction({ leaving: false, keepInTray: true, reachable: false })).toBe('quit');
  });

  it('with the setting off, closing goes to the quit guard as before', () => {
    expect(closeAction({ leaving: false, keepInTray: false, reachable: true })).toBe('guard');
    expect(closeAction({ leaving: false, keepInTray: false, reachable: false })).toBe('guard');
  });
});

describe('the one-time note', () => {
  it('has the owner’s words, and says "menu bar" on a Mac', () => {
    expect(trayNotice('win32')).toEqual({
      title: 'Crew',
      body: 'Crew is still running in the tray. Quit from the tray icon, or turn this off in Settings > Starting Crew.',
    });
    expect(trayNotice('darwin').body).toBe(
      'Crew is still running in the menu bar. Quit from the menu bar icon, or turn this off in Settings > Starting Crew.',
    );
  });

  it('shows once, ever: remembered before it is shown, so it never repeats', () => {
    let shown = false;
    const show = vi.fn();
    const deps = { shown: () => shown, markShown: () => (shown = true), show, platform: 'win32' };
    expect(noticeOnce(deps)).toBe(true);
    expect(noticeOnce(deps)).toBe(false);
    expect(noticeOnce(deps)).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('a notification that fails is still remembered (not retried on every close)', () => {
    let shown = false;
    const show = vi.fn(() => {
      throw new Error('no notifications');
    });
    const deps = { shown: () => shown, markShown: () => (shown = true), show, platform: 'linux' };
    expect(noticeOnce(deps)).toBe(true);
    expect(shown).toBe(true);
    expect(noticeOnce(deps)).toBe(false);
    expect(show).toHaveBeenCalledTimes(1);
  });

  it('a profile that already saw it shows nothing', () => {
    const show = vi.fn();
    expect(noticeOnce({ shown: () => true, markShown: vi.fn(), show, platform: 'win32' })).toBe(
      false,
    );
    expect(show).not.toHaveBeenCalled();
  });
});

describe('withDot (the amber-dot icon)', () => {
  const size = 32;
  const plain = () => {
    const b = Buffer.alloc(size * size * 4);
    for (let i = 0; i < b.length; i += 4) {
      b[i] = 200; // B
      b[i + 1] = 100; // G
      b[i + 2] = 50; // R
      b[i + 3] = 255;
    }
    return b;
  };
  const px = (b: Buffer, x: number, y: number) => [
    ...b.subarray((y * size + x) * 4, (y * size + x) * 4 + 4),
  ];

  it('paints amber in the bottom-right corner and leaves the rest of the icon alone', () => {
    const icon = plain();
    const out = withDot(icon, size);
    expect(px(out, 0, 0)).toEqual([200, 100, 50, 255]);
    const [b, g, r, a] = px(out, 24, 24); // the dot's middle
    expect(r).toBeGreaterThan(200);
    expect(g).toBeGreaterThan(130);
    expect(b).toBeLessThan(80);
    expect(a).toBe(255);
    expect(px(icon, 24, 24)).toEqual([200, 100, 50, 255]); // the input is not changed
  });

  it('shows on a transparent icon too, and returns a wrong-sized buffer unchanged', () => {
    const out = withDot(Buffer.alloc(size * size * 4), size);
    expect(px(out, 24, 24)[3]).toBe(255);
    expect(px(out, 2, 2)[3]).toBe(0);
    const odd = Buffer.from([1, 2, 3]);
    expect([...withDot(odd, size)]).toEqual([1, 2, 3]);
  });
});

function fakeTray() {
  const listeners = new Map<string, () => void>();
  let destroyed = false;
  const tray = {
    setToolTip: vi.fn(),
    setImage: vi.fn(),
    setContextMenu: vi.fn(),
    on: vi.fn((event: string, fn: () => void) => listeners.set(event, fn)),
    destroy: vi.fn(() => {
      destroyed = true;
    }),
    isDestroyed: () => destroyed,
  } satisfies TrayLike;
  return { tray, click: () => listeners.get('click')?.() };
}

function setup(platform = 'win32', create?: () => TrayLike) {
  const made: ReturnType<typeof fakeTray>[] = [];
  const actions: Record<TrayAction, () => void> = {
    show: vi.fn(),
    desk: vi.fn(),
    jump: vi.fn(),
    quit: vi.fn(),
  };
  let menuRun: ((id: TrayAction) => void) | null = null;
  const log = vi.fn();
  const tray = new CrewTray({
    create:
      create ??
      (() => {
        const t = fakeTray();
        made.push(t);
        return t.tray;
      }),
    icon: (dot) => (dot ? 'ICON+DOT' : 'ICON'),
    buildMenu: (items, run) => {
      menuRun = run;
      return { items };
    },
    actions,
    platform,
    log,
  });
  return { tray, made, actions, log, runMenu: (id: TrayAction) => menuRun?.(id) };
}

describe('CrewTray (with a fake Electron tray)', () => {
  it('makes one icon while the setting is on and takes it away when it is turned off', () => {
    const { tray, made } = setup();
    tray.update(trayModel([], false));
    tray.setEnabled(true);
    tray.setEnabled(true);
    expect(made).toHaveLength(1);
    expect(tray.active).toBe(true);
    expect(made[0]!.tray.setToolTip).toHaveBeenLastCalledWith('Crew');
    tray.setEnabled(false);
    expect(made[0]!.tray.destroy).toHaveBeenCalled();
    expect(tray.active).toBe(false);
    tray.setEnabled(true);
    expect(made).toHaveLength(2);
  });

  it('switches to the amber dot and the count when someone needs the owner, and back', () => {
    const { tray, made } = setup();
    tray.setEnabled(true);
    tray.update(trayModel([agent('a', 'needs_approval', [1])], false));
    const t = made[0]!.tray;
    expect(t.setImage).toHaveBeenLastCalledWith('ICON+DOT');
    expect(t.setToolTip).toHaveBeenLastCalledWith('Crew: a needs you');
    tray.update(trayModel([agent('a', 'idle')], false));
    expect(t.setImage).toHaveBeenLastCalledWith('ICON');
    expect(t.setToolTip).toHaveBeenLastCalledWith('Crew');
  });

  it('changes nothing when nothing it shows changed (agents update many times a second)', () => {
    const { tray, made } = setup();
    tray.setEnabled(true);
    tray.update(trayModel([agent('a', 'working')], false));
    const t = made[0]!.tray;
    const counts = () => [
      t.setImage.mock.calls.length,
      t.setToolTip.mock.calls.length,
      t.setContextMenu.mock.calls.length,
    ];
    const before = counts();
    for (let i = 0; i < 20; i++) tray.update(trayModel([agent('a', 'working')], false));
    expect(counts()).toEqual(before);
    tray.update(trayModel([agent('a', 'working')], true)); // the desk switch: only the menu
    expect(t.setContextMenu.mock.calls.length).toBe(before[2]! + 1);
    expect(t.setImage.mock.calls.length).toBe(before[0]);
  });

  it('runs the menu’s entries, and a click on the icon shows Crew (Windows, Linux)', () => {
    const { tray, made, actions, runMenu } = setup('win32');
    tray.update(trayModel([], false));
    tray.setEnabled(true);
    made[0]!.click();
    expect(actions.show).toHaveBeenCalledTimes(1);
    for (const id of ['desk', 'jump', 'quit'] as const) {
      runMenu(id);
      expect(actions[id]).toHaveBeenCalledTimes(1);
    }
  });

  it('on a Mac a click opens the menu (no click handler of its own)', () => {
    const { tray, made } = setup('darwin');
    tray.setEnabled(true);
    expect(made[0]!.tray.on).not.toHaveBeenCalled();
  });

  it('a desktop without a tray: logged, and Crew carries on', () => {
    const { tray, log } = setup('linux', () => {
      throw new Error('no tray here');
    });
    expect(() => tray.setEnabled(true)).not.toThrow();
    expect(tray.active).toBe(false);
    expect(log).toHaveBeenCalled();
  });

  it('closing hides only while something can bring the window back (the tray icon; a Mac always has its Dock icon)', () => {
    expect(canHideToTray('win32', true)).toBe(true);
    expect(canHideToTray('linux', false)).toBe(false);
    expect(canHideToTray('win32', false)).toBe(false);
    expect(canHideToTray('darwin', false)).toBe(true);
  });

  it('a failing action is logged, not thrown into Electron', () => {
    const { tray, actions, log } = setup();
    (actions.jump as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('boom');
    });
    expect(() => tray.run('jump')).not.toThrow();
    expect(log).toHaveBeenCalled();
  });
});

describe('the setting', () => {
  it('"Keep Crew running when I close the window" is on by default, for every profile; the note starts unseen', () => {
    expect(SETTING_DEFAULTS['ui.keepInTray']).toBe(true);
    expect(SETTING_DEFAULTS['ui.trayNoticeShown']).toBe(false);
    expect(validateSetting('ui.keepInTray', false).ok).toBe(true);
    expect(validateSetting('ui.keepInTray', 'yes').ok).toBe(false);
    expect(validateSetting('ui.trayNoticeShown', true).ok).toBe(true);
    expect(validateSetting('ui.trayNoticeShown', 1).ok).toBe(false);
  });
});

describe('wiring (read from the source, nothing launched)', () => {
  const root = join(__dirname, '..', '..');
  const index = readFileSync(join(__dirname, 'index.ts'), 'utf8');
  const tray = readFileSync(join(__dirname, 'tray.ts'), 'utf8');
  const startup = readFileSync(
    join(root, 'src', 'renderer', 'office', 'ui', 'StartupSettings.tsx'),
    'utf8',
  );

  it('the tray icon is Crew’s own (appIconPath()), as appIcon.test.ts asks of every Tray', () => {
    expect(tray).toMatch(/new Tray\(/);
    expect(tray).toMatch(/nativeImage\.createFromPath\(appIconPath\(\)\)/);
  });

  it('the quit guard decides hide or quit with the setting, and the note is remembered in settings', () => {
    expect(index).toMatch(
      /keepInTray: \(\) =>\s+settings\.getAll\(\)\['ui\.keepInTray'\] && canHideToTray\(process\.platform, tray\?\.active === true\)/,
    );
    expect(index).toMatch(/shown: \(\) => settings\.getAll\(\)\['ui\.trayNoticeShown'\]/);
    expect(index).toMatch(/markShown: \(\) => void settings\.set\('ui\.trayNoticeShown', true\)/);
    expect(index).toMatch(/tray\?\.setEnabled\(all\['ui\.keepInTray'\]\)/);
  });

  it('the tray’s Quit goes through app.quit (so the quit guard asks), and the tray is disposed on the way out', () => {
    expect(index).toMatch(/quit: \(\) => app\.quit\(\)/);
    const quit = index.slice(index.indexOf("app.on('will-quit'"));
    expect(quit).toContain('() => tray?.dispose()');
  });

  it('Mac: the Dock icon stays (never hidden) and a Dock click shows the window again', () => {
    expect(index).toContain("app.on('activate', () => focusWindow(officeWindow))");
    expect(index + tray).not.toMatch(/dock\.hide\(|setActivationPolicy/);
    const windows = readFileSync(join(__dirname, 'windows.ts'), 'utf8');
    const focus = windows.slice(windows.indexOf('export function focusWindow'));
    expect(focus).toMatch(/win\.show\(\)/);
  });

  it('the Store edition is the same: the tray and its setting do not depend on the edition', () => {
    expect(
      index.slice(
        index.indexOf('tray = createCrewTray'),
        index.indexOf('tray = createCrewTray') + 600,
      ),
    ).not.toMatch(/isStoreEdition/);
    const keepRow = startup.indexOf('Keep Crew running when I close the window');
    const storeGate = startup.indexOf('!info.storeEdition');
    expect(keepRow).toBeGreaterThan(0);
    expect(storeGate).toBeGreaterThan(keepRow); // only the sign-in row is behind the Store check
  });

  it('starts minimised only when opened at sign-in (unchanged)', () => {
    const minimize = [...index.matchAll(/\.minimize\(\)/g)];
    expect(minimize).toHaveLength(1);
    const at = index.indexOf('if (wasOpenedAtLogin(app))');
    expect(at).toBeGreaterThan(0);
    expect(minimize[0]!.index! - at).toBeLessThan(300);
  });
});
