// Rules that every script keeps (read off the engine, not off the JSON)
import { describe, expect, it } from 'vitest';
import { CLOUD_TERRACE } from '../theme';
import { MODEL_EXTENTS, actorExtent, footprintOf } from '../zones';
import { CATALOG } from './catalog';
import { FITTED_LAT, compile, evalActor, newActorState, runFade } from './engine';
import { SUSPEND_FADE_SECONDS } from './scheduler';

const LANE_LENGTHS = [6, 8, 12];

describe('a crossing: the ducks cross the road and the car gives way', () => {
  const crossings = CATALOG.filter((d) => d.crossing);
  const stripHalf = CLOUD_TERRACE.lanes.road.width / 2;

  it('are the duck parade and the sheep jam, and they are rare', () => {
    expect(crossings.map((d) => d.id)).toEqual(['duck-parade', 'sheep-jam']);
    for (const c of crossings) expect(c.rarity).toBe('rare');
  });

  for (const d of crossings) {
    const c = compile(d);
    const idx = new Map(d.actors.map((a, i) => [a.id, i] as const));
    const crossers = d.crossing!.actors.map((id) => idx.get(id)!);
    const yielders = d.crossing!.yield.map((id) => idx.get(id)!);
    const st = newActorState();
    const at = (i: number, t: number, length: number) => {
      evalActor(c, i, t, st);
      return {
        s: st.x * length + st.along,
        lat: st.lat * FITTED_LAT,
        scale: st.s,
        r: actorExtent(d.actors[i]!)!.r,
        len: actorExtent(d.actors[i]!)!.len,
      };
    };

    for (const length of LANE_LENGTHS) {
      it(`keeps every vehicle stopped clear of a duck that is on the road (lane of ${length} units)`, () => {
        let onRoad = 0;
        for (let t = 0; t <= d.duration; t += 0.1) {
          for (const ci of crossers) {
            const duck = at(ci, t, length);
            if (duck.scale < 0.3 || Math.abs(duck.lat) > stripHalf + duck.r) continue;
            onRoad++;
            for (const yi of yielders) {
              const car = at(yi, t, length);
              const clearance = car.len / 2 + duck.r + 0.35;
              expect(
                Math.abs(car.s - duck.s),
                `${d.actors[yi]!.id} at ${t.toFixed(1)}s is ${Math.abs(car.s - duck.s).toFixed(2)} from ${d.actors[ci]!.id}`,
              ).toBeGreaterThanOrEqual(clearance);
            }
          }
        }
        // the test saw ducks on the road (it is not passing for lack of looking)
        expect(onRoad).toBeGreaterThan(50);
      });
    }

    it('starts and ends the ducks at the verge, never on the road', () => {
      for (let t = 0; t <= d.duration; t += 0.1) {
        for (const ci of crossers) {
          const duck = at(ci, t, 8);
          // while it is appearing or disappearing (not at full size) it is beside the road
          if (duck.scale < 0.95) {
            expect(Math.abs(duck.lat), `${d.actors[ci]!.id} at ${t.toFixed(1)}s`).toBeGreaterThan(
              stripHalf + 0.05,
            );
          }
        }
      }
    });

    it('walks the ducks in single file, never one on another, and across to the other side', () => {
      for (let t = 0; t <= d.duration; t += 0.1) {
        for (let a = 0; a < crossers.length; a++)
          for (let b = a + 1; b < crossers.length; b++) {
            const p = at(crossers[a]!, t, 8);
            const q = at(crossers[b]!, t, 8);
            if (p.scale < 0.5 || q.scale < 0.5) continue;
            const apart = Math.hypot(p.s - q.s, p.lat - q.lat);
            expect(apart, `ducks ${a} and ${b} at ${t.toFixed(1)}s`).toBeGreaterThan(
              (p.len + q.len) / 2 - 0.08,
            );
          }
      }
      for (const ci of crossers) {
        const lats: number[] = [];
        for (let t = 0; t <= d.duration; t += 0.5) lats.push(at(ci, t, 8).lat);
        expect(Math.min(...lats)).toBeLessThan(-stripHalf);
        expect(Math.max(...lats)).toBeGreaterThan(stripHalf);
      }
    });

    it('lets the vehicles wait a visible while and then drive on (they are not just parked)', () => {
      for (const yi of yielders) {
        let stopped = 0;
        let last = at(yi, 0, 8).s;
        let moved = 0;
        for (let t = 0.1; t <= d.duration; t += 0.1) {
          const s = at(yi, t, 8).s;
          if (Math.abs(s - last) < 0.002) stopped += 0.1;
          else moved += 0.1;
          last = s;
        }
        expect(stopped).toBeGreaterThan(8);
        expect(moved).toBeGreaterThan(10);
        expect(at(yi, d.duration - 2, 8).s).toBeGreaterThan(8 * 1.0);
      }
    });
  }
});

describe('nothing pops in, vanishes or teleports', () => {
  it('starts and ends every scene from nothing (the run fade scales everything in over 0.8 s and out over 1.2 s)', () => {
    for (const d of CATALOG) {
      expect(runFade(0, d.duration, 0, SUSPEND_FADE_SECONDS), d.id).toBe(0);
      expect(runFade(d.duration, d.duration, 0, SUSPEND_FADE_SECONDS), d.id).toBe(0);
      expect(runFade(0.8, d.duration, 0, SUSPEND_FADE_SECONDS), d.id).toBeCloseTo(1, 6);
      expect(runFade(d.duration - 1.2, d.duration, 0, SUSPEND_FADE_SECONDS), d.id).toBeCloseTo(
        1,
        6,
      );
    }
  });

  it('never moves an actor that is on the picture by a jump (a `set` in the middle of a run)', () => {
    const st = newActorState();
    const prev = { s: 0, lat: 0, y: 0, scale: 0 };
    const jumps: string[] = [];
    for (const d of CATALOG) {
      const c = compile(d);
      d.actors.forEach((a, i) => {
        let have = false;
        for (let t = 0; t <= d.duration; t += 0.1) {
          evalActor(c, i, t, st);
          const cur = { s: st.x * 8 + st.along, lat: st.lat * FITTED_LAT, y: st.y, scale: st.s };
          // (an actor that rises out of the water or sinks under it, the whale, comes from below
          // the surface: no pop)
          const buried = prev.y < -0.4 || cur.y < -0.4;
          if (have && prev.scale > 0.3 && cur.scale > 0.3 && !buried) {
            const step = Math.hypot(cur.s - prev.s, cur.lat - prev.lat, cur.y - prev.y);
            // the fastest thing in the catalog covers a few units a second; a teleport covers more
            // in one step
            if (step > 0.6)
              jumps.push(`${d.id}/${a.id} at ${t.toFixed(1)}s moved ${step.toFixed(2)}`);
          }
          // a big change of size in one step is a pop, not a grow
          if (have && Math.abs(cur.scale - prev.scale) > 0.5)
            jumps.push(
              `${d.id}/${a.id} at ${t.toFixed(1)}s changed size ${prev.scale.toFixed(2)} -> ${cur.scale.toFixed(2)}`,
            );
          Object.assign(prev, cur);
          have = true;
        }
      });
    }
    expect(jumps).toEqual([]);
  });

  it('declares a size (extent) for every model, so a scene always knows how much room it takes', () => {
    const ids = Object.keys(MODEL_EXTENTS);
    expect(ids.length).toBeGreaterThan(30);
    for (const d of CATALOG) expect(footprintOf(d).length, d.id).toBeGreaterThan(0);
  });
});
