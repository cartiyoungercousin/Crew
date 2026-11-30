import { describe, expect, it } from 'vitest';
import {
  SETTING_DEFAULTS,
  SETTING_KEYS,
  isSettingKey,
  mergeSettings,
  parseSettingInput,
  testCommandFor,
  validateSetting,
} from './settings';

describe('defaults', () => {
  it('defines every documented key with the agreed defaults', () => {
    expect([...SETTING_KEYS].sort()).toEqual([
      'agents.allowApiKey',
      'audio.ambience',
      'audio.ambienceOn',
      'audio.master',
      'audio.music',
      'audio.musicInDeskMode',
      'audio.muted',
      'audio.onboarded',
      'audio.pauseWhenHidden',
      'audio.sfx',
      'audio.soundStyle',
      'audio.voice',
      'calls.approvalMinutes',
      'calls.attention',
      'calls.collision',
      'calls.dangerApproval',
      'calls.dangerApprovalMinutes',
      'calls.dnd',
      'calls.dndAllowCritical',
      'calls.dndEnd',
      'calls.dndStart',
      'calls.guardBlock',
      'calls.offTrack',
      'calls.osNotifications',
      'calls.sessionEnded',
      'calls.slowApproval',
      'calls.sound',
      'calls.testsRed',
      'calls.toolFailureCount',
      'calls.toolFailures',
      'calls.usageLimit',
      'characters.accepted',
      'characters.castRefreshed',
      'characters.castVersion',
      'characters.excluded',
      'characters.favorites',
      'characters.included',
      'characters.reshuffle',
      'desk.displays',
      'desk.hideInFullscreen',
      'desk.panelEdge',
      'desk.quietEnd',
      'desk.quietHours',
      'desk.quietStart',
      'external.attachDismissedFolders',
      'external.discoverTranscripts',
      'external.permissionTimeoutSeconds',
      'external.sessionAliases',
      'graphics.quality',
      'hotkeys.bindings',
      'house.botsPrankBack',
      'house.fov',
      'house.headBob',
      'house.invertY',
      'house.mouseSensitivity',
      'monitor.offTrack',
      'music.folder',
      'music.mixIncludesMine',
      'music.moodTracks',
      'music.myAsIs',
      'music.myShuffle',
      'music.source',
      'music.spotify',
      'music.spotifyPausesMusic',
      'onboarding.completed',
      'owner.avatar',
      'owner.carriesHandoffs',
      'owner.showAvatar',
      'project.lastParent',
      'project.testCommands',
      'rooms.autoConnect',
      'rooms.current',
      'rooms.dismissedFolders',
      'rooms.removedFolders',
      'scene.goldenIntroSeen',
      'scene.sky',
      'ui.confirmQuit',
      'ui.dashboardModules',
      'ui.hintSessions',
      'ui.keepInTray',
      'ui.lastSeenVersion',
      'ui.mode',
      'ui.monitorView',
      'ui.openAtLogin',
      'ui.proDashboard',
      'ui.proOfferSeen',
      'ui.proSounds',
      'ui.proStrip',
      'ui.proTheme',
      'ui.proView',
      'ui.reducedMotion',
      'ui.trayNoticeShown',
      'voice.narration',
      'voice.previewSeconds',
      'voice.pttHotkey',
      'workflows.checkCommands',
      'workflows.globalDailyCap',
      'workflows.quietEnd',
      'workflows.quietHours',
      'workflows.quietStart',
    ]);
    expect(SETTING_DEFAULTS['agents.allowApiKey']).toBe(false); // a stray key never switches billing by itself
    expect(SETTING_DEFAULTS['voice.narration']).toBe(false);
    expect(SETTING_DEFAULTS['voice.pttHotkey']).toBe('Backquote');
    expect(SETTING_DEFAULTS['voice.previewSeconds']).toBe(3);
    expect(SETTING_DEFAULTS['audio.music']).toBe(0.53); // the user's louder default
    expect(SETTING_DEFAULTS['audio.sfx']).toBe(0.35);
    expect(SETTING_DEFAULTS['audio.ambience']).toBe(0.5);
    expect(SETTING_DEFAULTS['audio.ambienceOn']).toBe(true);
    expect(SETTING_DEFAULTS['audio.muted']).toBe(false);
    expect(SETTING_DEFAULTS['audio.onboarded']).toBe(false);
    expect(SETTING_DEFAULTS['audio.musicInDeskMode']).toBe(true);
    expect(SETTING_DEFAULTS['audio.soundStyle']).toBe('warm');
    expect(SETTING_DEFAULTS['graphics.quality']).toBe('high');
    expect(SETTING_DEFAULTS['ui.reducedMotion']).toBe('system');
    // the sky follows the clock; the very first launch opens at golden hour
    expect(SETTING_DEFAULTS['scene.sky']).toBe('clock');
    expect(SETTING_DEFAULTS['scene.goldenIntroSeen']).toBe(false);
    // desk buddies: quiet hours 22:00-07:00, the primary display only, hide for fullscreen apps
    expect(SETTING_DEFAULTS['desk.quietHours']).toBe(true);
    expect(SETTING_DEFAULTS['desk.quietStart']).toBe(22);
    expect(SETTING_DEFAULTS['desk.quietEnd']).toBe(7);
    expect(SETTING_DEFAULTS['desk.displays']).toBe('primary');
    expect(SETTING_DEFAULTS['desk.hideInFullscreen']).toBe(true);
    expect(SETTING_DEFAULTS['desk.panelEdge']).toBe('off');
    // the user's avatar: the default character, shown, agents carry the folders
    expect(SETTING_DEFAULTS['owner.avatar']).toBe('');
    expect(SETTING_DEFAULTS['owner.showAvatar']).toBe(true);
    expect(SETTING_DEFAULTS['owner.carriesHandoffs']).toBe(false);
  });

  it('the cast version: a whole number from 0 (never answered), unset by default', () => {
    expect(SETTING_DEFAULTS['characters.castVersion']).toBe(0);
    expect(SETTING_DEFAULTS['characters.castRefreshed']).toBe(false);
    for (const ok of [0, 2, 3, 1000])
      expect(validateSetting('characters.castVersion', ok).ok, String(ok)).toBe(true);
    for (const bad of [-1, 1.5, 1001, '3', null, NaN])
      expect(validateSetting('characters.castVersion', bad).ok, String(bad)).toBe(false);
  });

  it('validates the owner avatar settings', () => {
    expect(validateSetting('owner.avatar', '').ok).toBe(true);
    expect(validateSetting('owner.avatar', 'maya').ok).toBe(true);
    expect(validateSetting('owner.avatar', 'my-vrm_2').ok).toBe(true);
    expect(validateSetting('owner.avatar', 'Not An Id').ok).toBe(false);
    expect(validateSetting('owner.avatar', 7).ok).toBe(false);
    expect(validateSetting('owner.showAvatar', false).ok).toBe(true);
    expect(validateSetting('owner.carriesHandoffs', 'yes').ok).toBe(false);
  });

  it('Crew House bot street: "bots can prank you back" is off by default and a plain switch', () => {
    expect(SETTING_DEFAULTS['house.botsPrankBack']).toBe(false);
    expect(validateSetting('house.botsPrankBack', true).ok).toBe(true);
    expect(validateSetting('house.botsPrankBack', 'on').ok).toBe(false);
  });

  it('Crew House camera settings: fov 60 to 100 (default 75), sensitivity 0.25 to 3, invert off, head bob on', () => {
    expect(SETTING_DEFAULTS['house.fov']).toBe(75);
    expect(SETTING_DEFAULTS['house.mouseSensitivity']).toBe(1);
    expect(SETTING_DEFAULTS['house.invertY']).toBe(false);
    expect(SETTING_DEFAULTS['house.headBob']).toBe(true);
    for (const ok of [60, 75, 100, 82.5])
      expect(validateSetting('house.fov', ok).ok, String(ok)).toBe(true);
    for (const bad of [59, 101, NaN, '75', null])
      expect(validateSetting('house.fov', bad).ok, String(bad)).toBe(false);
    for (const ok of [0.25, 1, 3])
      expect(validateSetting('house.mouseSensitivity', ok).ok).toBe(true);
    for (const bad of [0.2, 3.1, Infinity, '1'])
      expect(validateSetting('house.mouseSensitivity', bad).ok).toBe(false);
    expect(validateSetting('house.invertY', true).ok).toBe(true);
    expect(validateSetting('house.headBob', 'yes').ok).toBe(false);
    // the user avatar is a roster id or '' (the default)
    expect(validateSetting('owner.avatar', '').ok).toBe(true);
    expect(validateSetting('owner.avatar', 'fumiriya').ok).toBe(true);
    expect(validateSetting('owner.avatar', 'Not A Roster Id').ok).toBe(false);
  });

  it('validates the desk-buddy settings', () => {
    expect(validateSetting('desk.quietStart', 23).ok).toBe(true);
    expect(validateSetting('desk.quietStart', 24).ok).toBe(false);
    expect(validateSetting('desk.quietEnd', 6.5).ok).toBe(false);
    expect(validateSetting('desk.displays', 'all').ok).toBe(true);
    expect(validateSetting('desk.displays', 'some').ok).toBe(false);
    expect(validateSetting('desk.panelEdge', 'left').ok).toBe(true);
    expect(validateSetting('desk.panelEdge', 'top').ok).toBe(false);
  });

  it('every default passes its own validator', () => {
    for (const key of SETTING_KEYS) {
      expect(validateSetting(key, SETTING_DEFAULTS[key]).ok, key).toBe(true);
    }
  });
});

