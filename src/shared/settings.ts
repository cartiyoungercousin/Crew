// User-facing app settings: typed keys, defaults and validators

import { isHotkeyBindings, type HotkeyId } from './hotkeys';
import { MAX_TEST_COMMAND_LENGTH } from './testCommand';
import { isCheckCommandMap, type CheckCommandMap } from './workflowCheck';
import { DEFAULT_GLOBAL_DAILY_CAP, MAX_GLOBAL_DAILY_CAP } from './workflowArming';
import {
  DEFAULT_PERMISSION_TIMEOUT_SECONDS,
  DEFAULT_DISCOVERY_MODE,
  DISCOVERY_MODES,
  MAX_PERMISSION_TIMEOUT_SECONDS,
  MAX_SESSION_ALIAS,
  MAX_SESSION_ALIASES,
  MIN_PERMISSION_TIMEOUT_SECONDS,
  type DiscoveryMode,
} from './external';
import { DEFAULT_MODULES_PREFS, isModulesPrefs, type ModulesPrefs } from './dashModules/prefs';
import { VIEW_IDS, type ViewId } from './views';
import {
  DEFAULT_PRO_STRIP,
  DEFAULT_PRO_THEME,
  DEFAULT_UI_MODE,
  PRO_THEMES,
  UI_MODES,
  isProStrip,
  type ProStrip,
  type ProTheme,
  type UiMode,
} from './uiMode';
import {
  isMoodTrackPrefs,
  isMusicFolderSetting,
  isMusicSource,
  type MoodTrackPrefs,
  type MusicSource,
} from './music/types';
import { isSpotifyShortcutList, type SpotifyShortcut } from './music/spotify';

export const GRAPHICS_QUALITIES = ['high', 'low', 'off'] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

// The sound effects: the Warm kit (synthesized, soft, one key) or the Classic recorded interface
// sounds.
export const SOUND_STYLES = ['warm', 'classic'] as const;
export type SoundStyle = (typeof SOUND_STYLES)[number];

export const REDUCED_MOTION_MODES = ['system', 'on', 'off'] as const;
export type ReducedMotion = (typeof REDUCED_MOTION_MODES)[number];

export const SKY_MODES = ['clock', 'golden', 'day', 'night'] as const;
export type SkyMode = (typeof SKY_MODES)[number];

export const MONITOR_VIEWS = VIEW_IDS;
export type MonitorView = ViewId;

export const DESK_DISPLAYS = ['primary', 'all'] as const;
export type DeskDisplays = (typeof DESK_DISPLAYS)[number];

export const DESK_PANEL_EDGES = ['off', 'left', 'right'] as const;
export type DeskPanelEdge = (typeof DESK_PANEL_EDGES)[number];

