import { describe, expect, it } from 'vitest';
import { GUARD, guardAt, stepGuard, withinAlert, type GuardState } from './botsGuard';
import {
  STENCIL_IDS,
  SPRAY_PALETTE,
  asColorIndex,
  isStencilId,
  nextColor,
  nextStencil,
} from './botsStencils';

const POST = { x: 23.6, z: 4.4, yaw: 180 };

function run(
  start: GuardState,
  seconds: number,
  player: { x: number; z: number } | null,
  prankUntil: number,
): { state: GuardState; knocks: { dx: number; dz: number }[]; phases: string[] } {
  let state = start;
  const knocks: { dx: number; dz: number }[] = [];
  const phases: string[] = [];
  const dt = 1 / 30;
  for (let t = 0; t < seconds; t += dt) {
    const r = stepGuard(state, { dt, post: POST, player, prank: t < prankUntil });
    state = r.state;
    if (r.knock) knocks.push(r.knock);
    if (phases[phases.length - 1] !== state.phase) phases.push(state.phase);
  }
  return { state, knocks, phases };
}

describe('the security guard', () => {
  it('stays at his post when nothing happens', () => {
    const r = run(guardAt(POST.x, POST.z, 3), 10, { x: 24, z: -6 }, 0);
    expect(r.phases).toEqual(['post']);
    expect(r.state.x).toBe(POST.x);
  });

  it('jogs over, bonks once with a small knockback, and walks back', () => {
    const player = { x: 30, z: -10 };
    const r = run(guardAt(POST.x, POST.z, 3), 8, player, 0.2);
    expect(r.phases.slice(0, 3)).toEqual(['chase', 'bonk', 'return']);
    expect(r.phases[r.phases.length - 1]).toBe('post');
    expect(r.knocks).toHaveLength(1);
    const k = r.knocks[0] as { dx: number; dz: number };
    expect(Math.hypot(k.dx, k.dz)).toBeCloseTo(GUARD.knockMeters, 5);
    // away from him, not toward him
    expect(k.dz).toBeLessThan(0);
    expect(Math.hypot(r.state.x - POST.x, r.state.z - POST.z)).toBeLessThan(0.5);
  });

  it('does not react to a prank far from his lot', () => {
    const far = { x: 120, z: 40 };
    expect(withinAlert(POST, far.x, far.z)).toBe(false);
    const r = run(guardAt(POST.x, POST.z, 3), 5, far, 5);
    expect(r.phases).toEqual(['post']);
  });

  it('cannot bonk again until his cooldown is over', () => {
    const player = { x: 25, z: -2 };
    // keep pranking right under his nose for 20 s
    const r = run(guardAt(POST.x, POST.z, 3), 20, player, 20);
    expect(r.knocks.length).toBeGreaterThanOrEqual(2);
    expect(r.knocks.length).toBeLessThanOrEqual(Math.ceil(20 / GUARD.cooldownSeconds));
  });

  it('gives up when the player is out of the alert for good and never strays past his leash', () => {
    let state = guardAt(POST.x, POST.z, 3);
    const dt = 1 / 30;
    let maxAway = 0;
    // a runner 60 m off: he sets out, then turns back
    for (let t = 0; t < 40; t += dt) {
      const r = stepGuard(state, {
        dt,
        post: POST,
        player: { x: 80, z: -50 },
        prank: t < 0.1 && false,
      });
      state = r.state;
      maxAway = Math.max(maxAway, Math.hypot(state.x - POST.x, state.z - POST.z));
    }
    expect(maxAway).toBeLessThan(GUARD.leash + 3);
    // alerted by a prank near the post, the player then sprints away
    state = guardAt(POST.x, POST.z, 3);
    let t = 0;
    for (; t < 30; t += dt) {
      const player = { x: 20 + t * 8, z: -10 - t * 4 };
      const r = stepGuard(state, { dt, post: POST, player, prank: t < 0.1 });
      state = r.state;
      maxAway = Math.max(maxAway, Math.hypot(state.x - POST.x, state.z - POST.z));
    }
    expect(maxAway).toBeLessThan(GUARD.leash + 3);
    expect(['post', 'return']).toContain(state.phase);
  });
});

describe('stencils', () => {
  it('are exactly the six shapes: star, heart, smiley, paw, lightning and the Crew logo', () => {
    expect([...STENCIL_IDS]).toEqual(['star', 'heart', 'smiley', 'paw', 'lightning', 'crew']);
    expect(isStencilId('freehand')).toBe(false);
    expect(isStencilId('text')).toBe(false);
  });

  it('come in eight colours that the can cycles through', () => {
    expect(SPRAY_PALETTE).toHaveLength(8);
    expect(new Set(SPRAY_PALETTE).size).toBe(8);
    expect(asColorIndex(8)).toBeNull();
    expect(asColorIndex(-1)).toBeNull();
    expect(asColorIndex(3)).toBe(3);
    expect(nextColor(7)).toBe(0);
    expect(nextColor(0, -1)).toBe(7);
    expect(nextStencil('crew')).toBe('star');
    expect(nextStencil('star', -1)).toBe('crew');
  });
});
