import { describe, expect, it } from 'vitest';
import { AGENT_COUNTS, SIZES, homeFixture } from './laneFixtures';
import { contactOf, measuredModels } from './contact';
import {
  PLATFORM_STAGES,
  PLATFORM_STYLE,
  hiddenIn,
  insidePortal,
  onOpenDeck,
  overhang,
  platformOf,
  sideLimit,
  turned,
  type Platform,
} from './platform';
import {
  MODEL_SCALE,
  SHIPPED,
  STRIP_ONLY,
  checkCatalog,
  checkRun,
  newTally,
  syntheticLanes,
  type Tally,
} from './platformCheck';
import { CLOUD_TERRACE, STAGES, type LaneWorld, type StageId } from './theme';
import { CATALOG } from './vignettes/catalog';
import { enrich } from './vignettes/enrich';
import {
  compile,
  drawRun,
  evalActor,
  lanePoint,
  newActorState,
  newPlaced,
  placeActor,
  type ActorState,
  type DrawContext,
  type PoseSink,
} from './vignettes/engine';
import type { Run } from './vignettes/scheduler';
import type { VignetteDef } from './vignettes/types';

const SWEEP_SIZES: readonly [number, number][] = [...SIZES, [1600, 900], [2000, 1180]];
const SWEEP_AGENTS: readonly number[] = [...AGENT_COUNTS, 12];

// Every lane layout the sweep covers
function layouts(): { name: string; lanes: Record<StageId, LaneWorld> }[] {
  const out: { name: string; lanes: Record<StageId, LaneWorld> }[] = [];
  for (const agents of SWEEP_AGENTS)
    for (const [w, h] of SWEEP_SIZES) {
      out.push({ name: `${agents} desks ${w}x${h}`, lanes: homeFixture(agents, w, h).lanes });
    }
  for (const length of [6, 7.5, 9, 12, 14, 20, 30]) {
    out.push({ name: `lane ${length}`, lanes: syntheticLanes(length) });
    out.push({ name: `lane ${length} (other side)`, lanes: syntheticLanes(length, -1) });
  }
  return out;
}

const LAYOUTS = layouts();

function report(t: Tally): string {
  const worst = t.offences
    .slice(0, 12)
    .map(
      (o) =>
        `${o.kind} ${o.vignette}/${o.actor} [${o.stage}] t=${o.t.toFixed(1)}s${o.mirror ? ' mirrored' : ''} by ${o.over.toFixed(2)} at u=${o.u.toFixed(2)}/${o.length.toFixed(1)} v=${o.v.toFixed(2)}`,
    )
    .join('\n');
  return `${t.off} of ${t.frames} frames off the platform, ${t.pops} pops, ${t.clips} clips, ${t.sunk} sunk:\n${worst}`;
}

describe('platform geometry', () => {
  const road = platformOf('road', { length: 10 })!;
  const pond = platformOf('pond', { length: 2 })!;

  it('has a platform for every stage but the sky', () => {
    expect(PLATFORM_STAGES.slice().sort()).toEqual(STAGES.filter((s) => s !== 'sky').sort());
    expect(platformOf('sky', { length: 10 })).toBeNull();
  });

  it('measures what is over the edge of the deck, past the ends and inside the portals', () => {
    expect(overhang(road, { u: 5, v: 0, a: 0.5, b: 0.3 })).toBe(0);
    // beside the deck by 0.1
    expect(overhang(road, { u: 5, v: road.half - 0.3 + 0.1, a: 0.5, b: 0.3 })).toBeCloseTo(0.1);
    // inside the portal at the far end is on the platform: the structure is there, and hides it
    expect(overhang(road, { u: 10 + 0.5, v: 0, a: 0.5, b: 0.3 })).toBe(0);
    // past the far wall of the portal it is over the sky
    expect(overhang(road, { u: 10 + road.depth + 0.2, v: 0, a: 0.5, b: 0.3 })).toBeCloseTo(0.2 + 0.5 - 0.0, 5);
  });

  it('knows open deck from portal, and when something has gone all the way in', () => {
    expect(onOpenDeck(road, { u: 5, v: 0, a: 0.5, b: 0.3 })).toBe(true);
    expect(onOpenDeck(road, { u: 10.2, v: 0, a: 0.5, b: 0.3 })).toBe(false);
    expect(insidePortal(road, { u: 10.6, v: 0, a: 0.5, b: 0.3 })).toBe(true);
    expect(insidePortal(road, { u: 10.2, v: 0, a: 0.5, b: 0.3 })).toBe(false);
    expect(hiddenIn(road, { u: 10 + road.depth - 0.6, v: 0, a: 0.5, b: 0.3 })).toBe(false);
    expect(hiddenIn(road, { u: 10 + road.depth, v: 0, a: 0.5, b: 0.3 })).toBe(true);
    expect(hiddenIn(road, { u: -road.depth, v: 0, a: 0.5, b: 0.3 })).toBe(true);
  });

  it('a pond is a disc and a channel: a boat is on the water in the middle and in the channel, and not over the rim beside it', () => {
    expect(overhang(pond, { u: 1, v: 0, a: 0.5, b: 0.2 })).toBe(0);
    // in the channel, beside the disc's rim
    expect(overhang(pond, { u: 0.05, v: 0.1, a: 0.5, b: 0.2 })).toBe(0);
    // wide of the channel and past the disc
    expect(overhang(pond, { u: 0.1, v: 0.6, a: 0.3, b: 0.3 })).toBeGreaterThan(0.2);
  });

  it('turns a footprint with the heading of the actor', () => {
    const out = { a: 0, b: 0 };
    turned(0.5, 0.2, 0, out);
    expect(out).toEqual({ a: 0.5, b: 0.2 });
    turned(0.5, 0.2, 90, out);
    expect(out.a).toBeCloseTo(0.2);
    expect(out.b).toBeCloseTo(0.5);
  });

  it('limits how far from the centre line something may stand', () => {
    expect(sideLimit(road, 0.3)).toBeCloseTo(road.half - 0.3);
    expect(sideLimit(road, 10)).toBe(0);
  });
});

