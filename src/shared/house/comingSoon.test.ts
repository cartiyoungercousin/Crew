import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FRIENDS_ENABLED, HOUSE_ENABLED } from '../features';
import { placeBots } from '../home/bots';
import {
  ANNOUNCED_KEY,
  BOARD_SPOT,
  COMING_SOON,
  NOTIFY_KEY,
  comingSoonLayout,
  inComingSoonArea,
  readNotify,
  takeAnnouncement,
  writeNotify,
  type FlagStorage,
} from './comingSoon';
import { generateCulDeSac, lotWorldRect } from './neighborhood';
import { streetPieces } from './streetscape';

function memory(): FlagStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

const street = placeBots(generateCulDeSac('crew-house-v1'));
const layout = comingSoonLayout(street);

describe('the switches', () => {
  it('offer the house, single-player: friends stay off until they are real', () => {
    expect(HOUSE_ENABLED).toBe(true);
    expect(FRIENDS_ENABLED).toBe(false);
  });
});

describe('what the street says', () => {
  it('names the three things that are coming, and says plainly what is real today', () => {
    expect(COMING_SOON.items.map((i) => i.id)).toEqual(['visit', 'agents', 'rooms']);
    expect(COMING_SOON.items.map((i) => i.title)).toEqual([
      'Visit friends’ houses',
      'See their agents at work',
      'Shared rooms',
    ]);
    expect(COMING_SOON.today).toMatch(/bots \(NPCs\), not real people/);
    expect(COMING_SOON.today).toMatch(/sends nothing/);
  });

  it('promises only a flag on this computer: no sign-up, nothing sent', () => {
    expect(COMING_SOON.notifyNote).toMatch(/this computer only/);
    expect(COMING_SOON.notifyNote).toMatch(/No sign-up, nothing is sent/);
    // no e-mail field, no address, no link anywhere in the words
    for (const text of Object.values(COMING_SOON).flatMap((v) =>
      typeof v === 'string' ? [v] : Array.isArray(v) ? v.map((x) => JSON.stringify(x)) : [],
    ))
      expect(text).not.toMatch(/https?:|@|e-?mail/i);
  });
});

describe('"Notify me"', () => {
  it('stores one flag and clears it again', () => {
    const s = memory();
    expect(readNotify(s)).toBe(false);
    expect(writeNotify(s, true)).toBe(true);
    expect(s.map.get(NOTIFY_KEY)).toBe('1');
    expect(writeNotify(s, false)).toBe(false);
    expect(s.map.has(NOTIFY_KEY)).toBe(false);
  });

  it('survives a storage that refuses', () => {
    const broken: FlagStorage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {
        throw new Error('denied');
      },
    };
    expect(readNotify(broken)).toBe(false);
    expect(writeNotify(broken, true)).toBe(false);
    expect(writeNotify(null, true)).toBe(false);
    expect(takeAnnouncement(broken, true)).toBe(false);
  });

  it('announces once, only when friends are offered and the owner asked', () => {
    const s = memory();
    expect(takeAnnouncement(s, true)).toBe(false); // never asked
    writeNotify(s, true);
    expect(takeAnnouncement(s, false)).toBe(false);
    expect(takeAnnouncement(s, true)).toBe(true);
    expect(s.map.get(ANNOUNCED_KEY)).toBe('1');
    expect(takeAnnouncement(s, true)).toBe(false); // once
  });

  it('the panel and the flag make no network call and reach no app call', () => {
    const root = resolve(import.meta.dirname, '../../..');
    for (const file of [
      'src/shared/house/comingSoon.ts',
      'src/renderer/house/ui/ComingSoonPanel.tsx',
      'src/renderer/house/neighborhood/ComingSoon.ts',
    ]) {
      const text = readFileSync(resolve(root, file), 'utf8');
      expect(text, file).not.toMatch(
        /\bfetch\(|XMLHttpRequest|WebSocket|window\.crew\.|navigator\.sendBeacon/,
      );
    }
  });
});

describe('where the pieces stand', () => {
  it('puts the board on the far sidewalk, facing the owner’s side, clear of the street’s own pieces', () => {
    expect(layout.board).toEqual(BOARD_SPOT);
    expect(Math.abs(layout.board.z)).toBeGreaterThan(street.street.width / 2);
    expect(Math.abs(layout.board.z)).toBeLessThan(street.street.width / 2 + street.street.sidewalk);
    expect(layout.board.yaw).toBe(0);
    const solid = new Set([
      'lamp',
      'tree-grate',
      'hydrant',
      'bench',
      'bin',
      'bike-rack',
      'bus-stop',
      'post-box',
      'curb-ramp',
      'driveway',
    ]);
    for (const p of streetPieces(street)) {
      if (!solid.has(p.role)) continue;
      const clear = Math.abs(p.x - layout.board.x) > 1.7 || Math.abs(p.z - layout.board.z) > 1;
      expect(clear, `${p.role} ${p.id} at ${p.x},${p.z}`).toBe(true);
    }
  });

  it('marks every empty lot (and only those) with a COMING SOON sign inside its own lot', () => {
    const empty = street.lots.filter((l) => l.occupant.kind === 'empty');
    expect(layout.lotSigns.map((s) => s.lotId)).toEqual(empty.map((l) => l.id));
    for (const { lotId, spot } of layout.lotSigns) {
      const r = lotWorldRect(street.lots.find((l) => l.id === lotId)!);
      expect(spot.x).toBeGreaterThan(r.minX);
      expect(spot.x).toBeLessThan(r.maxX);
      expect(spot.z).toBeGreaterThan(r.minZ);
      expect(spot.z).toBeLessThan(r.maxZ);
    }
  });

  it('keeps the lane and its plots on the plate, past the turnaround, off every lot and every street piece', () => {
    const t = street.turnaround;
    expect(layout.lane.x0).toBeGreaterThan(t.center.x + t.roadRadius);
    expect(layout.lane.x1).toBeLessThanOrEqual(190);
    for (const q of layout.plots) {
      expect(q.minZ).toBeGreaterThanOrEqual(-68);
      expect(q.maxZ).toBeLessThanOrEqual(68);
    }
    for (const lot of street.lots) {
      const r = lotWorldRect(lot);
      for (const [x, z] of [
        [r.minX, r.minZ],
        [r.maxX, r.maxZ],
        [(r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2],
      ] as const)
        expect(inComingSoonArea(layout, { x, z }), lot.id).toBe(false);
    }
    for (const p of streetPieces(street)) {
      if (p.role === 'lawn' || p.role === 'edge' || p.role === 'clover' || p.role === 'wildflowers')
        continue;
      expect(inComingSoonArea(layout, p), `${p.role} ${p.id} at ${p.x},${p.z}`).toBe(false);
    }
  });

  it('is the same street every time', () => {
    expect(comingSoonLayout(placeBots(generateCulDeSac('crew-house-v1')))).toEqual(layout);
  });
});