export interface SettingsValues {
  // 0..1 volume sliders.
  'audio.master': number;
  'audio.music': number;
  'audio.sfx': number;
  'audio.voice': number;
  'audio.ambience': number;
  'audio.ambienceOn': boolean;
  'audio.muted': boolean;
  'audio.onboarded': boolean;
  'audio.musicInDeskMode': boolean;
  /** Fade out and pause when the app is hidden or the computer is locked */
  'audio.pauseWhenHidden': boolean;
  'audio.soundStyle': SoundStyle;
  'graphics.quality': GraphicsQuality;
  'scene.sky': SkyMode;
  'scene.goldenIntroSeen': boolean;
  'ui.reducedMotion': ReducedMotion;
  // how many sessions have started (capped); the "click to chat" hint shows for the first
  // HINT_SESSIONS.
  'ui.hintSessions': number;
  'ui.monitorView': MonitorView;
  // The view Professional mode shows (it has no 3D office): the Board or the Dashboard.
  'ui.proView': MonitorView;
  'ui.dashboardModules': ModulesPrefs;
  'ui.proDashboard': ModulesPrefs;
  'ui.mode': UiMode;
  // The small "Prefer a plain operations console?" card (offered once, after the first-run setup)
  // was answered.
  'ui.proOfferSeen': boolean;
  // The app version whose "What's new" card the user last saw ('' = a first install, told nothing).
  'ui.lastSeenVersion': string;
  /** Professional mode: dark (default), light, or follow the computer */
  'ui.proTheme': ProTheme;
  'ui.proSounds': boolean;
  'ui.proStrip': ProStrip;
  'ui.confirmQuit': boolean;
  'ui.openAtLogin': boolean;
  'ui.keepInTray': boolean;
  'agents.allowApiKey': boolean;
  'ui.trayNoticeShown': boolean;
  /** Spoken narration on or off for every agent (captions go with it) */
  'voice.narration': boolean;
  'voice.pttHotkey': string;
  'hotkeys.bindings': Partial<Record<HotkeyId, string>>;
  'voice.previewSeconds': number;
  'characters.excluded': string[];
  // characters that are out of the random pool by default which the user opted back in.
  'characters.included': string[];
  'characters.accepted': string[];
  'characters.favorites': string[];
  // Give every agent a fresh random character at each launch instead of keeping its own.
  'characters.reshuffle': boolean;
  'characters.castRefreshed': boolean;
  'characters.castVersion': number;
  'project.testCommands': Record<string, string>;
  'project.lastParent': string;
  'workflows.checkCommands': CheckCommandMap;
  'workflows.globalDailyCap': number;
  'workflows.quietHours': boolean;
  'workflows.quietStart': number;
  'workflows.quietEnd': number;
  // seconds a terminal session's permission card waits for you before its own prompt takes over.
  'external.permissionTimeoutSeconds': number;
  // Show Claude Code sessions that are already running (read from their transcripts, read-only)
  'external.discoverTranscripts': DiscoveryMode;
  'external.sessionAliases': Record<string, string>;
  'external.attachDismissedFolders': string[];
  /** Desk buddies: quiet hours (naps only, no social or big behaviours) */
  'desk.quietHours': boolean;
  'desk.quietStart': number;
  'desk.quietEnd': number;
  'desk.displays': DeskDisplays;
  'desk.hideInFullscreen': boolean;
  /** The first-run welcome was finished or skipped. Settings > "Show the welcome again" resets it. */
  'onboarding.completed': boolean;
  'desk.panelEdge': DeskPanelEdge;
  // The character that is YOU in the office (a roster id, or your own VRM's); '' = the default
  // avatar
  'owner.avatar': string;
  'owner.showAvatar': boolean;
  /** Your avatar carries handed-off folders (instead of the sending agent). Purely visual. */
  'owner.carriesHandoffs': boolean;
  'rooms.current': string;
  'rooms.dismissedFolders': string[];
  'rooms.autoConnect': boolean;
  'rooms.removedFolders': string[];
  // Crew House, first person: the field of view in degrees (60 to 100).
  'house.fov': number;
  // Crew House: how fast the mouse turns the view (1 = normal; 0.25 to 3).
  'house.mouseSensitivity': number;
  'house.invertY': boolean;
  // Crew House: a little head bob while walking (never with reduced motion).
  'house.headBob': boolean;
  'house.botsPrankBack': boolean;
  /** Calls (an agent rings you): one switch per category of fact that can ring */
  'calls.attention': boolean;
  'calls.dangerApproval': boolean;
  'calls.slowApproval': boolean;
  'calls.usageLimit': boolean;
  'calls.toolFailures': boolean;
  'calls.collision': boolean;
  'calls.guardBlock': boolean;
  'calls.testsRed': boolean;
  'calls.sessionEnded': boolean;
  'calls.offTrack': boolean;
  'calls.dangerApprovalMinutes': number;
  'calls.approvalMinutes': number;
  /** How many times in a row the same tool must fail for one agent before it rings */
  'calls.toolFailureCount': number;
  'calls.dnd': boolean;
  'calls.dndStart': number;
  'calls.dndEnd': number;
  'calls.dndAllowCritical': boolean;
  'calls.osNotifications': boolean;
  /** the ring sound (it still obeys the audio mute and volume settings) */
  'calls.sound': boolean;
  'monitor.offTrack': boolean;
  'music.source': MusicSource;
  'music.mixIncludesMine': boolean;
  /** The user's music folder, '' = none. Written only by main's folder dialog (MAIN_ONLY_SETTINGS). */
  'music.folder': string;
  'music.myShuffle': boolean;
  'music.myAsIs': boolean;
  'music.moodTracks': MoodTrackPrefs;
  // Up to 8 Spotify links with the user's names; each opens in the Spotify app (no network from
  // Crew).
  'music.spotify': SpotifyShortcut[];
  // Opening a Spotify shortcut pauses Crew's own music (it resumes when the user presses play).
  'music.spotifyPausesMusic': boolean;
}

