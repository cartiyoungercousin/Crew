import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_KINDS,
  ACTIVITY_RULES,
  LEVEL_CHANGE_DISTANCE_M,
  activityLabel,
  interruptFor,
  pickStation,
  sessionLength,
  shouldGiveUpWaiting,
  stationWeight,
  validateActivityAnchors,
  wantsLeisure,
  type PickInput,
  type StationCandidate,
} from './activities';

const cand = (
  c: Partial<StationCandidate> & Pick<StationCandidate, 'uid' | 'kind'>,
): StationCandidate => ({
  freePlayers: 1,
  present: 0,
  distance: 4,
  roomComfort: 0,
  hidden: false,
  ...c,
});
const input = (p: Partial<PickInput>): PickInput => ({
  candidates: [],
  hour: 14,
  recent: [],
  random: () => 0.5,
  ...p,
});

describe('activities', () => {
  it('only idle agents, after 20 s, go off to play', () => {
    expect(wantsLeisure('idle', 19)).toBe(false);
    expect(wantsLeisure('idle', 20)).toBe(true);
    expect(wantsLeisure('done', 25)).toBe(true);
    expect(wantsLeisure('editing', 60)).toBe(false);
  });

  it('work always wins: work states walk back, urgent ones sprint', () => {
    expect(interruptFor('idle')).toBe('none');
    expect(interruptFor('thinking')).toBe('walk');
    expect(interruptFor('needs_approval')).toBe('sprint');
    expect(interruptFor('error')).toBe('sprint');
  });

  it('full stations, zero preference and dark yards are never picked', () => {
    expect(stationWeight(cand({ uid: 'a', kind: 'arcade', freePlayers: 0 }), input({}))).toBe(0);
    expect(stationWeight(cand({ uid: 'a', kind: 'arcade' }), input({ prefs: { arcade: 0 } }))).toBe(
      0,
    );
    const hoop = cand({ uid: 'h', kind: 'basketball' });
    expect(stationWeight(hoop, input({ hour: 23 }))).toBe(0);
    expect(
      stationWeight(hoop, input({ hour: 23, owned: new Set(['yardLights']) })),
    ).toBeGreaterThan(0);
  });

  it('prefers near stations, partners waiting, and avoids the last activity', () => {
    const near = stationWeight(cand({ uid: 'a', kind: 'reading', distance: 2 }), input({}));
    const far = stationWeight(cand({ uid: 'b', kind: 'reading', distance: 18 }), input({}));
    expect(near).toBeGreaterThan(far);
    const waiting = stationWeight(cand({ uid: 'p', kind: 'pool', present: 1 }), input({}));
    const empty = stationWeight(cand({ uid: 'p', kind: 'pool', freePlayers: 2 }), input({}));
    expect(waiting).toBeGreaterThan(empty);
    const repeat = stationWeight(
      cand({ uid: 'a', kind: 'reading' }),
      input({ recent: ['reading'] }),
    );
    expect(repeat).toBeLessThan(near);
  });

  it('picks by weight, deterministically for a given random', () => {
    const candidates = [cand({ uid: 'a', kind: 'reading' }), cand({ uid: 'b', kind: 'arcade' })];
    expect(pickStation(input({ candidates, random: () => 0 }))).toBe('a');
    expect(pickStation(input({ candidates, random: () => 0.999 }))).toBe('b');
    expect(
      pickStation(input({ candidates: [cand({ uid: 'x', kind: 'arcade', freePlayers: 0 })] })),
    ).toBeNull();
  });

  it('gives up on a partner after 30 s; sessions last 1-4 minutes', () => {
    expect(shouldGiveUpWaiting('pool', 1, 29)).toBe(false);
    expect(shouldGiveUpWaiting('pool', 1, 30)).toBe(true);
    expect(shouldGiveUpWaiting('pool', 2, 300)).toBe(false);
    expect(shouldGiveUpWaiting('reading', 1, 300)).toBe(false);
    expect(sessionLength(() => 0)).toBe(60);
    expect(sessionLength(() => 0.9999)).toBe(240);
  });

  it('labels keep the five-second test ("Idle · ...")', () => {
    expect(activityLabel('pool')).toBe('Idle · playing pool');
  });

  it('validates station anchors against the player counts', () => {
    const slot = { x: 0, z: 1, yaw: 0, role: 'player' as const, pose: 'lean' as const };
    expect(validateActivityAnchors({ kind: 'pool', slots: [slot, { ...slot, z: -1 }] })).toEqual(
      [],
    );
    expect(validateActivityAnchors({ kind: 'pool', slots: [slot] })[0]).toContain(
      '2-2 player slots',
    );
    expect(validateActivityAnchors({ kind: 'bowling', slots: [slot] })).toContain('unknown kind');
  });

  it('swim and sunbathe are outdoor activities with their own rules and labels', () => {
    expect(ACTIVITY_KINDS).toEqual(expect.arrayContaining(['swim', 'sunbathe']));
    expect(ACTIVITY_RULES.swim).toMatchObject({
      minPlayers: 1,
      maxPlayers: 4,
      outdoor: true,
      nightNeedsItem: 'poolLights',
    });
    expect(ACTIVITY_RULES.sunbathe).toMatchObject({
      maxPlayers: 1,
      outdoor: true,
      daytimeOnly: true,
    });
    expect(activityLabel('swim')).toBe('Idle · swimming');
    expect(activityLabel('sunbathe')).toBe('Idle · sunbathing');
  });

  it('swimming at night needs the pool lights; sunbathing never happens at night', () => {
    const swim = [cand({ uid: 'p', kind: 'swim' })];
    const sun = [cand({ uid: 'l', kind: 'sunbathe' })];
    expect(stationWeight(swim[0]!, input({ candidates: swim, hour: 14 }))).toBeGreaterThan(0);
    expect(stationWeight(swim[0]!, input({ candidates: swim, hour: 22 }))).toBe(0);
    expect(
      stationWeight(
        swim[0]!,
        input({ candidates: swim, hour: 22, owned: new Set(['poolLights']) }),
      ),
    ).toBeGreaterThan(0);
    expect(stationWeight(sun[0]!, input({ candidates: sun, hour: 14 }))).toBeGreaterThan(0);
    expect(
      stationWeight(sun[0]!, input({ candidates: sun, hour: 22, owned: new Set(['poolLights']) })),
    ).toBe(0);
    expect(stationWeight(sun[0]!, input({ candidates: sun, hour: 5 }))).toBe(0);
  });

  it('every level an agent has to change costs 8 m of station distance', () => {
    const own = cand({ uid: 'own', kind: 'reading', distance: 4 });
    const up = cand({ uid: 'up', kind: 'reading', distance: 4, levelDelta: 1 });
    const two = cand({ uid: 'two', kind: 'reading', distance: 4, levelDelta: 2 });
    const w = (c: StationCandidate) => stationWeight(c, input({ candidates: [c] }));
    expect(LEVEL_CHANGE_DISTANCE_M).toBe(8);
    expect(w(up)).toBeCloseTo(w(own) / 2, 9);
    expect(w(two)).toBeCloseTo(w(own) / 4, 9);
    // a station on the agent's floor beats an equally close one a floor away
    expect(pickStation(input({ candidates: [up, own], random: () => 0.99 }))).toBe('own');
    // levelDelta is absolute: going down costs the same as going up
    expect(w({ ...up, levelDelta: -1 } as StationCandidate)).toBeCloseTo(w(up), 9);
  });
});
