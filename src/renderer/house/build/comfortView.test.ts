import { describe, expect, it } from 'vitest';
import { ACTIVITY_RULES, stationWeight, type StationCandidate } from '@shared/home/activities';
import { homeComfort, roomComfort, type ComfortReport } from '@shared/home/comfort';
import { RULES, comfortMultiplier } from '@shared/home/economy';
import {
  FULL_HOME_COMFORT,
  RELAXED_KINDS,
  bonusOnReward,
  bonusPercent,
  comfortMeter,
  heartsFor,
  stationComfort,
} from './comfortView';

const report = (home: number, rooms: [string, number][] = []): ComfortReport => ({
  home,
  rooms: rooms.map(([roomId, comfort]) => ({ roomId, comfort })),
});

describe('hearts', () => {
  it('five hearts is the maximum, in half steps', () => {
    expect(heartsFor(0, 100)).toEqual({ full: 0, half: false, empty: 5 });
    expect(heartsFor(10, 100)).toEqual({ full: 0, half: true, empty: 4 });
    expect(heartsFor(50, 100)).toEqual({ full: 2, half: true, empty: 2 });
    expect(heartsFor(100, 100)).toEqual({ full: 5, half: false, empty: 0 });
    expect(heartsFor(400, 100)).toEqual({ full: 5, half: false, empty: 0 });
    expect(heartsFor(-5, 100)).toEqual({ full: 0, half: false, empty: 5 });
  });

  it('always adds up to five', () => {
    for (let v = 0; v <= 130; v += 7) {
      const h = heartsFor(v, 100);
      expect(h.full + (h.half ? 1 : 0) + h.empty).toBe(5);
    }
  });
});

describe('the bonus is the economy own', () => {
  it('is up to +20%, full at Comfort 100', () => {
    expect(FULL_HOME_COMFORT).toBe(100);
    expect(bonusPercent(0)).toBe(0);
    expect(bonusPercent(25)).toBe(5);
    expect(bonusPercent(50)).toBe(10);
    expect(bonusPercent(100)).toBe(20);
    expect(bonusPercent(500)).toBe(20);
    expect(bonusPercent(-3)).toBe(0);
  });

  it('matches what a reward actually gains', () => {
    for (const comfort of [0, 7, 42, 99, 100, 250]) {
      for (const base of [10, 18, 25, 60]) {
        expect(bonusOnReward(base, comfort)).toBe(
          Math.floor(base * comfortMultiplier(comfort)) - base,
        );
      }
    }
    expect(bonusOnReward(10, 100)).toBe(2);
    expect(bonusOnReward(10, 0)).toBe(0);
    expect(RULES.comfortBonusMax).toBe(0.2);
  });
});

describe('the meter', () => {
  it('says the home, the bonus and what is missing', () => {
    const m = comfortMeter(report(42, [['kitchen', 30]]), null);
    expect(m.home).toBe(42);
    expect(m.bonusPct).toBe(8);
    expect(m.toFull).toBe(58);
    expect(m.homeHearts.full).toBe(2);
    expect(m.room).toBeNull();
    expect(m.line).toBe('Comfort 42: +8% on work Beans. 58 more for the full +20%.');
  });

  it('reads the room being looked at, and a room is cozy from 60', () => {
    const r = report(30, [
      ['kitchen', 59.9],
      ['living', 60],
    ]);
    expect(comfortMeter(r, 'kitchen').room).toMatchObject({ id: 'kitchen', cozy: false });
    expect(comfortMeter(r, 'living').room).toMatchObject({ id: 'living', cozy: true });
    expect(comfortMeter(r, 'living').room?.hearts.full).toBe(5);
    expect(comfortMeter(r, 'nowhere').room).toBeNull();
  });

  it('shows the change against the saved house while building', () => {
    const saved = report(30);
    expect(comfortMeter(report(41), null, saved).delta).toBe(11);
    expect(comfortMeter(report(25), null, saved).delta).toBe(-5);
    expect(comfortMeter(report(30), null, saved).delta).toBe(0);
    expect(comfortMeter(report(30), null).delta).toBe(0);
  });

  it('a full house says so', () => {
    expect(comfortMeter(report(100), null).line).toBe('Comfort 100: the full +20% on work Beans.');
    expect(comfortMeter(report(140), null).toFull).toBe(0);
  });

  it('works from the real comfort math', () => {
    const rooms = [
      {
        roomId: 'a',
        rect: { minX: 0, maxX: 4, minZ: 0, maxZ: 4 },
        outdoor: false,
        items: [
          { itemId: 'sofa', comfort: 20 },
          { itemId: 'sofa', comfort: 20 },
          { itemId: 'lamp', comfort: 10 },
        ],
      },
    ];
    const r = homeComfort(rooms);
    expect(r.rooms[0]!.comfort).toBe(roomComfort(rooms[0]!.items));
    expect(comfortMeter(r, 'a').home).toBe(r.home);
  });
});

describe('relaxed idles in cozy rooms', () => {
  const candidate = (kind: StationCandidate['kind'], comfort: number): StationCandidate => ({
    uid: 'x',
    kind,
    freePlayers: 1,
    present: 0,
    distance: 0,
    roomComfort: comfort,
    hidden: false,
  });
  const input = { candidates: [], hour: 12, recent: [], random: () => 0.5 };

  it('relaxed stations feel a cozy room 1.5 times as much, the others as they are', () => {
    expect(stationComfort('reading', 40)).toBe(60);
    expect(stationComfort('sunbathe', 40)).toBe(60);
    expect(stationComfort('pool', 40)).toBe(40);
    expect(stationComfort('arcade', 0)).toBe(0);
    expect(stationComfort('reading', -5)).toBe(0);
    for (const k of RELAXED_KINDS) expect(ACTIVITY_RULES[k]).toBeDefined();
  });

  it('a cozy room pulls relaxed idles harder than games, and never more than +30%', () => {
    const cozy = 60;
    const reading = stationWeight(candidate('reading', stationComfort('reading', cozy)), input);
    const readingPlain = stationWeight(candidate('reading', 0), input);
    const arcade = stationWeight(candidate('arcade', stationComfort('arcade', cozy)), input);
    const arcadePlain = stationWeight(candidate('arcade', 0), input);
    expect(reading / readingPlain).toBeGreaterThan(arcade / arcadePlain);
    expect(reading / readingPlain).toBeLessThanOrEqual(1.3 + 1e-9);
    expect(arcade / arcadePlain).toBeGreaterThan(1);
  });
});