describe('what the portals must hold', () => {
  it('measures every model the catalog uses', () => {
    const measured = new Set(measuredModels());
    const missing = new Set<string>();
    for (const d of CATALOG)
      for (const a of d.actors)
        for (const id of Array.isArray(a.model) ? a.model : [a.model])
          if (!measured.has(id)) missing.add(id);
    expect([...missing]).toEqual([]);
    for (const d of CATALOG) for (const a of d.actors) expect(contactOf(a), `${d.id}/${a.id}`).not.toBeNull();
  });

  it('gives each portal a depth longer, and a roof higher, than the longest and the tallest thing that uses its lane', () => {
    const longest = new Map<StageId, { len: number; who: string }>();
    const tallest = new Map<StageId, { h: number; who: string }>();
    for (const d of CATALOG) {
      const c = compile(d);
      d.actors.forEach((a, i) => {
        const con = c.contacts[i]!;
        const stage = a.stage ?? d.stage;
        if (con.kind === 'flyer' || !PLATFORM_STYLE[stage]) return;
        // the biggest the actor ever is (a pop-in overshoots a little)
        let s = 1;
        for (const b of d.beats)
          if ('actor' in b && b.actor === a.id) {
            const p = 'set' in b ? b.set : 'to' in b ? b.to : null;
            if (p?.s !== undefined) s = Math.max(s, p.s);
          }
        const k = (a.size ?? 1) * MODEL_SCALE * s;
        const len = 2 * con.hl * k;
        const h = con.h * k;
        if (con.kind !== 'prop' && len > (longest.get(stage)?.len ?? 0)) longest.set(stage, { len, who: `${d.id}/${a.id}` });
        if (con.kind !== 'prop' && con.kind !== 'walker' && h > (tallest.get(stage)?.h ?? 0))
          tallest.set(stage, { h, who: `${d.id}/${a.id}` });
        // a walker only goes into a portal on the path (a giraffe): the others stand beside the
        // lane
        if (con.kind === 'walker' && stage === 'path' && h > (tallest.get(stage)?.h ?? 0))
          tallest.set(stage, { h, who: `${d.id}/${a.id}` });
      });
    }
    for (const stage of PLATFORM_STAGES) {
      const style = PLATFORM_STYLE[stage]!;
      const l = longest.get(stage)!;
      const t = tallest.get(stage)!;
      expect(style.depth, `${stage}: ${l.who} is ${l.len.toFixed(2)} long`).toBeGreaterThanOrEqual(l.len + 0.05);
      expect(style.roof, `${stage}: ${t.who} is ${t.h.toFixed(2)} tall`).toBeGreaterThanOrEqual(t.h + 0.03);
    }
  });

  it('has a deck beside each ribbon for the things that stand beside it, and a pond channel wide enough for its boats', () => {
    for (const stage of PLATFORM_STAGES) {
      const lane = CLOUD_TERRACE.lanes[stage];
      const style = PLATFORM_STYLE[stage]!;
      if (style.disc > 0) expect(style.disc).toBeCloseTo(lane.width / 2);
      else expect(style.half).toBeGreaterThan(lane.width / 2);
    }
  });
});

