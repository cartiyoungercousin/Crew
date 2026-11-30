import { describe, expect, it } from 'vitest';
import {
  TOYS,
  TOY_BY_ID,
  canUse,
  cycleColor,
  cycleStencil,
  holster,
  initialToys,
  pressNumber,
  reconcile,
  tick,
  use,
  type ToyContext,
} from './toyState';

const OUT: ToyContext = { outdoors: true, walking: true };
const IN: ToyContext = { outdoors: false, walking: true };
const MAP: ToyContext = { outdoors: true, walking: false };

describe('the street toys', () => {
  it('are the spray can and the shovel on keys 4 and 5, and nothing is thrown or fired', () => {
    expect(TOYS.map((t) => [t.key, t.id])).toEqual([
      ['4', 'spray'],
      ['5', 'shovel'],
    ]);
    expect(TOYS.every((t) => t.reach > 0)).toBe(true);
  });

  it('takes a toy out on its key, outdoors only', () => {
    expect(pressNumber(initialToys(), '4', OUT).equipped).toBe('spray');
    expect(pressNumber(initialToys(), '5', OUT).equipped).toBe('shovel');
    expect(pressNumber(initialToys(), '4', IN).equipped).toBeNull();
    expect(pressNumber(initialToys(), '4', MAP).equipped).toBeNull();
    // keys 1 to 3 belong to the home tools
    expect(pressNumber(initialToys(), '1', OUT).equipped).toBeNull();
  });

  it('puts the toy away on the same key or on Q, and Q does nothing with nothing in hand', () => {
    const s = pressNumber(initialToys(), '4', OUT);
    expect(pressNumber(s, '4', OUT).equipped).toBeNull();
    expect(holster(s).equipped).toBeNull();
    const empty = initialToys();
    expect(holster(empty)).toBe(empty);
    // another key swaps
    expect(pressNumber(s, '5', OUT).equipped).toBe('shovel');
  });

  it('puts the toy away at once when the owner walks indoors or leaves the walking view', () => {
    const s = pressNumber(initialToys(), '4', OUT);
    expect(reconcile(s, OUT)).toBe(s);
    expect(reconcile(s, IN).equipped).toBeNull();
    expect(reconcile(s, MAP).equipped).toBeNull();
  });

  it('cannot be used indoors, and a use makes it busy for its cooldown', () => {
    let s = pressNumber(initialToys(), '4', OUT);
    expect(canUse(s, OUT)).toBe(true);
    expect(canUse(s, IN)).toBe(false);
    s = use(s, OUT);
    expect(canUse(s, OUT)).toBe(false);
    expect(use(s, OUT)).toBe(s);
    s = tick(s, s.now + TOY_BY_ID.spray.cooldown - 0.01);
    expect(canUse(s, OUT)).toBe(false);
    s = tick(s, s.now + 0.02);
    expect(canUse(s, OUT)).toBe(true);
    // never used with nothing in hand
    expect(use(initialToys(), OUT)).toEqual(initialToys());
  });

  it('cycles the stencil and the colour', () => {
    let s = initialToys();
    expect(s.stencil).toBe('star');
    s = cycleStencil(s, 1);
    expect(s.stencil).toBe('heart');
    s = cycleStencil(cycleStencil(s, -1), -1);
    expect(s.stencil).toBe('crew');
    s = cycleColor(s);
    expect(s.color).toBe(1);
    for (let i = 0; i < 8; i++) s = cycleColor(s);
    expect(s.color).toBe(1);
  });
});
