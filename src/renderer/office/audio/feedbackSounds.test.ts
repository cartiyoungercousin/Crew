import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAudioConfig, type AudioConfig } from './audioConfig';
import {
  CLASSIC_FALLBACK,
  LEVEL_CLINKS,
  PURCHASE_CLINKS,
  ROOM_SWITCH,
  START_QUIET_MS,
  VISIBLE_ONLY,
  canPlayEffect,
  resolveEvent,
  visibleEnough,
  type EffectGate,
} from './feedbackSounds';
import { applyWarmKit } from './warm/kit';
import { recipeFor } from './warm/recipes';

const classic = parseAudioConfig(
  JSON.parse(
    readFileSync(resolve(import.meta.dirname, '../../../../assets/audio/audio.json'), 'utf8'),
  ),
) as AudioConfig;
const warm = applyWarmKit(classic);

const open: EffectGate = {
  stopped: false,
  ready: true,
  silenced: false,
  muted: false,
  master: 0.8,
  sfx: 0.35,
  sinceStartMs: 60_000,
};

describe('canPlayEffect', () => {
  it('plays when everything is on', () => {
    expect(canPlayEffect(open)).toBe(true);
  });

  it('is silent while muted, with the master or effects slider at zero, faded out, stopped or not set up', () => {
    expect(canPlayEffect({ ...open, muted: true })).toBe(false);
    expect(canPlayEffect({ ...open, master: 0 })).toBe(false);
    expect(canPlayEffect({ ...open, sfx: 0 })).toBe(false);
    expect(canPlayEffect({ ...open, silenced: true })).toBe(false);
    expect(canPlayEffect({ ...open, stopped: true })).toBe(false);
    expect(canPlayEffect({ ...open, ready: false })).toBe(false);
  });

  it('never plays at app start', () => {
    expect(canPlayEffect({ ...open, sinceStartMs: 0 })).toBe(false);
    expect(canPlayEffect({ ...open, sinceStartMs: START_QUIET_MS - 1 })).toBe(false);
    expect(canPlayEffect({ ...open, sinceStartMs: START_QUIET_MS })).toBe(true);
  });
});

describe('visibleEnough', () => {
  it('keeps the cues of the owner’s own actions to a window they can see, or the desk-mode strip', () => {
    for (const cue of VISIBLE_ONLY) {
      expect(visibleEnough(cue, true, false), cue).toBe(false);
      expect(visibleEnough(cue, true, true), cue).toBe(true);
      expect(visibleEnough(cue, false, false), cue).toBe(true);
    }
  });

  it('keeps the rank-up run out of a hidden window too (its toast and glow are for a window the owner sees)', () => {
    expect(visibleEnough('rankUp', true, false)).toBe(false);
    expect(visibleEnough('rankUp', false, false)).toBe(true);
  });

  it('leaves the cues that always reached a hidden window alone (needs-you, done, error, the call ring)', () => {
    for (const cue of ['approvalKnock', 'stingerApproval', 'doneChime', 'errorThud', 'ring'])
      expect(visibleEnough(cue, true, false), cue).toBe(true);
  });
});

describe('the sound styles', () => {
  it('the Warm kit makes every cue the feedback asks for', () => {
    for (const e of ['send', 'approvalAllow', 'approvalDeny', 'uiNudge']) {
      expect(recipeFor(e), e).toBeDefined();
      expect(resolveEvent(e, (x) => x in warm.events)).toBe(e);
    }
  });

  it('Classic plays its nearest recording for them, or nothing, and never an event it does not have', () => {
    const has = (x: string) => x in classic.events;
    for (const [cue, fallback] of Object.entries(CLASSIC_FALLBACK)) {
      expect(has(cue), `${cue} is a Warm-only event`).toBe(false);
      if (fallback !== null) expect(has(fallback), `${cue} -> ${fallback}`).toBe(true);
      expect(resolveEvent(cue, has)).toBe(fallback);
    }
    expect(resolveEvent('doneChime', has)).toBe('doneChime');
    expect(resolveEvent('nonsense', has)).toBeNull();
  });

  it('the room-trip whoosh is a recording both styles have', () => {
    expect(ROOM_SWITCH.event in classic.events).toBe(true);
    expect(ROOM_SWITCH.event in warm.events).toBe(true);
    expect(ROOM_SWITCH.gain).toBeLessThan(1);
  });

  it('a level rises and resolves on the top of the combo scale; a purchase is two quick clinks; both stay inside the coin’s rate', () => {
    const steps = LEVEL_CLINKS.map((c) => c.step);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps[steps.length - 1]).toBe(5);
    expect(PURCHASE_CLINKS).toHaveLength(2);
    const coinGap = 1000 / (warm.events['coin']!.maxPerSecond ?? 1);
    for (const plan of [LEVEL_CLINKS, PURCHASE_CLINKS])
      for (let i = 1; i < plan.length; i++)
        expect(plan[i]!.atMs - plan[i - 1]!.atMs).toBeGreaterThan(coinGap);
    // and inside Classic's slower coin too
    const classicGap = 1000 / (classic.events['coin']!.maxPerSecond ?? 1);
    for (const plan of [LEVEL_CLINKS, PURCHASE_CLINKS])
      for (let i = 1; i < plan.length; i++)
        expect(plan[i]!.atMs - plan[i - 1]!.atMs).toBeGreaterThan(classicGap);
  });
});