describe('nothing is ever over empty sky', () => {
  it('has no frame off the platform on any lane, any layout, either way round', { timeout: 60_000 }, () => {
    const tally = newTally();
    for (const l of LAYOUTS) checkCatalog(CATALOG, l.lanes, tally, { mode: 'engine' });
    expect(tally.frames).toBeGreaterThan(500_000);
    expect(report(tally)).toBe(`0 of ${tally.frames} frames off the platform, 0 pops, 0 clips, 0 sunk:\n`);
    expect(tally.tooTall).toEqual([]);
    expect(tally.runs).toBeGreaterThan(5000);
  });

  it('gets there on the scripts alone: the sideways clamp is a safety net, and nothing needs it', { timeout: 60_000 }, () => {
    const tally = newTally();
    for (const l of LAYOUTS) checkCatalog(CATALOG, l.lanes, tally, { mode: 'scripts' });
    expect(report(tally)).toBe(`0 of ${tally.frames} frames off the platform, 0 pops, 0 clips, 0 sunk:\n`);
    const engine = newTally();
    for (const l of LAYOUTS) checkCatalog(CATALOG, l.lanes, engine, { mode: 'engine' });
    // (a footprint is a box: a hair of tolerance, never a step)
    expect(engine.maxClamp).toBeLessThan(0.04);
  });

  it('is a check with teeth: the strips as they were (no verge, no portals, a script that runs off the end) fail it everywhere', { timeout: 60_000 }, () => {
    const tally = newTally();
    for (const l of LAYOUTS.slice(0, 6)) checkCatalog(CATALOG, l.lanes, tally, { platform: STRIP_ONLY, mode: 'raw' });
    expect(tally.off).toBeGreaterThan(100_000);
    expect(tally.vignettesOff.size).toBeGreaterThan(50);
    expect(tally.byCause.end).toBeGreaterThan(10_000);
    expect(tally.byCause.side).toBeGreaterThan(10_000);
    expect(tally.byCause.water).toBeGreaterThan(10_000);
    for (const stage of PLATFORM_STAGES) expect(tally.byStage.get(stage) ?? 0, stage).toBeGreaterThan(0);
  });

  it('catches a train that runs on past a portal that is too short for it', () => {
    const lanes = syntheticLanes(12);
    const shallow = (stage: StageId, lane: LaneWorld): Platform | null => {
      const p = SHIPPED(stage, lane);
      return p && stage === 'rail' ? { ...p, depth: 0.5 } : p;
    };
    const tally = newTally();
    for (const d of CATALOG.filter((v) => v.stage === 'rail')) checkRun(d, lanes, false, tally, { platform: shallow });
    expect(tally.pops).toBeGreaterThan(0);
  });

  it('catches a plane that takes off through the roof of a hangar', () => {
    const lanes = syntheticLanes(6);
    const flat: VignetteDef = {
      id: 'low-plane',
      rarity: 'common',
      stage: 'runway',
      duration: 10,
      actors: [{ id: 'plane', model: 'environment/vignettes/toy-plane/toy-plane', size: 0.9 }],
      beats: [
        { at: 0, actor: 'plane', set: { x: 0.5, y: 0.4 } },
        { at: 0, actor: 'plane', to: { x: 1.3, y: 0.4 }, dur: 9 },
      ],
    };
    const tally = newTally();
    checkRun(flat, lanes, false, tally);
    expect(tally.clips).toBeGreaterThan(0);
  });

  it('catches a whale that dives a whole unit under the pond (it would hang in the sky under it)', () => {
    const lanes = syntheticLanes(12);
    const whale: VignetteDef = {
      id: 'deep-whale',
      rarity: 'common',
      stage: 'pond',
      duration: 10,
      actors: [{ id: 'whale', model: 'environment/vignettes/whale/whale', size: 0.86 }],
      beats: [
        { at: 0, actor: 'whale', set: { x: 0.5, y: -1 } },
        { at: 4, actor: 'whale', to: { y: 0 }, dur: 2 },
      ],
    };
    const tally = newTally();
    checkRun(whale, lanes, false, tally);
    expect(tally.sunk).toBeGreaterThan(0);
  });
});

