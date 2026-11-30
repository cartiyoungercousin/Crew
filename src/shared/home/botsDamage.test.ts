import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_HOLES_PER_LOT,
  MAX_MARKS_PER_HOUSE,
  PRANK_FADE_MS,
  PRANK_MIN_AWAY_MS,
  PRANK_MIN_GAP_MS,
  PRANK_REPAIR_BEANS,
  REPAIR_BEANS,
  REPAIR_MAX_MS,
  REPAIR_MIN_MS,
  SPLASH_DRY_MS,
  TRIP_MAX,
  addDamage,
  damageOf,
  dueDamage,
  emptyBotWorld,
  leavePrank,
  markPranked,
  newPrank,
  parseBotWorld,
  planTrip,
  prankAlpha,
  prankVisible,
  removeDamage,
  repairDelayMs,
  repairPrank,
  serializeBotWorld,
  shouldPrankBack,
  tripBeans,
  type BotWorld,
  type DamageInput,
} from './botsDamage';

const T0 = 1_800_000_000_000;
const wall = (houseId: DamageInput['houseId'], extra: Partial<DamageInput> = {}): DamageInput => ({
  houseId,
  kind: 'stencil',
  x: 20,
  y: 1.4,
  z: 6,
  nx: 0,
  ny: 0,
  nz: -1,
  size: 1,
  stencil: 'heart',
  color: 2,
  ...extra,
});

function add(world: BotWorld, input: DamageInput, now = T0): BotWorld {
  const r = addDamage(world, input, now);
  if (!r.ok) throw new Error(r.reason);
  return r.world;
}