describe('external settings', () => {
  it('the permission timeout defaults to 120 s and accepts whole seconds from 10 to 600', () => {
    expect(SETTING_DEFAULTS['external.permissionTimeoutSeconds']).toBe(120);
    for (const ok of [10, 120, 600]) {
      expect(validateSetting('external.permissionTimeoutSeconds', ok).ok).toBe(true);
    }
    for (const bad of [9, 601, 1.5, '120', null, NaN]) {
      expect(validateSetting('external.permissionTimeoutSeconds', bad).ok).toBe(false);
    }
  });
});

describe('ui.hintSessions', () => {
  it('is a small count of sessions, starting at 0', () => {
    expect(SETTING_DEFAULTS['ui.hintSessions']).toBe(0);
    expect(validateSetting('ui.hintSessions', 2).ok).toBe(true);
    for (const bad of [-1, 1.5, 100000, '3', null]) {
      expect(validateSetting('ui.hintSessions', bad).ok, String(bad)).toBe(false);
    }
  });
});

describe('voice settings', () => {
  it('voice.narration is a boolean', () => {
    expect(validateSetting('voice.narration', false).ok).toBe(true);
    for (const bad of [0, 'yes', null, undefined]) {
      expect(validateSetting('voice.narration', bad).ok, String(bad)).toBe(false);
    }
  });

  it('voice.pttHotkey is a KeyboardEvent.code, never a typing or navigation key', () => {
    for (const ok of ['Backquote', 'F9', 'KeyV', 'Space', 'ControlRight']) {
      expect(validateSetting('voice.pttHotkey', ok).ok, ok).toBe(true);
    }
    for (const bad of [
      '',
      'a',
      '`',
      'Ctrl+Space',
      'Enter',
      'Escape',
      'Tab',
      'Backspace',
      'Delete',
      5,
      null,
    ]) {
      expect(validateSetting('voice.pttHotkey', bad).ok, String(bad)).toBe(false);
    }
  });

  it('voice.previewSeconds is a whole number from 1 to 10', () => {
    for (const ok of [1, 3, 10]) expect(validateSetting('voice.previewSeconds', ok).ok).toBe(true);
    for (const bad of [0, 11, 2.5, -1, NaN, '3', null]) {
      expect(validateSetting('voice.previewSeconds', bad).ok, String(bad)).toBe(false);
    }
  });

  it('are accepted through parseSettingInput and merged over defaults', () => {
    expect(parseSettingInput('voice.previewSeconds', 5)).toMatchObject({ ok: true });
    expect(parseSettingInput('voice.previewSeconds', 50)).toMatchObject({ ok: false });
    expect(mergeSettings({ 'voice.previewSeconds': 7, 'voice.narration': 'x' })).toMatchObject({
      'voice.previewSeconds': 7,
      'voice.narration': false,
    });
  });
});