export type SettingKey = keyof SettingsValues;

export const SETTING_DEFAULTS: Readonly<SettingsValues> = {
  'audio.master': 0.8,
  'audio.music': 0.53,
  'audio.sfx': 0.35,
  'audio.voice': 0.8,
  'audio.ambience': 0.5,
  'audio.ambienceOn': true,
  'audio.muted': false,
  'audio.onboarded': false,
  'audio.musicInDeskMode': true,
  'audio.pauseWhenHidden': false,
  'audio.soundStyle': 'warm',
  'graphics.quality': 'high',
  'scene.sky': 'clock',
  'scene.goldenIntroSeen': false,
  'ui.reducedMotion': 'system',
  'ui.hintSessions': 0,
  'ui.monitorView': 'office',
  'ui.proView': 'dashboard',
  'ui.dashboardModules': DEFAULT_MODULES_PREFS,
  'ui.proDashboard': DEFAULT_MODULES_PREFS,
  'ui.mode': DEFAULT_UI_MODE,
  'ui.proOfferSeen': false,
  'ui.lastSeenVersion': '',
  'ui.proTheme': DEFAULT_PRO_THEME,
  'ui.proSounds': false,
  'ui.proStrip': DEFAULT_PRO_STRIP,
  'ui.confirmQuit': true,
  'ui.openAtLogin': false,
  'ui.keepInTray': true,
  'agents.allowApiKey': false,
  'ui.trayNoticeShown': false,
  'voice.narration': false,
  'voice.pttHotkey': 'Backquote',
  'hotkeys.bindings': {},
  'voice.previewSeconds': 3,
  'characters.excluded': [],
  'characters.included': [],
  'characters.accepted': [],
  'characters.favorites': [],
  'characters.reshuffle': false,
  'characters.castRefreshed': false,
  'characters.castVersion': 0,
  'project.testCommands': {},
  'project.lastParent': '',
  'workflows.checkCommands': {},
  'workflows.globalDailyCap': DEFAULT_GLOBAL_DAILY_CAP,
  'workflows.quietHours': false,
  'workflows.quietStart': 22,
  'workflows.quietEnd': 7,
  'external.permissionTimeoutSeconds': DEFAULT_PERMISSION_TIMEOUT_SECONDS,
  'external.discoverTranscripts': DEFAULT_DISCOVERY_MODE,
  'external.sessionAliases': {},
  'external.attachDismissedFolders': [],
  'desk.quietHours': true,
  'desk.quietStart': 22,
  'desk.quietEnd': 7,
  'desk.displays': 'primary',
  'desk.hideInFullscreen': true,
  'onboarding.completed': false,
  'desk.panelEdge': 'off',
  'owner.avatar': '',
  'owner.showAvatar': true,
  'owner.carriesHandoffs': false,
  'rooms.current': '',
  'rooms.dismissedFolders': [],
  'rooms.autoConnect': false,
  'rooms.removedFolders': [],
  'house.fov': 75,
  'house.mouseSensitivity': 1,
  'house.invertY': false,
  'house.headBob': true,
  'house.botsPrankBack': false,
  'calls.attention': true,
  'calls.dangerApproval': true,
  'calls.slowApproval': true,
  'calls.usageLimit': true,
  'calls.toolFailures': true,
  'calls.collision': true,
  'calls.guardBlock': true,
  'calls.testsRed': true,
  'calls.sessionEnded': true,
  'calls.offTrack': true,
  'calls.dangerApprovalMinutes': 2,
  'calls.approvalMinutes': 10,
  'calls.toolFailureCount': 3,
  'calls.dnd': false,
  'calls.dndStart': 22,
  'calls.dndEnd': 7,
  'calls.dndAllowCritical': true,
  'calls.osNotifications': true,
  'calls.sound': true,
  'monitor.offTrack': true,
  'music.source': 'mix',
  'music.mixIncludesMine': false,
  'music.folder': '',
  'music.myShuffle': true,
  'music.myAsIs': true,
  'music.moodTracks': {},
  'music.spotify': [],
  'music.spotifyPausesMusic': true,
};