describe('damage on a bot house', () => {
  it('is cosmetic data with a repair time of two to five minutes, fixed by its id', () => {
    const w = add(emptyBotWorld(), wall('pebble'));
    const d = w.damage[0];
    if (!d) throw new Error('no damage');
    expect(d.repairAt - d.at).toBeGreaterThanOrEqual(REPAIR_MIN_MS);
    expect(d.repairAt - d.at).toBeLessThanOrEqual(REPAIR_MAX_MS);
    expect(repairDelayMs(d.id)).toBe(d.repairAt - d.at);
    // the same id always waits the same time
    expect(repairDelayMs('pebble-1')).toBe(repairDelayMs('pebble-1'));
    const spread = new Set(Array.from({ length: 30 }, (_, i) => repairDelayMs(`x-${i}`)));
    expect(spread.size).toBeGreaterThan(20);
  });

  it('refuses a house with a guard (the guard wipes it off at once)', () => {
    const r = addDamage(emptyBotWorld(), wall('summit'), T0);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('guard');
  });

  it('keeps a few holes per lawn and refuses the next one', () => {
    let w = emptyBotWorld();
    for (let i = 0; i < MAX_HOLES_PER_LOT; i++)
      w = add(w, wall('bramble', { kind: 'hole', ny: 1, nz: 0, y: 0, stencil: null, x: 10 + i }));
    const r = addDamage(
      w,
      wall('bramble', { kind: 'hole', ny: 1, nz: 0, y: 0, stencil: null }),
      T0,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('enough_holes');
    // another lawn is its own count
    expect(
      addDamage(w, wall('coral', { kind: 'hole', ny: 1, nz: 0, y: 0, stencil: null }), T0).ok,
    ).toBe(true);
  });

  it('drops the oldest mark when a house is full', () => {
    let w = emptyBotWorld();
    for (let i = 0; i < MAX_MARKS_PER_HOUSE + 3; i++)
      w = add(w, wall('coral', { x: i * 0.1 }), T0 + i);
    expect(damageOf(w, 'coral')).toHaveLength(MAX_MARKS_PER_HOUSE);
    expect(damageOf(w, 'coral')[0]?.x).toBeCloseTo(0.3);
  });

  it('turns a trip into at most five things, nearest the first, and prices it in pretend Beans', () => {
    let w = emptyBotWorld();
    for (let i = 0; i < 8; i++) w = add(w, wall('pebble', { x: 10 + i * 3 }));
    w = add(w, wall('pebble', { kind: 'splash', stencil: null }));
    const late = T0 + 6 * 60_000;
    const due = dueDamage(w, 'pebble', late);
    expect(due.length).toBe(9);
    const trip = planTrip(due);
    expect(trip).toHaveLength(TRIP_MAX);
    expect(trip.every((d) => d.kind !== 'splash')).toBe(true);
    expect(tripBeans(trip)).toBe(TRIP_MAX * REPAIR_BEANS.stencil);
    expect(REPAIR_BEANS.hole).toBeGreaterThan(REPAIR_BEANS.stencil);
    expect(planTrip([])).toEqual([]);
  });

  it('nothing is due before the wait is over, and a splash dries by itself', () => {
    const w = add(
      add(emptyBotWorld(), wall('coral')),
      wall('coral', { kind: 'splash', stencil: null }),
    );
    expect(dueDamage(w, 'coral', T0 + 1000)).toHaveLength(0);
    const dried = dueDamage(w, 'coral', T0 + SPLASH_DRY_MS + 1);
    expect(dried.map((d) => d.kind)).toEqual(['splash']);
    expect(
      removeDamage(
        w,
        dried.map((d) => d.id),
      ).damage.map((d) => d.kind),
    ).toEqual(['stencil']);
  });
});

describe('persistence', () => {
  it('round-trips, leaves splashes out, and holds a repair back for a while after the load', () => {
    let w = emptyBotWorld();
    w = add(w, wall('pebble'));
    w = add(w, wall('pebble', { kind: 'scorch', stencil: null, color: 0 }));
    w = add(w, wall('pebble', { kind: 'splash', stencil: null }));
    w = { ...w, tipSeen: true };
    const text = serializeBotWorld(w);
    expect(text).not.toContain('splash');
    const later = T0 + 30 * 60_000;
    const back = parseBotWorld(text, later);
    expect(back.damage.map((d) => d.kind)).toEqual(['stencil', 'scorch']);
    expect(back.tipSeen).toBe(true);
    for (const d of back.damage) {
      // overdue repairs do not happen the moment the street loads
      expect(d.repairAt).toBeGreaterThanOrEqual(later + 20_000);
      expect(d.repairAt).toBeLessThan(later + 61_000);
    }
  });

  it('never throws and gives a clean street for garbage', () => {
    for (const bad of [null, '', 'nope', '{', '[]', '{"v":2}', '{"v":1,"damage":"x"}'])
      expect(parseBotWorld(bad, T0).damage).toEqual([]);
    const huge = 'x'.repeat(300_000);
    expect(parseBotWorld(huge, T0).damage).toEqual([]);
  });

  it('drops hostile or malformed marks and keeps the good ones', () => {
    const good = add(emptyBotWorld(), wall('coral')).damage[0];
    const raw = JSON.stringify({
      v: 1,
      damage: [
        good,
        { ...good, id: 'a-1', x: 'far' },
        { ...good, id: 'a-2', houseId: 'nope' },
        { ...good, id: 'a-3', kind: 'banana' },
        { ...good, id: 'a-4', stencil: 'swastika' },
        { ...good, id: 'a-5', x: 9e9 },
        { ...good, id: 'summit-5', houseId: 'summit' },
        42,
        null,
      ],
    });
    const back = parseBotWorld(raw, T0);
    expect(back.damage.map((d) => d.id)).toEqual([good?.id]);
  });

  it('holds the caps for a stored file too', () => {
    const base = add(
      emptyBotWorld(),
      wall('bramble', { kind: 'hole', ny: 1, nz: 0, y: 0, stencil: null }),
    ).damage[0];
    const many = Array.from({ length: 12 }, (_, i) => ({ ...base, id: `bramble-${i + 1}` }));
    const back = parseBotWorld(JSON.stringify({ v: 1, damage: many }), T0);
    expect(back.damage).toHaveLength(MAX_HOLES_PER_LOT);
  });
});

describe('prank-back (default OFF)', () => {
  const ok = {
    enabled: true,
    now: T0,
    lastPrankAt: 0,
    awayMs: PRANK_MIN_AWAY_MS + 1,
    pending: false,
    roll: 0.1,
  };

  it('never happens with the setting off, whatever else is true', () => {
    expect(shouldPrankBack({ ...ok, enabled: false })).toBe(false);
    expect(shouldPrankBack(ok)).toBe(true);
  });

  it('waits for the owner to be away, for the last one to be answered, and for the gap', () => {
    expect(shouldPrankBack({ ...ok, awayMs: 1000 })).toBe(false);
    expect(shouldPrankBack({ ...ok, pending: true })).toBe(false);
    expect(shouldPrankBack({ ...ok, lastPrankAt: T0 - PRANK_MIN_GAP_MS + 1000 })).toBe(false);
    expect(shouldPrankBack({ ...ok, lastPrankAt: T0 - PRANK_MIN_GAP_MS - 1000 })).toBe(true);
    expect(shouldPrankBack({ ...ok, roll: 0.9 })).toBe(false);
  });

  it('is a stencil on the fence that stays until answered, then fades 24 hours after "Leave it"', () => {
    const base = emptyBotWorld();
    const prank = newPrank(base, T0, [0.2, 0.5, 0.7]);
    expect(prank.status).toBe('pending');
    let w = markPranked(base, prank);
    expect(w.lastPrankAt).toBe(T0);
    expect(prankVisible(w.prank, T0 + 7 * PRANK_FADE_MS)).toBe(true);
    expect(prankAlpha(w.prank, T0 + 5 * PRANK_FADE_MS)).toBe(1);
    w = leavePrank(w, T0 + 1000);
    expect(prankVisible(w.prank, T0 + PRANK_FADE_MS)).toBe(true);
    expect(prankVisible(w.prank, T0 + 1000 + PRANK_FADE_MS + 1)).toBe(false);
    expect(prankAlpha(w.prank, T0 + 1000 + PRANK_FADE_MS - 30 * 60_000)).toBeCloseTo(0.5, 2);
    expect(prankVisible(repairPrank(w).prank, T0)).toBe(false);
    // it survives a restart
    const back = parseBotWorld(serializeBotWorld(w), T0 + 5000);
    expect(back.prank?.status).toBe('left');
    expect(back.prank?.slot).toBe(prank.slot);
  });

  it('costs 20 real Beans to repair, a separate figure from the bots pretend ones', () => {
    expect(PRANK_REPAIR_BEANS).toBe(20);
  });
});

describe('the bots Beans are pretend', () => {
  it('no bot or damage module imports the economy, the ledger, the wallet or the app API', () => {
    const files = [
      'src/shared/home/bots.ts',
      'src/shared/home/botsDamage.ts',
      'src/shared/home/botsGuard.ts',
      'src/shared/home/botsStencils.ts',
      'src/shared/house/botLots.ts',
    ];
    for (const f of files) {
      const src = readFileSync(f, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      expect(src, f).not.toMatch(/economy|ledger|wallet|window\.crew|ipc|fetch\(|XMLHttp/i);
    }
  });
});
