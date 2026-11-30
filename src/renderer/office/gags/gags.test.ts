import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  GAG_ANIMAL,
  GAG_PEN_SPIN_REF,
  GAG_PEN_TAP_REF,
  GAG_SIP_REF,
  GAG_SPIN_REF,
} from './gagRefs';
import { TAU } from './gagMath';
import { ChairSpinGag, CoffeeWobbleGag, PenGag } from './seatedGags';
import { CatNapGag, PugChairGag } from './visitGags';
import { FakeActor, fakeContext, runFor } from './gagFakes.testutil';

// the sleeper's z's draw a tiny canvas texture: there is no document in the node test environment
beforeAll(() => {
  vi.stubGlobal('document', {
    createElement: () => ({ width: 0, height: 0, getContext: () => null }),
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
});

function advanceTo(
  gag: { phase: string; update(dt: number): boolean },
  actor: FakeActor,
  phase: string,
  max = 40,
): boolean {
  const dt = 1 / 60;
  for (let t = 0; t < max; t += dt) {
    if (actor.moving) actor.arrive();
    if (gag.phase === phase) return true;
    if (gag.update(dt)) return false;
  }
  return false;
}

function thinker(id = 'a'): FakeActor {
  const a = new FakeActor(id);
  a.visualNow = 'thinking';
  return a;
}

describe('ChairSpinGag', () => {
  it('turns the body and the chair once round and settles exactly where it started, without moving anyone', () => {
    const a = thinker();
    const gag = new ChairSpinGag(fakeContext({ a }), 'a');
    const ended = runFor(gag, 5, () => {
      // the actor is never walked, tasked or moved
      expect(a.taskActive).toBe(false);
      expect(a.offset).toEqual({ x: 0, y: 0, z: 0 });
    });
    expect(ended).not.toBeNull();
    expect(ended!).toBeGreaterThan(1.5);
    expect(ended!).toBeLessThan(2.6);
    expect(a.maxAbsYaw).toBeGreaterThan(TAU * 0.98);
    expect(a.maxAbsYaw).toBeLessThanOrEqual(TAU + 1e-6);
    // everything is back
    expect(a.gagHolds).toBe(false);
    expect(a.played[0]).toBe(GAG_SPIN_REF);
    expect(a.played[a.played.length - 1]).toBeNull();
    expect(a.calls).not.toContain('beginTask');
  });

  it('the spin has no jump: the yaw changes by a small step every frame', () => {
    const a = thinker();
    const gag = new ChairSpinGag(fakeContext({ a }), 'a');
    let last = 0;
    let worst = 0;
    runFor(gag, 5, () => {
      worst = Math.max(worst, Math.abs(a.yaw - last));
      last = a.yaw;
    });
    // 60 fps, one turn in about a second: never more than a quarter radian between two frames
    expect(worst).toBeLessThan(0.25);
  });

  it('stops at once when the thinker starts something else, winding the turn down smoothly', () => {
    const a = thinker();
    const gag = new ChairSpinGag(fakeContext({ a }), 'a');
    let dropped = false;
    const ended = runFor(gag, 5, (t) => {
      if (t > 0.9 && !dropped) {
        dropped = true;
        a.visualNow = 'editing';
      }
    });
    expect(ended).not.toBeNull();
    expect(ended!).toBeLessThan(1.8);
    expect(a.gagHolds).toBe(false);
  });

  it('ends when the actor leaves its chair or is given a task, and a hard stop tidies at once', () => {
    for (const patch of [{ seatedNow: false }, { taskActive: true }]) {
      const a = thinker();
      Object.assign(a, patch);
      const gag = new ChairSpinGag(fakeContext({ a }), 'a');
      expect(runFor(gag, 3)).not.toBeNull();
      expect(a.maxAbsYaw).toBeLessThan(0.3);
    }
    const a = thinker();
    const gag = new ChairSpinGag(fakeContext({ a }), 'a');
    runFor(gag, 0.8);
    expect(a.gagHolds).toBe(true);
    gag.stop(true);
    expect(a.gagHolds).toBe(false);
    expect(gag.update(1 / 60)).toBe(true);
  });

  it('a gone actor ends the gag', () => {
    const a = thinker();
    const ctx = fakeContext({ a });
    const gag = new ChairSpinGag(ctx, 'a');
    expect(gag.update(1 / 60)).toBe(false);
    const gone = new ChairSpinGag(fakeContext({}), 'a');
    expect(gone.update(1 / 60)).toBe(true);
  });
});

describe('PenGag', () => {
  it('holds a pen in the right hand, taps, spins, and puts it away (the pen leaves the hand)', () => {
    const a = thinker();
    const gag = new PenGag(fakeContext({ a }), 'a', '#e8c547');
    let sawPen = false;
    let visibleWhileTapping = false;
    const ended = runFor(gag, 12, (t) => {
      if (a.hand.children.length > 0) {
        sawPen = true;
        if (t > 1 && gag.phase === 'tap' && a.hand.children[0]!.visible) visibleWhileTapping = true;
      }
    });
    expect(ended).not.toBeNull();
    expect(ended!).toBeGreaterThan(6);
    expect(ended!).toBeLessThan(8);
    expect(sawPen).toBe(true);
    expect(visibleWhileTapping).toBe(true);
    expect(a.hand.children.length).toBe(0);
    expect(a.played.filter((r) => r !== null)).toEqual([GAG_PEN_TAP_REF, GAG_PEN_SPIN_REF]);
    expect(a.gagHolds).toBe(false);
    expect(a.calls).not.toContain('beginTask');
  });

  it('does nothing for a character with no hand to hold it in', () => {
    const a = thinker();
    a.hasHand = false;
    const gag = new PenGag(fakeContext({ a }), 'a');
    expect(gag.update(1 / 60)).toBe(true);
    expect(a.played.filter((r) => r !== null)).toEqual([]);
    expect(a.gagHolds).toBe(false);
  });

  it('puts the pen away the moment the thinker starts working', () => {
    const a = thinker();
    const gag = new PenGag(fakeContext({ a }), 'a');
    let worked = false;
    const ended = runFor(gag, 12, (t) => {
      if (t > 2 && !worked) {
        worked = true;
        a.visualNow = 'editing';
      }
    });
    expect(ended).not.toBeNull();
    expect(ended!).toBeLessThan(2.2);
    expect(a.hand.children.length).toBe(0);
    expect(a.gagHolds).toBe(false);
  });

  it('a hard stop leaves nothing in the hand', () => {
    const a = thinker();
    const gag = new PenGag(fakeContext({ a }), 'a');
    runFor(gag, 1);
    expect(a.hand.children.length).toBe(1);
    gag.stop(true);
    expect(a.hand.children.length).toBe(0);
    expect(a.gagHolds).toBe(false);
  });
});

describe('CoffeeWobbleGag', () => {
  it('rocks the mug a little and settles it: never a big swing, back to zero at the end', () => {
    const a = new FakeActor('a');
    const gag = new CoffeeWobbleGag(fakeContext({ a }), 'a');
    const faces = new Set<string>();
    let clip = 0;
    const ended = runFor(gag, 8, () => {
      clip += 1 / 60;
      a.gagClipTime = clip;
      if (a.face) faces.add(Object.keys(a.face).join());
    });
    expect(ended).not.toBeNull();
    expect(ended!).toBeGreaterThan(4);
    expect(ended!).toBeLessThan(5);
    expect(a.maxWobble).toBeGreaterThan(0.15);
    expect(a.maxWobble).toBeLessThan(0.45);
    expect(a.wobble).toEqual({ x: 0, z: 0 });
    expect(a.played[0]).toBe(GAG_SIP_REF);
    expect(faces.has('surprised')).toBe(true);
    expect(a.gagHolds).toBe(false);
    expect(a.calls).not.toContain('beginTask');
  });

  it('stops when the agent starts working', () => {
    const a = new FakeActor('a');
    const gag = new CoffeeWobbleGag(fakeContext({ a }), 'a');
    runFor(gag, 1);
    a.visualNow = 'editing';
    expect(runFor(gag, 1)).not.toBeNull();
    expect(a.gagHolds).toBe(false);
  });
});

function pugRoom(): { pug: FakeActor; host: FakeActor; ctx: ReturnType<typeof fakeContext> } {
  const pug = new FakeActor('pug', { x: 0, z: 0 });
  pug.isAnimal = true;
  const host = new FakeActor('host', { x: 10, z: 0 });
  host.seatedNow = false;
  host.placeNow = 'whiteboard';
  return { pug, host, ctx: fakeContext({ pug, host }) };
}

describe('PugChairGag', () => {
  it('walks to the host chair, hops on, sits, and when the host comes back is startled, hops down and goes home', () => {
    const { pug, host, ctx } = pugRoom();
    const gag = new PugChairGag(ctx, 'pug', 'host');
    const phases: string[] = [];
    let backAt: number | null = null;
    const ended = runFor(gag, 30, (t) => {
      if (phases[phases.length - 1] !== gag.phase) phases.push(gag.phase);
      if (pug.moving) pug.arrive();
      if (gag.phase === 'sit' && backAt === null) backAt = t + 2;
      if (backAt !== null && t >= backAt) host.placeNow = 'desk';
    });
    expect(ended).not.toBeNull();
    expect(phases).toEqual(
      expect.arrayContaining(['go', 'crouch', 'hop', 'sit', 'startle', 'hopOff']),
    );
    // it gave the chair back quickly once the host turned for its desk
    expect(ended! - backAt!).toBeLessThan(1.4);
    // it went to the host's standing spot, then up to the seat height of the chair
    expect(pug.target).toMatchObject({ x: 11.7, z: 2.2 });
    expect(pug.maxOffsetY).toBeGreaterThan(0.44);
    expect(pug.maxOffsetY).toBeLessThan(0.75); // the hop rises about 0.15 above the seat
    // everything tidy: no offset, no held clip, the task handed back
    expect(pug.gagHolds).toBe(false);
    expect(pug.taskActive).toBe(false);
    expect(pug.calls).toEqual(expect.arrayContaining(['beginTask', 'goTo', 'endTask']));
    expect(pug.played).toEqual(
      expect.arrayContaining([GAG_ANIMAL.crouch, GAG_ANIMAL.smug, GAG_ANIMAL.startle]),
    );
  });

  it('sits on the chair, in the chair spot, at the chair height', () => {
    const { pug, host, ctx } = pugRoom();
    const gag = new PugChairGag(ctx, 'pug', 'host');
    expect(advanceTo(gag, pug, 'sit')).toBe(true);
    // the chair rolled back: desk-local (1.65, 1.7) at the desk's own world position
    expect(pug.pos.x + pug.offset.x).toBeCloseTo(11.65, 2);
    expect(pug.pos.z + pug.offset.z).toBeCloseTo(1.7, 2);
    expect(pug.offset.y).toBeCloseTo(host.deskHandle.chair.height, 2);
    gag.stop(true);
  });

  it('is gone from the chair within a second and a half of a graceful stop', () => {
    const { pug, ctx } = pugRoom();
    const gag = new PugChairGag(ctx, 'pug', 'host');
    expect(advanceTo(gag, pug, 'sit')).toBe(true);
    gag.stop(false);
    const ended = runFor(gag, 4);
    expect(ended).not.toBeNull();
    expect(ended!).toBeLessThan(1.5);
    expect(pug.gagHolds).toBe(false);
    expect(pug.taskActive).toBe(false);
  });

  it('a hard stop tidies at once, even on the chair', () => {
    const { pug, ctx } = pugRoom();
    const gag = new PugChairGag(ctx, 'pug', 'host');
    expect(advanceTo(gag, pug, 'sit')).toBe(true);
    gag.stop(true);
    expect(pug.gagHolds).toBe(false);
    expect(pug.taskActive).toBe(false);
    expect(gag.update(1 / 60)).toBe(true);
  });

  it('the host coming back before the pug has arrived: no hop at all, the pug just walks home', () => {
    const { pug, host, ctx } = pugRoom();
    const gag = new PugChairGag(ctx, 'pug', 'host');
    expect(runFor(gag, 0.5)).toBeNull();
    host.placeNow = 'desk';
    expect(runFor(gag, 1)).not.toBeNull();
    expect(pug.maxOffsetY).toBe(0);
    expect(pug.taskActive).toBe(false);
    expect(pug.gagHolds).toBe(false);
  });

  it('a pug with work to do (or the host seated again) leaves the gag', () => {
    const a = pugRoom();
    const g1 = new PugChairGag(a.ctx, 'pug', 'host');
    runFor(g1, 0.4);
    a.pug.visualNow = 'editing';
    expect(runFor(g1, 1)).not.toBeNull();
    expect(a.pug.taskActive).toBe(false);
    const b = pugRoom();
    const g2 = new PugChairGag(b.ctx, 'pug', 'host');
    runFor(g2, 0.4);
    b.host.seatedNow = true;
    expect(runFor(g2, 1)).not.toBeNull();
    expect(b.pug.taskActive).toBe(false);
  });

  it('gives up on a blocked aisle after a while instead of standing there for good', () => {
    const { pug, ctx } = pugRoom();
    const gag = new PugChairGag(ctx, 'pug', 'host');
    const ended = runFor(gag, 30); // never arrives
    expect(ended).not.toBeNull();
    expect(ended!).toBeGreaterThan(15);
    expect(ended!).toBeLessThan(20);
    expect(pug.taskActive).toBe(false);
    expect(pug.gagHolds).toBe(false);
  });

  it('a room rebuilt under it (the task is reset) ends it without touching the task', () => {
    const { pug, ctx } = pugRoom();
    const gag = new PugChairGag(ctx, 'pug', 'host');
    runFor(gag, 0.5);
    pug.taskActive = false;
    pug.calls.length = 0;
    expect(runFor(gag, 1)).not.toBeNull();
    expect(pug.calls).not.toContain('endTask');
    expect(pug.gagHolds).toBe(false);
  });

  it('never starts for a pug that is walking or already busy', () => {
    for (const patch of [{ taskActive: true }, { seatedNow: false }]) {
      const { pug, ctx } = pugRoom();
      Object.assign(pug, patch);
      const gag = new PugChairGag(ctx, 'pug', 'host');
      expect(runFor(gag, 1)).not.toBeNull();
      expect(pug.calls).not.toContain('goTo');
    }
  });
});

function catRoom(own: boolean): {
  cat: FakeActor;
  host: FakeActor;
  ctx: ReturnType<typeof fakeContext>;
} {
  const cat = new FakeActor('cat', { x: 0, z: 0 });
  cat.isAnimal = true;
  const host = own ? cat : new FakeActor('host', { x: 10, z: 0 });
  const actors: Record<string, FakeActor> = own ? { cat } : { cat, host };
  return { cat, host, ctx: fakeContext(actors) };
}

describe('CatNapGag', () => {
  it("visits an idle agent: walks over, hops up onto the keyboard, sleeps with z's, and hops off when the host starts working", () => {
    const { cat, host, ctx } = catRoom(false);
    const gag = new CatNapGag(ctx, 'cat', 'host');
    const phases: string[] = [];
    let wakeAt: number | null = null;
    let sawZ = false;
    const ended = runFor(gag, 40, (t) => {
      if (phases[phases.length - 1] !== gag.phase) phases.push(gag.phase);
      if (cat.moving) cat.arrive();
      if (ctx.scene.children.some((c) => c.name === 'GagZzz')) sawZ = true;
      if (gag.phase === 'nap' && wakeAt === null) wakeAt = t + 3;
      if (wakeAt !== null && t >= wakeAt) host.visualNow = 'editing';
    });
    expect(ended).not.toBeNull();
    expect(phases).toEqual(
      expect.arrayContaining([
        'go',
        'crouch',
        'leap',
        'creep',
        'settle',
        'nap',
        'wake',
        'creepBack',
        'leapOff',
      ]),
    );
    // it slept on the keyboard (desk-local 0.86, 2.2 on a desk 10 along), at desk height
    expect(sawZ).toBe(true);
    expect(cat.maxOffsetY).toBeGreaterThan(0.55);
    expect(cat.maxOffsetY).toBeLessThan(0.75);
    // it was off the desk again within about four seconds of the host starting work
    expect(ended! - wakeAt!).toBeLessThan(4.5);
    // tidy: the z's are gone, the task is handed back, nothing is held
    expect(ctx.scene.children.some((c) => c.name === 'GagZzz')).toBe(false);
    expect(cat.taskActive).toBe(false);
    expect(cat.gagHolds).toBe(false);
    expect(cat.played).toEqual(
      expect.arrayContaining([GAG_ANIMAL.crouch, GAG_ANIMAL.nap, GAG_ANIMAL.napWake]),
    );
  });

  it('sleeps exactly on the keyboard', () => {
    const { cat, ctx } = catRoom(false);
    const gag = new CatNapGag(ctx, 'cat', 'host');
    expect(advanceTo(gag, cat, 'nap')).toBe(true);
    // desk-local (0.86, 2.2) on a desk 10 along, on the keys (0.6 desk top + 0.02)
    expect(cat.pos.x + cat.offset.x).toBeCloseTo(10.86, 2);
    expect(cat.pos.z + cat.offset.z).toBeCloseTo(2.2, 2);
    expect(cat.pos.y + cat.offset.y).toBeCloseTo(0.62, 2);
    gag.stop(true);
  });

  it('with nobody to visit it naps on its own keyboard: it never takes the crowd task, and ends tidy', () => {
    const { cat, ctx } = catRoom(true);
    const gag = new CatNapGag(ctx, 'cat', 'cat');
    let wakeAt: number | null = null;
    let sawNap = false;
    const ended = runFor(gag, 40, (t) => {
      if (gag.phase === 'nap') {
        sawNap = true;
        if (wakeAt === null) wakeAt = t + 2;
      }
      if (wakeAt !== null && t >= wakeAt) cat.visualNow = 'editing';
    });
    expect(ended).not.toBeNull();
    expect(sawNap).toBe(true);
    expect(cat.calls).not.toContain('beginTask');
    expect(cat.gagHolds).toBe(false);
    expect(ended! - wakeAt!).toBeLessThan(4);
  });

  it("a hard stop while asleep tidies at once (and removes the z's)", () => {
    const { cat, ctx } = catRoom(false);
    const gag = new CatNapGag(ctx, 'cat', 'host');
    expect(advanceTo(gag, cat, 'nap')).toBe(true);
    runFor(gag, 0.3); // the z's are up
    expect(ctx.scene.children.some((c) => c.name === 'GagZzz')).toBe(true);
    gag.stop(true);
    expect(cat.gagHolds).toBe(false);
    expect(cat.taskActive).toBe(false);
    expect(ctx.scene.children.some((c) => c.name === 'GagZzz')).toBe(false);
  });

  it('a cat with work to do, or a host who is already busy, does not start', () => {
    const a = catRoom(false);
    a.host.visualNow = 'editing';
    const g1 = new CatNapGag(a.ctx, 'cat', 'host');
    runFor(g1, 1.5);
    expect(a.cat.maxOffsetY).toBe(0);
    expect(a.cat.taskActive).toBe(false);
    const b = catRoom(false);
    b.cat.visualNow = 'editing';
    const g2 = new CatNapGag(b.ctx, 'cat', 'host');
    expect(runFor(g2, 2)).not.toBeNull();
    expect(b.cat.taskActive).toBe(false);
  });

  it('gives up on a blocked aisle', () => {
    const { cat, ctx } = catRoom(false);
    const gag = new CatNapGag(ctx, 'cat', 'host');
    const ended = runFor(gag, 30);
    expect(ended).not.toBeNull();
    expect(ended!).toBeLessThan(20);
    expect(cat.taskActive).toBe(false);
    expect(cat.gagHolds).toBe(false);
  });
});