function laneAt(stage: StageId, length = 12): LaneWorld {
  return syntheticLanes(length)[stage];
}

function oneActor(stage: StageId, model: string, beats: VignetteDef['beats'], size = 1): VignetteDef {
  return {
    id: 'solo',
    rarity: 'common',
    stage,
    duration: 20,
    actors: [{ id: 'a', model, size }],
    beats,
  };
}

describe('placing an actor on its platform', () => {
  const st: ActorState = newActorState();
  const placed = newPlaced();

  function place(def: VignetteDef, t: number, lane: LaneWorld, mirror = false): typeof placed {
    const c = compile(def);
    evalActor(c, 0, t, st);
    placeActor(c, 0, st, lane, def.stage, mirror, MODEL_SCALE, placed);
    return placed;
  }

  const train = 'environment/vignettes/train/train';
  const sheep = 'environment/vignettes/sheep/sheep';

  it('does not hide or move an actor that is on the deck', () => {
    const lane = laneAt('rail');
    const def = oneActor('rail', train, [{ at: 0, actor: 'a', set: { x: 0.5 } }], 0.472);
    const p = place(def, 1, lane);
    expect(p.hidden).toBe(false);
    expect(p.clamped).toBe(0);
    const raw = { x: 0, y: 0, z: 0, heading: 0 };
    lanePoint(lane, 0.5, 0, 0, false, raw);
    expect(p.x).toBeCloseTo(raw.x);
    expect(p.z).toBeCloseTo(raw.z);
  });

  it('hides an actor that has gone deep into a portal, at either end, whichever way round the run goes', () => {
    const lane = laneAt('rail');
    const def = oneActor('rail', train, [{ at: 0, actor: 'a', set: { x: 1.5 } }], 0.472);
    expect(place(def, 1, lane).hidden).toBe(true);
    expect(place(def, 1, lane, true).hidden).toBe(true);
    const back = oneActor('rail', train, [{ at: 0, actor: 'a', set: { x: -0.5 } }], 0.472);
    expect(place(back, 1, lane).hidden).toBe(true);
    // on its way in it is still drawn (the mound hides it): front past the mouth, tail still out
    const mouth = oneActor('rail', train, [{ at: 0, actor: 'a', set: { x: 1.02 } }], 0.472);
    expect(place(mouth, 1, lane).hidden).toBe(false);
  });

  it('keeps a herd on the strip: it is moved sideways, never off the deck', () => {
    const lane = laneAt('path');
    const def = oneActor('path', sheep, [{ at: 0, actor: 'a', set: { x: 0.5, lat: 3 } }], 2.3);
    const p = place(def, 1, lane);
    expect(p.clamped).toBeGreaterThan(0.5);
    const rx = p.x - lane.ax;
    const rz = p.z - lane.az;
    const v = -rx * lane.dz + rz * lane.dx;
    expect(Math.abs(v)).toBeLessThanOrEqual(PLATFORM_STYLE.path!.half + 1e-9);
  });

  it('does not touch a flyer, or a plane that has left the ground', () => {
    const lane = laneAt('runway');
    const plane = 'environment/vignettes/toy-plane/toy-plane';
    const up = oneActor('runway', plane, [{ at: 0, actor: 'a', set: { x: 1.4, y: 2 } }], 0.9);
    expect(place(up, 1, lane).hidden).toBe(false);
    const down = oneActor('runway', plane, [{ at: 0, actor: 'a', set: { x: 1.9, y: 0 } }], 0.9);
    expect(place(down, 1, lane).hidden).toBe(true);
    const bird = oneActor('sky', 'proc:bird', [{ at: 0, actor: 'a', set: { x: 2, lat: 5 } }]);
    const skyLane = laneAt('sky');
    expect(place(bird, 1, skyLane).hidden).toBe(false);
  });

  it('hands the sink no scale for an actor hidden in a portal, and the normal one otherwise', () => {
    const lane = laneAt('rail');
    const def = oneActor(
      'rail',
      train,
      [
        { at: 0, actor: 'a', set: { x: 1.6 } },
        { at: 5, actor: 'a', set: { x: 0.5 } },
      ],
      0.472,
    );
    const lanes = syntheticLanes(12);
    lanes.rail = lane;
    const scales: number[] = [];
    const sink: PoseSink = {
      actor: (_i, _x, _y, _z, _yaw, _p, _r, scale) => void scales.push(scale),
      particle: () => undefined,
    };
    const ctx: DrawContext = {
      width: 1600,
      height: 900,
      lanes,
      project: (x, y, z, out) => {
        out.x = x;
        out.y = y + z;
      },
      k: 1,
      modelScale: MODEL_SCALE,
      fade: 1,
    };
    const run = (t: number): Run => ({ serial: 1, def, t, seed: 1, mirror: false, suspended: 0 });
    drawRun(run(1), ctx, sink);
    drawRun(run(6), ctx, sink);
    expect(scales[0]).toBe(0);
    expect(scales[1]).toBeCloseTo(0.472 * MODEL_SCALE);
  });
});