export const SETTING_KEYS = Object.keys(SETTING_DEFAULTS) as SettingKey[];

type Validator<T> = (value: unknown) => value is T;

const isVolume: Validator<number> = (v): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
const isBool: Validator<boolean> = (v): v is boolean => typeof v === 'boolean';
const oneOf =
  <T extends string>(allowed: readonly T[]): Validator<T> =>
  (v): v is T =>
    typeof v === 'string' && (allowed as readonly string[]).includes(v);

// A KeyboardEvent.code: letters and digits only ("Backquote", "KeyV", "F9").
const isKeyCode: Validator<string> = (v): v is string =>
  typeof v === 'string' && /^[A-Z][A-Za-z0-9]{0,23}$/.test(v) && !PTT_FORBIDDEN_KEYS.includes(v);
const isHour: Validator<number> = (v): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 23;
const isPreviewSeconds: Validator<number> = (v): v is number =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= MIN_PREVIEW_SECONDS &&
  v <= MAX_PREVIEW_SECONDS;

export const MAX_TEST_COMMAND_WORKSPACES = 64;
const MAX_WORKSPACE_PATH_LENGTH = 1000;

const hasControlChars = (text: string) => [...text].some((c) => c.charCodeAt(0) < 32);

const isTestCommandMap: Validator<Record<string, string>> = (v): v is Record<string, string> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  if (entries.length > MAX_TEST_COMMAND_WORKSPACES) return false;
  return entries.every(
    ([path, command]) =>
      path !== '' &&
      path.length <= MAX_WORKSPACE_PATH_LENGTH &&
      typeof command === 'string' &&
      command.length <= MAX_TEST_COMMAND_LENGTH &&
      !hasControlChars(command),
  );
};

export function testCommandFor(
  settings: Pick<SettingsValues, 'project.testCommands'>,
  workspace: string,
): string {
  const map = settings['project.testCommands'];
  return Object.hasOwn(map, workspace) ? (map[workspace] ?? '').trim() : '';
}

export const PTT_FORBIDDEN_KEYS: readonly string[] = [
  'Enter',
  'Escape',
  'Tab',
  'Backspace',
  'Delete',
];
const isPermissionTimeout: Validator<number> = (v): v is number =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= MIN_PERMISSION_TIMEOUT_SECONDS &&
  v <= MAX_PERMISSION_TIMEOUT_SECONDS;
/** The bottom hint ("Click to chat") shows for this many sessions, then never again */
export const HINT_SESSIONS = 3;
const MAX_SESSION_COUNT = 1000;
const isSessionCount: Validator<number> = (v): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_SESSION_COUNT;

export const MIN_PREVIEW_SECONDS = 1;
export const MAX_PREVIEW_SECONDS = 10;
const CHARACTER_ID = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const isIdList: Validator<string[]> = (v): v is string[] =>
  Array.isArray(v) &&
  v.length <= 200 &&
  v.every((id) => typeof id === 'string' && CHARACTER_ID.test(id)) &&
  new Set(v).size === v.length;

const isAvatarId: Validator<string> = (v): v is string =>
  typeof v === 'string' && (v === '' || CHARACTER_ID.test(v));

/** { sessionId: alias }: at most 200 entries, ids up to 200 characters, aliases 1 to 40 characters */
const isSessionAliases: Validator<Record<string, string>> = (v): v is Record<string, string> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  return (
    entries.length <= MAX_SESSION_ALIASES &&
    entries.every(
      ([id, alias]) =>
        id.length > 0 &&
        id.length <= 200 &&
        typeof alias === 'string' &&
        alias.trim().length > 0 &&
        alias.length <= MAX_SESSION_ALIAS,
    )
  );
};

const isFolderList: Validator<string[]> = (v): v is string[] =>
  Array.isArray(v) &&
  v.length <= 100 &&
  v.every(
    (x) =>
      typeof x === 'string' &&
      x.length > 0 &&
      x.length <= 1024 &&
      !x.includes(String.fromCharCode(0)),
  );

