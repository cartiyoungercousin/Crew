import { describe, expect, it } from 'vitest';
import {
  DEFAULT_HOLD_MS,
  MoodMachine,
  energyFor,
  isNightHour,
  musicAllowed,
  selectMood,
  sfxAllowed,
  type AudioLevels,
  type OfficeSummary,
} from './mood';

const idle: OfficeSummary = { agents: 3, working: 0, pendingApprovals: 0 };
const working = (n: number): OfficeSummary => ({ agents: 5, working: n, pendingApprovals: 0 });
const NOON = 12;
const MIDNIGHT = 0;

describe('selectMood', () => {
  it('is calm when everyone is idle (and when the office is empty)', () => {
    expect(selectMood(idle, NOON).mood).toBe('calm');
    expect(selectMood({ agents: 0, working: 0, pendingApprovals: 0 }, NOON).mood).toBe('calm');
  });

  it('is focused when anyone works, busy from two agents', () => {
    expect(selectMood(working(1), NOON)).toMatchObject({ mood: 'focused', busy: false });
    expect(selectMood(working(2), NOON)).toMatchObject({ mood: 'focused', busy: true });
  });

  it('is attentive while an approval waits, but keeps the playlist underneath', () => {
    const sel = selectMood({ agents: 2, working: 1, pendingApprovals: 1 }, NOON);
    expect(sel.mood).toBe('attentive');
    expect(sel.attentive).toBe(true);
    expect(sel.playlist).toBe('focused');
  });

  it('is late-night on the real clock from 19:00 to 06:00, even while agents work', () => {
    for (const hour of [19, 22, 23, 0, 3, 5]) {
      expect(isNightHour(hour)).toBe(true);
      expect(selectMood(working(3), hour).playlist).toBe('late-night');
      expect(selectMood(idle, hour).playlist).toBe('late-night');
    }
    for (const hour of [6, 9, 12, 18]) {
      expect(isNightHour(hour)).toBe(false);
    }
    expect(selectMood(working(3), 18).playlist).toBe('focused');
    expect(selectMood(working(3), 6).playlist).toBe('focused');
  });

  it('never marks the night as busy (the jazz track is daytime only)', () => {
    expect(selectMood(working(4), MIDNIGHT).busy).toBe(false);
  });

  it('energy rises with the number of working agents and stays in 0..1', () => {
    expect(energyFor(0)).toBe(0);
    expect(energyFor(1)).toBeCloseTo(0.2);
    expect(energyFor(5)).toBe(1);
    expect(energyFor(12)).toBe(1);
    expect(energyFor(-3)).toBe(0);
    expect(selectMood(working(3), NOON).energy).toBeCloseTo(0.6);
  });
});

describe('MoodMachine hysteresis', () => {
  it('commits the first state at once so the music can start', () => {
    const machine = new MoodMachine();
    const frame = machine.update(idle, NOON, 0);
    expect(frame).toMatchObject({ playlist: 'calm', changed: true });
  });

  it('waits 10 seconds before changing the playlist', () => {
    const machine = new MoodMachine();
    machine.update(idle, NOON, 0);
    expect(machine.update(working(1), NOON, 1000).playlist).toBe('calm');
    expect(machine.update(working(1), NOON, 5000).playlist).toBe('calm');
    expect(machine.update(working(1), NOON, 10_999).playlist).toBe('calm');
    const frame = machine.update(working(1), NOON, 1000 + DEFAULT_HOLD_MS);
    expect(frame).toMatchObject({ playlist: 'focused', changed: true });
  });

  it('forgets a change that did not last (no flip-flop)', () => {
    const machine = new MoodMachine();
    machine.update(idle, NOON, 0);
    machine.update(working(1), NOON, 1000); // starts the wait
    machine.update(idle, NOON, 6000);
    machine.update(working(1), NOON, 7000); // a new wait starts at 7 s
    expect(machine.update(working(1), NOON, 16_000).playlist).toBe('calm');
    expect(machine.update(working(1), NOON, 17_000).playlist).toBe('focused');
  });

  it('applies the same wait to the busy tier and to going back to calm', () => {
    const machine = new MoodMachine();
    machine.update(working(1), NOON, 0);
    expect(machine.update(working(3), NOON, 2000).busy).toBe(false);
    expect(machine.update(working(3), NOON, 12_000).busy).toBe(true);
    expect(machine.update(idle, NOON, 13_000).playlist).toBe('focused');
    expect(machine.update(idle, NOON, 23_000).playlist).toBe('calm');
  });

  it('switches to late-night only after the night has held for 10 seconds', () => {
    const machine = new MoodMachine();
    machine.update(idle, 18, 0);
    expect(machine.update(idle, 19, 1000).playlist).toBe('calm');
    expect(machine.update(idle, 19, 11_000)).toMatchObject({ playlist: 'late-night', night: true });
  });

  it('applies the attentive dip and the energy dial immediately', () => {
    const machine = new MoodMachine();
    machine.update(idle, NOON, 0);
    const frame = machine.update({ agents: 3, working: 2, pendingApprovals: 1 }, NOON, 100);
    expect(frame.attentive).toBe(true);
    expect(frame.energy).toBeCloseTo(0.4);
    expect(frame.playlist).toBe('calm');
    expect(machine.update(working(2), NOON, 200).attentive).toBe(false);
  });

  it('commits again from scratch after reset()', () => {
    const machine = new MoodMachine();
    machine.update(idle, NOON, 0);
    machine.reset();
    expect(machine.update(working(1), NOON, 50)).toMatchObject({
      playlist: 'focused',
      changed: true,
    });
  });
});

describe('desk mode and mute policy', () => {
  const levels: AudioLevels = {
    master: 0.8,
    music: 0.25,
    sfx: 0.35,
    voice: 0.8,
    muted: false,
    musicInDeskMode: false,
  };

  it('plays music in the office and effects only in desk mode', () => {
    expect(musicAllowed(levels, false)).toBe(true);
    expect(musicAllowed(levels, true)).toBe(false);
    expect(sfxAllowed(levels)).toBe(true);
  });

  it('plays music in desk mode when the owner turned it on', () => {
    expect(musicAllowed({ ...levels, musicInDeskMode: true }, true)).toBe(true);
  });

  it('mute and zero volumes silence what they should', () => {
    expect(musicAllowed({ ...levels, muted: true }, false)).toBe(false);
    expect(sfxAllowed({ ...levels, muted: true })).toBe(false);
    expect(musicAllowed({ ...levels, music: 0 }, false)).toBe(false);
    expect(sfxAllowed({ ...levels, music: 0 })).toBe(true);
    expect(sfxAllowed({ ...levels, sfx: 0 })).toBe(false);
    expect(sfxAllowed({ ...levels, master: 0 })).toBe(false);
  });
});