describe('how things arrive and leave', () => {
  const person = 'environment/vignettes/person/person';
  const poofs = (d: VignetteDef, actor: string) =>
    d.beats.filter(
      (b) => 'spawn' in b && b.spawn.sprite === 'puff' && b.spawn.from.actor === actor && b.spawn.dur === 0.35,
    );

  const standing = (beats: VignetteDef['beats'], model = person, stage: StageId = 'path'): VignetteDef => ({
    id: 'arrive',
    rarity: 'common',
    stage,
    duration: 30,
    actors: [{ id: 'a', model, size: 1.5 }],
    beats,
  });

  it('gives a person who pops up in the middle of the lane, and one who goes there, a poof of dust each', () => {
    const d = enrich(
      standing([
        { at: 0, actor: 'a', set: { x: 0.5, s: 0.05 } },
        { at: 4, actor: 'a', to: { s: 1 }, dur: 1, ease: 'overshoot' },
        { at: 24, actor: 'a', to: { s: 0.05 }, dur: 2 },
      ]),
    );
    const list = poofs(d, 'a');
    expect(list.length).toBe(2);
    expect(list[0]!.at).toBeGreaterThan(3.5);
    expect(list[0]!.at).toBeLessThan(5);
    expect(list[1]!.at).toBeGreaterThan(23);
    expect(list[1]!.at).toBeLessThan(26);
  });

  it('gives none to one who walks in from beyond an end and out beyond the other: that is a portal', () => {
    const d = enrich(
      standing([
        { at: 0, actor: 'a', set: { x: -0.1 } },
        { at: 0, actor: 'a', to: { x: 1.1 }, dur: 28 },
      ]),
    );
    expect(poofs(d, 'a')).toEqual([]);
  });

  it('gives none to a whale that surfaces, a plane that comes in to land, or a bird', () => {
    const whale = enrich(
      standing(
        [
          { at: 0, actor: 'a', set: { x: 0.5, y: -1 } },
          { at: 2, actor: 'a', to: { y: 0 }, dur: 2 },
        ],
        'environment/vignettes/whale/whale',
        'pond',
      ),
    );
    expect(poofs(whale, 'a').filter((b) => b.at < 2)).toEqual([]);
    const plane = enrich(
      standing(
        [
          { at: 0, actor: 'a', set: { x: 0.2, y: 3 } },
          { at: 0, actor: 'a', to: { y: 0, x: 0.4 }, dur: 8 },
        ],
        'environment/vignettes/toy-plane/toy-plane',
        'runway',
      ),
    );
    expect(poofs(plane, 'a').filter((b) => b.at < 1)).toEqual([]);
    const bird = enrich(standing([{ at: 0, actor: 'a', set: { x: 0.5, s: 0.05 } }], 'proc:bird', 'sky'));
    expect(poofs(bird, 'a')).toEqual([]);
  });

  it('is in the catalog for the queues, the audiences and the props that pop up, and never for what travels', () => {
    const find = (id: string) => CATALOG.find((d) => d.id === id)!;
    for (const [id, actor] of [
      ['city-bus', 'w0'],
      ['juggler-show', 'w1'],
      ['circus-tent', 'tent'],
      ['snowman', 'man'],
      ['runway-lights-night', 'l0'],
    ] as const) {
      expect(poofs(find(id), actor).length, `${id}/${actor}`).toBeGreaterThanOrEqual(1);
    }
    for (const [id, actor] of [
      ['train-express', 'train'],
      ['strollers', 'a0'],
      ['zebra-herd', 'z0'],
      ['plane-takeoff', 'plane'],
      ['sail-race', 's0'],
    ] as const) {
      expect(poofs(find(id), actor), `${id}/${actor}`).toEqual([]);
    }
    // a handful of puffs each, never a cloud
    for (const d of CATALOG)
      for (const b of d.beats) if ('spawn' in b && b.spawn.dur === 0.35) expect(b.spawn.n).toBeLessThanOrEqual(5);
  });
});