describe('validateSetting', () => {
  it('accepts volumes from 0 to 1 only', () => {
    for (const ok of [0, 0.5, 1]) expect(validateSetting('audio.music', ok).ok).toBe(true);
    for (const bad of [-0.01, 1.01, NaN, Infinity, '0.5', null, undefined, true, {}, []]) {
      expect(validateSetting('audio.music', bad).ok, String(bad)).toBe(false);
    }
  });

  it('takes the ambience volume as a volume and its switch as a boolean', () => {
    for (const ok of [0, 0.5, 1]) expect(validateSetting('audio.ambience', ok).ok).toBe(true);
    for (const bad of [-0.1, 1.5, '0.5', null]) {
      expect(validateSetting('audio.ambience', bad).ok, String(bad)).toBe(false);
    }
    expect(validateSetting('audio.ambienceOn', false).ok).toBe(true);
    for (const bad of [1, 'on', null]) {
      expect(validateSetting('audio.ambienceOn', bad).ok, String(bad)).toBe(false);
    }
  });

  it('accepts booleans only for the toggles', () => {
    expect(validateSetting('audio.muted', true).ok).toBe(true);
    for (const bad of [1, 0, 'true', null, undefined]) {
      expect(validateSetting('audio.muted', bad).ok, String(bad)).toBe(false);
    }
  });

  it('accepts the two sound styles, Warm and Classic, and nothing else', () => {
    for (const ok of ['warm', 'classic']) {
      expect(validateSetting('audio.soundStyle', ok).ok, ok).toBe(true);
    }
    for (const bad of ['Warm', 'new', '', null, undefined, 1, true]) {
      expect(validateSetting('audio.soundStyle', bad).ok, String(bad)).toBe(false);
    }
  });

  it('accepts only the listed choices', () => {
    for (const ok of ['high', 'low', 'off']) {
      expect(validateSetting('graphics.quality', ok).ok).toBe(true);
    }
    for (const bad of ['HIGH', 'medium', '', 1, null]) {
      expect(validateSetting('graphics.quality', bad).ok, String(bad)).toBe(false);
    }
    for (const ok of ['system', 'on', 'off']) {
      expect(validateSetting('ui.reducedMotion', ok).ok).toBe(true);
    }
    expect(validateSetting('ui.reducedMotion', 'auto').ok).toBe(false);
  });
});