const isParentFolder: Validator<string> = (v): v is string =>
  typeof v === 'string' && v.length <= 1024 && !v.includes(String.fromCharCode(0));

const isRoomId: Validator<string> = (v): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{0,64}$/.test(v);
// Crew House first person: the field of view range (degrees) and the mouse sensitivity range.
export const HOUSE_FOV_RANGE = { min: 60, max: 100 } as const;
export const HOUSE_SENSITIVITY_RANGE = { min: 0.25, max: 3 } as const;
const isFov: Validator<number> = (v): v is number =>
  typeof v === 'number' &&
  Number.isFinite(v) &&
  v >= HOUSE_FOV_RANGE.min &&
  v <= HOUSE_FOV_RANGE.max;
const isSensitivity: Validator<number> = (v): v is number =>
  typeof v === 'number' &&
  Number.isFinite(v) &&
  v >= HOUSE_SENSITIVITY_RANGE.min &&
  v <= HOUSE_SENSITIVITY_RANGE.max;

export const CALL_MINUTES_RANGE = { min: 1, max: 240 } as const;
export const CALL_FAILURE_RANGE = { min: 2, max: 10 } as const;
const isCallMinutes: Validator<number> = (v): v is number =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= CALL_MINUTES_RANGE.min &&
  v <= CALL_MINUTES_RANGE.max;
const isFailureCount: Validator<number> = (v): v is number =>
  typeof v === 'number' &&
  Number.isInteger(v) &&
  v >= CALL_FAILURE_RANGE.min &&
  v <= CALL_FAILURE_RANGE.max;

const VALIDATORS: { [K in SettingKey]: Validator<SettingsValues[K]> } = {
  'audio.master': isVolume,
  'audio.music': isVolume,
  'audio.sfx': isVolume,
  'audio.voice': isVolume,
  'audio.ambience': isVolume,
  'audio.ambienceOn': isBool,
  'audio.muted': isBool,
  'audio.onboarded': isBool,
  'audio.musicInDeskMode': isBool,
  'audio.pauseWhenHidden': isBool,
  'audio.soundStyle': oneOf(SOUND_STYLES),
  'graphics.quality': oneOf(GRAPHICS_QUALITIES),
  'scene.sky': oneOf(SKY_MODES),
  'scene.goldenIntroSeen': isBool,
  'ui.reducedMotion': oneOf(REDUCED_MOTION_MODES),
  'ui.hintSessions': isSessionCount,
  'ui.monitorView': oneOf(MONITOR_VIEWS),
  'ui.proView': oneOf(MONITOR_VIEWS),
  'ui.dashboardModules': isModulesPrefs,
  'ui.proDashboard': isModulesPrefs,
  'ui.mode': oneOf(UI_MODES),
  'ui.proOfferSeen': isBool,
  'ui.lastSeenVersion': (v): v is string =>
    typeof v === 'string' && /^[0-9A-Za-z.+-]{0,32}$/.test(v),
  'ui.proTheme': oneOf(PRO_THEMES),
  'ui.proSounds': isBool,
  'ui.proStrip': isProStrip,
  'ui.confirmQuit': isBool,
  'ui.openAtLogin': isBool,
  'ui.keepInTray': isBool,
  'agents.allowApiKey': isBool,
  'ui.trayNoticeShown': isBool,
  'voice.narration': isBool,
  'voice.pttHotkey': isKeyCode,
  'hotkeys.bindings': isHotkeyBindings,
  'voice.previewSeconds': isPreviewSeconds,
  'characters.excluded': isIdList,
  'characters.included': isIdList,
  'characters.accepted': isIdList,
  'characters.favorites': isIdList,
  'characters.reshuffle': isBool,
  'characters.castRefreshed': isBool,
  'characters.castVersion': (v): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1000,
  'project.testCommands': isTestCommandMap,
  'project.lastParent': isParentFolder,
  'workflows.checkCommands': isCheckCommandMap,
  'workflows.globalDailyCap': (v): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_GLOBAL_DAILY_CAP,
  'workflows.quietHours': isBool,
  'workflows.quietStart': isHour,
  'workflows.quietEnd': isHour,
  'external.permissionTimeoutSeconds': isPermissionTimeout,
  'external.discoverTranscripts': oneOf(DISCOVERY_MODES),
  'external.sessionAliases': isSessionAliases,
  'external.attachDismissedFolders': isFolderList,
  'desk.quietHours': isBool,
  'desk.quietStart': isHour,
  'desk.quietEnd': isHour,
  'desk.displays': oneOf(DESK_DISPLAYS),
  'desk.hideInFullscreen': isBool,
  'onboarding.completed': isBool,
  'desk.panelEdge': oneOf(DESK_PANEL_EDGES),
  'owner.avatar': isAvatarId,
  'owner.showAvatar': isBool,
  'owner.carriesHandoffs': isBool,
  'rooms.current': isRoomId,
  'rooms.dismissedFolders': isFolderList,
  'rooms.autoConnect': isBool,
  'rooms.removedFolders': isFolderList,
  'house.fov': isFov,
  'house.mouseSensitivity': isSensitivity,
  'house.invertY': isBool,
  'house.headBob': isBool,
  'house.botsPrankBack': isBool,
  'calls.attention': isBool,
  'calls.dangerApproval': isBool,
  'calls.slowApproval': isBool,
  'calls.usageLimit': isBool,
  'calls.toolFailures': isBool,
  'calls.collision': isBool,
  'calls.guardBlock': isBool,
  'calls.testsRed': isBool,
  'calls.sessionEnded': isBool,
  'calls.offTrack': isBool,
  'calls.dangerApprovalMinutes': isCallMinutes,
  'calls.approvalMinutes': isCallMinutes,
  'calls.toolFailureCount': isFailureCount,
  'calls.dnd': isBool,
  'calls.dndStart': isHour,
  'calls.dndEnd': isHour,
  'calls.dndAllowCritical': isBool,
  'calls.osNotifications': isBool,
  'calls.sound': isBool,
  'monitor.offTrack': isBool,
  'music.source': isMusicSource,
  'music.mixIncludesMine': isBool,
  'music.folder': isMusicFolderSetting,
  'music.myShuffle': isBool,
  'music.myAsIs': isBool,
  'music.moodTracks': isMoodTrackPrefs,
  'music.spotify': isSpotifyShortcutList,
  'music.spotifyPausesMusic': isBool,
};

