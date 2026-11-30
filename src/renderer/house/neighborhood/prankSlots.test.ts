import { describe, expect, it } from 'vitest';
import { PRANK_SLOTS } from '@shared/home/botsDamage';
import { TIER_IDS } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { driveCorridors } from '../world/driveways';
import { GATE_CLEAR, prankSlotX, prankSlots } from './prankSlots';

describe('where a bot may spray the owner fence', () => {
  it('has a distinct spot for every slot, along the fence, never across the gate, for every tier gate', () => {
    for (const gate of [12, 14, 20, 21]) {
      const xs = prankSlots(gate, PRANK_SLOTS);
      expect(xs).toHaveLength(PRANK_SLOTS);
      expect(new Set(xs).size).toBe(PRANK_SLOTS);
      for (const x of xs) {
        expect(x).toBeGreaterThanOrEqual(2);
        expect(x).toBeLessThanOrEqual(38);
        expect(Math.abs(x - gate)).toBeGreaterThanOrEqual(GATE_CLEAR);
      }
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    }
  });

  it('never across a drive of the house the owner lives in', () => {
    const bps = loadBlueprints();
    for (const t of TIER_IDS) {
      const drives = driveCorridors(bps[t]);
      const xs = prankSlots(bps[t].gate.at.x, PRANK_SLOTS, drives);
      expect(new Set(xs).size, t).toBe(PRANK_SLOTS);
      for (const x of xs)
        for (const d of drives) expect(x < d.oa || x > d.ob, `${t} ${x}`).toBe(true);
    }
  });

  it('wraps a slot number and is deterministic', () => {
    expect(prankSlotX(PRANK_SLOTS + 2, 20)).toBe(prankSlotX(2, 20));
    expect(prankSlotX(3, 20)).toBe(prankSlotX(3, 20));
  });
});