describe('isSettingKey / parseSettingInput', () => {
  it('knows its own keys only', () => {
    expect(isSettingKey('audio.music')).toBe(true);
    for (const bad of [
      'claude_cli_path',
      'toString',
      '__proto__',
      'constructor',
      '',
      5,
      null,
      {},
    ]) {
      expect(isSettingKey(bad), String(bad)).toBe(false);
    }
  });

  it('parses a key and value together', () => {
    expect(parseSettingInput('audio.sfx', 0.2)).toEqual({
      ok: true,
      setting: { key: 'audio.sfx', value: 0.2 },
    });
    expect(parseSettingInput('audio.sfx', 2)).toMatchObject({ ok: false });
    expect(parseSettingInput('nope', 1)).toMatchObject({ ok: false, error: 'Unknown setting.' });
    expect(parseSettingInput(undefined, 1)).toMatchObject({ ok: false });
  });
});

describe('mergeSettings', () => {
  it('fills defaults, keeps valid stored values and drops bad or unknown ones', () => {
    const merged = mergeSettings({
      'audio.music': 0.9,
      'audio.sfx': 5,
      'audio.muted': 'yes',
      'graphics.quality': 'low',
      claude_cli_path: 'x',
    });
    expect(merged['audio.music']).toBe(0.9);
    expect(merged['audio.sfx']).toBe(SETTING_DEFAULTS['audio.sfx']);
    expect(merged['audio.muted']).toBe(false);
    expect(merged['graphics.quality']).toBe('low');
    expect(Object.keys(merged).sort()).toEqual([...SETTING_KEYS].sort());
  });
});

describe('project.testCommands', () => {
  it('defaults to an empty map (auto-detect everywhere)', () => {
    expect(SETTING_DEFAULTS['project.testCommands']).toEqual({});
  });

  it('accepts a map of workspace folder to command (an empty command = auto-detect)', () => {
    expect(validateSetting('project.testCommands', {}).ok).toBe(true);
    expect(
      validateSetting('project.testCommands', {
        'C:/work/app': 'npm run check',
        '/home/me/api': '',
      }).ok,
    ).toBe(true);
  });

  it('rejects anything else', () => {
    const tooMany = Object.fromEntries(
      Array.from({ length: 65 }, (_, i) => [`/ws/${i}`, 'npm test']),
    );
    for (const bad of [
      null,
      undefined,
      'npm test',
      ['npm test'],
      { '/ws': 5 },
      { '/ws': 'a'.repeat(201) },
      { '/ws': 'npm test\nrm -rf /' },
      { '': 'npm test' },
      tooMany,
    ]) {
      expect(
        validateSetting('project.testCommands', bad).ok,
        JSON.stringify(bad)?.slice(0, 40),
      ).toBe(false);
    }
  });

  it('testCommandFor finds a workspace exactly, trims, and never walks the prototype', () => {
    const settings = { 'project.testCommands': { '/ws/app': '  make check ' } };
    expect(testCommandFor(settings, '/ws/app')).toBe('make check');
    expect(testCommandFor(settings, '/ws/other')).toBe('');
    expect(testCommandFor(settings, 'toString')).toBe('');
    expect(testCommandFor(settings, '__proto__')).toBe('');
  });
});

