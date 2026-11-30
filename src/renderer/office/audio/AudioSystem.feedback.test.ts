import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTING_DEFAULTS, type SettingsValues } from '@shared/settings';
import { fakeContext } from './ambience/fakeAudio.testutil';
import { parseAudioConfig, type AudioConfig } from './audioConfig';
import type { Cue } from './audioTriggers';
import { BURST_SOFT_GAIN } from './burst';
import {
  LEVEL_CLINKS,
  PURCHASE_CLINKS,
  START_QUIET_MS,
  UNMUTE_CLICK_DELAY_MS,
} from './feedbackSounds';
import { applyWarmKit } from './warm/kit';

const classic = parseAudioConfig(
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../../assets/audio/audio.json'), 'utf8'),
  ),
) as AudioConfig;
const warm = applyWarmKit(classic);

interface Played {
  event: string;
  gainScale?: number;
  step?: number;
}

interface Inside {
  settings: SettingsValues;
  hidden: boolean;
  desk: boolean;
  applySettings(): void;
  handleCue(cue: Cue): void;
}

let clock = 0;

async function makeSystem(config: AudioConfig = warm) {
  const { AudioSystem } = await import('./AudioSystem');
  const system = new AudioSystem(
    { getScreenX: () => null, isDeskMode: () => false },
    { now: () => clock, rng: () => 0.5, hour: () => 12 },
  );
  const played: Played[] = [];
  system.sfx = {
    hasEvent: (e: string) => e in config.events,
    play: (event: string, options: { gainScale?: number; step?: number } = {}) => {
      played.push({
        event,
        ...(options.gainScale !== undefined ? { gainScale: options.gainScale } : {}),
        ...(options.step !== undefined ? { step: options.step } : {}),
      });
      return 1;
    },
  } as unknown as NonNullable<typeof system.sfx>;
  system.config = config;
  const inside = system as unknown as Inside;
  const set = (patch: Partial<SettingsValues>) => {
    inside.settings = { ...inside.settings, ...patch };
    inside.applySettings();
  };
  return { system, inside, played, set };
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = 0;
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('AudioContext', function FakeAudioContext() {
    const ctx = fakeContext().ctx as unknown as { state: string };
    ctx.state = 'running';
    return ctx;
  } as unknown as typeof AudioContext);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('AudioSystem: when an effect may play', () => {
  it('is quiet at app start, then plays', async () => {
    const { system, played } = await makeSystem();
    clock = START_QUIET_MS - 1;
    system.playUi('press');
    expect(played).toEqual([]);
    clock = START_QUIET_MS;
    system.playUi('press');
    expect(played).toEqual([{ event: 'press' }]);
  });

  it('obeys mute and the master and effects sliders, for the UI, the coin and the agent cues alike', async () => {
    const { system, inside, played, set } = await makeSystem();
    clock = 10_000;
    for (const patch of [{ 'audio.muted': true }, { 'audio.master': 0 }, { 'audio.sfx': 0 }]) {
      set({ ...SETTING_DEFAULTS, ...patch });
      system.playUi('send');
      system.playUi('coin');
      inside.handleCue({ type: 'play', event: 'doneChime', agentId: 'a' });
      vi.advanceTimersByTime(2000);
      clock += 5000;
    }
    expect(played).toEqual([]);
  });

  it('plays one soft click once the sound comes back on (whatever turned it on), and none when muting', async () => {
    const { played, set } = await makeSystem();
    clock = 10_000;
    set({ 'audio.muted': true });
    vi.advanceTimersByTime(1000);
    expect(played).toEqual([]);
    set({ 'audio.muted': false });
    expect(played).toEqual([]); // not before the level has risen
    vi.advanceTimersByTime(UNMUTE_CLICK_DELAY_MS);
    expect(played).toEqual([{ event: 'toggleOn' }]);
  });

  it('keeps the cues of the owner’s actions out of a hidden window, but not the needs-you cues', async () => {
    const { system, inside, played } = await makeSystem();
    clock = 10_000;
    inside.hidden = true;
    system.playUi('send');
    system.playUi('purchase');
    system.playUi('roomSwitch');
    inside.handleCue({ type: 'play', event: 'approvalAllow', agentId: 'a' });
    vi.advanceTimersByTime(1000);
    expect(played).toEqual([]);
    inside.handleCue({ type: 'play', event: 'approvalKnock', agentId: 'a' });
    expect(played).toEqual([{ event: 'approvalKnock' }]);
    // the desk-mode strip counts as present
    inside.desk = true;
    system.playUi('send');
    expect(played.at(-1)).toEqual({ event: 'send' });
  });
});

describe('AudioSystem: the window closed to the tray', () => {
  it('stops the music and the ambience, keeps them for a minimized window, and leaves the needs-you cues alone', async () => {
    vi.stubGlobal('document', { visibilityState: 'visible' }); // (the office page is never told that it is hidden)
    const { system, inside, played } = await makeSystem();
    const music: boolean[] = [];
    const rooms: boolean[] = [];
    const parts = system as unknown as {
      director: unknown;
      ambience: unknown;
      options: { isWindowHidden: () => boolean; isWindowClosed: () => boolean };
      pollHidden(): void;
    };
    parts.director = { setEnabled: (on: boolean) => music.push(on) };
    parts.ambience = {
      setAllowed: (on: boolean) => rooms.push(on),
      setPreviewAllowed: () => undefined,
    };
    const poll = (hidden: boolean, closed: boolean): void => {
      parts.options.isWindowHidden = () => hidden;
      parts.options.isWindowClosed = () => closed;
      parts.pollHidden();
    };
    poll(true, false); // minimized
    expect([music.at(-1), rooms.at(-1)]).toEqual([true, true]);
    poll(true, true); // closed to the tray
    expect([music.at(-1), rooms.at(-1)]).toEqual([false, false]);
    clock = 10_000;
    inside.handleCue({ type: 'play', event: 'approvalKnock', agentId: 'a' });
    expect(played).toEqual([{ event: 'approvalKnock' }]);
    poll(false, false); // back on screen
    expect([music.at(-1), rooms.at(-1)]).toEqual([true, true]);
  });
});

describe('AudioSystem: several agents at once', () => {
  it('rings the first done in full, the second softer without its stinger, and drops the third', async () => {
    const { inside, played } = await makeSystem();
    clock = 10_000;
    for (const id of ['a', 'b', 'c']) {
      inside.handleCue({ type: 'play', event: 'doneChime', agentId: id });
      inside.handleCue({ type: 'play', event: 'stingerDone', agentId: id });
      clock += 200;
    }
    expect(played).toEqual([
      { event: 'doneChime' },
      { event: 'stingerDone' },
      { event: 'doneChime', gainScale: BURST_SOFT_GAIN },
    ]);
  });

  it('lets the owner’s nudge step aside for an agent’s error that just sounded', async () => {
    const { system, inside, played } = await makeSystem();
    clock = 10_000;
    inside.handleCue({ type: 'play', event: 'errorThud', agentId: 'a' });
    clock += 500;
    system.playUi('uiNudge');
    expect(played.map((p) => p.event)).toEqual(['errorThud']);
    clock += 5000;
    system.playUi('uiNudge');
    expect(played.map((p) => p.event)).toEqual(['errorThud', 'uiNudge']);
  });
});

describe('AudioSystem: the feedback sounds', () => {
  it('a purchase is two clinks, a new level the rising run, a room trip the soft whoosh', async () => {
    const { system, played } = await makeSystem();
    clock = 10_000;
    system.playUi('purchase');
    vi.advanceTimersByTime(1000);
    expect(played).toEqual(PURCHASE_CLINKS.map((c) => ({ event: 'coin', step: c.step })));
    played.length = 0;
    system.playUi('levelUp');
    vi.advanceTimersByTime(1000);
    expect(played).toEqual(LEVEL_CLINKS.map((c) => ({ event: 'coin', step: c.step })));
    played.length = 0;
    system.playUi('roomSwitch');
    expect(played).toEqual([{ event: 'handoffWhoosh', gainScale: 0.45 }]);
  });

  it('Classic plays its nearest recording for the Warm-only cues, or nothing', async () => {
    const { system, played } = await makeSystem(classic);
    clock = 10_000;
    system.playUi('send');
    system.playUi('toggleOn');
    system.playUi('uiNudge');
    expect(played.map((p) => p.event)).toEqual(['subagentPop', 'toggle']);
  });

  it('stops every pending clink when it stops', async () => {
    const { system, played } = await makeSystem();
    clock = 10_000;
    system.playUi('levelUp');
    system.stop();
    vi.advanceTimersByTime(2000);
    expect(played.length).toBeLessThanOrEqual(1); // the first clink plays at once; the rest never
  });
});