/** Is this string one of the setting keys? (Own keys only: "toString" and "__proto__" are not.) */
export function isSettingKey(key: unknown): key is SettingKey {
  return typeof key === 'string' && Object.hasOwn(SETTING_DEFAULTS, key);
}

export type SettingCheck<K extends SettingKey> =
  { ok: true; value: SettingsValues[K] } | { ok: false; error: string };

export function validateSetting<K extends SettingKey>(key: K, value: unknown): SettingCheck<K> {
  if (!isSettingKey(key)) return { ok: false, error: 'Unknown setting.' };
  const validator = VALIDATORS[key] as Validator<SettingsValues[K]>;
  if (!validator(value)) return { ok: false, error: `Invalid value for ${key}.` };
  return { ok: true, value };
}

export type ParsedSetting = { [K in SettingKey]: { key: K; value: SettingsValues[K] } }[SettingKey];

export function parseSettingInput(
  key: unknown,
  value: unknown,
): { ok: true; setting: ParsedSetting } | { ok: false; error: string } {
  if (!isSettingKey(key)) return { ok: false, error: 'Unknown setting.' };
  const checked = validateSetting(key, value);
  if (!checked.ok) return checked;
  return { ok: true, setting: { key, value: checked.value } as ParsedSetting };
}

/** All defaults plus any stored values that pass validation (bad stored values are ignored) */
export function mergeSettings(stored: Readonly<Record<string, unknown>>): SettingsValues {
  const result: SettingsValues = { ...SETTING_DEFAULTS };
  for (const key of SETTING_KEYS) {
    if (!(key in stored)) continue;
    const checked = validateSetting(key, stored[key]);
    if (checked.ok) (result as unknown as Record<string, unknown>)[key] = checked.value;
  }
  return result;
}

export type SetSettingResult =
  { ok: true; settings: SettingsValues } | { ok: false; error: string };