describe('onboarding.completed', () => {
  it('starts false and only accepts a boolean', () => {
    expect(SETTING_DEFAULTS['onboarding.completed']).toBe(false);
    expect(validateSetting('onboarding.completed', true).ok).toBe(true);
    for (const bad of [1, 'true', null, undefined]) {
      expect(validateSetting('onboarding.completed', bad).ok, String(bad)).toBe(false);
    }
  });

  it('keeps a stored true and ignores a stored non-boolean', () => {
    expect(mergeSettings({ 'onboarding.completed': true })['onboarding.completed']).toBe(true);
    expect(mergeSettings({ 'onboarding.completed': 'yes' })['onboarding.completed']).toBe(false);
  });
});

describe('calls settings', () => {
  it('rings for every category by default, after 2 and 10 minutes and 3 failures, with no do-not-disturb', () => {
    expect(SETTING_DEFAULTS['calls.dangerApprovalMinutes']).toBe(2);
    expect(SETTING_DEFAULTS['calls.approvalMinutes']).toBe(10);
    expect(SETTING_DEFAULTS['calls.toolFailureCount']).toBe(3);
    expect(SETTING_DEFAULTS['calls.dnd']).toBe(false);
    expect(SETTING_DEFAULTS['calls.dndAllowCritical']).toBe(true);
    expect(SETTING_DEFAULTS['calls.osNotifications']).toBe(true);
    for (const key of SETTING_KEYS.filter((k) => /^calls.[a-zA-Z]+$/.test(k))) {
      if (typeof SETTING_DEFAULTS[key] === 'boolean' && key !== 'calls.dnd')
        expect(SETTING_DEFAULTS[key], key).toBe(true);
    }
  });

  it('accepts whole minutes, failure counts and hours in range, and rejects the rest', () => {
    expect(validateSetting('calls.approvalMinutes', 10).ok).toBe(true);
    expect(validateSetting('calls.approvalMinutes', 240).ok).toBe(true);
    for (const bad of [0, 241, 2.5, '10', null, Number.NaN]) {
      expect(validateSetting('calls.approvalMinutes', bad).ok, String(bad)).toBe(false);
      expect(validateSetting('calls.dangerApprovalMinutes', bad).ok, String(bad)).toBe(false);
    }
    expect(validateSetting('calls.toolFailureCount', 2).ok).toBe(true);
    expect(validateSetting('calls.toolFailureCount', 10).ok).toBe(true);
    for (const bad of [1, 11, 3.5, '3']) {
      expect(validateSetting('calls.toolFailureCount', bad).ok, String(bad)).toBe(false);
    }
    expect(validateSetting('calls.dndStart', 23).ok).toBe(true);
    expect(validateSetting('calls.dndEnd', 24).ok).toBe(false);
    expect(validateSetting('calls.dndEnd', -1).ok).toBe(false);
  });

  it('takes only booleans for the switches, and ignores bad stored values', () => {
    for (const key of [
      'calls.attention',
      'calls.dnd',
      'calls.dndAllowCritical',
      'calls.sound',
    ] as const) {
      expect(validateSetting(key, true).ok).toBe(true);
      expect(validateSetting(key, 'yes').ok).toBe(false);
      expect(validateSetting(key, 1).ok).toBe(false);
    }
    const merged = mergeSettings({ 'calls.approvalMinutes': 0, 'calls.collision': false });
    expect(merged['calls.approvalMinutes']).toBe(10);
    expect(merged['calls.collision']).toBe(false);
    expect(parseSettingInput('calls.osNotifications', false).ok).toBe(true);
  });
});

