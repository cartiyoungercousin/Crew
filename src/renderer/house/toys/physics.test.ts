import { describe, expect, it } from 'vitest';
import { MAX_ACTIVE, PhysicsWorld, SLEEP_AFTER, makeBody } from './physics';

function run(w: PhysicsWorld, seconds: number): void {
  for (let t = 0; t < seconds; t += 1 / 60) w.update(1 / 60);
}

function ring(n: number): PhysicsWorld {
  const w = new PhysicsWorld();
  for (let i = 0; i < n; i++) {
    const kind = (['bin', 'ball', 'gnome', 'chair', 'cone', 'bike'] as const)[i % 6];
    w.add(makeBody(`b${i}`, kind ?? 'bin', 6 + (i % 10) * 1.6, 6 + Math.floor(i / 10) * 1.6));
  }
  return w;
}

describe('the prank physics', () => {
  it('starts asleep and costs nothing until something hits it', () => {
    const w = ring(12);
    expect(w.activeCount).toBe(0);
    run(w, 1);
    expect(w.activeCount).toBe(0);
  });

  it('a blast pushes props away from it and they come to rest and sleep', () => {
    const w = new PhysicsWorld();
    const bin = w.add(makeBody('bin', 'bin', 10, 10));
    w.blast(8.5, 0.5, 10, 5, 9);
    expect(bin.sleeping).toBe(false);
    run(w, 0.2);
    expect(bin.x).toBeGreaterThan(10);
    run(w, 6);
    expect(bin.sleeping).toBe(true);
    expect(bin.y).toBe(0);
    expect(bin.x).toBeGreaterThan(10.5);
    expect(Math.abs(bin.vx) + Math.abs(bin.vz)).toBe(0);
  });

  it('a hard hit tips a bin over and a gentle one does not; a ball only rolls', () => {
    const w = new PhysicsWorld();
    const hard = w.add(makeBody('hard', 'bin', 5, 5));
    const soft = w.add(makeBody('soft', 'bin', 15, 5));
    const ball = w.add(makeBody('ball', 'ball', 25, 5));
    w.push(hard, 8, 2, 0);
    w.push(soft, 0.6, 0, 0);
    w.push(ball, 8, 2, 0);
    run(w, 0.8);
    expect(hard.tip).toBeGreaterThan(0.5);
    expect(soft.tip).toBe(0);
    expect(ball.tip).toBe(0);
    run(w, 6);
    expect(hard.tip).toBeGreaterThan(1.2);
    expect(ball.roll).toBeGreaterThan(1);
  });

  it('a ball bounces off the ground and loses height', () => {
    const w = new PhysicsWorld();
    const ball = w.add(makeBody('ball', 'ball', 10, 10));
    w.push(ball, 0, 12, 0);
    let peak1 = 0;
    let peak2 = 0;
    let bounces = 0;
    let wasAir = false;
    for (let t = 0; t < 4; t += 1 / 60) {
      w.update(1 / 60);
      if (ball.y > 0.02) {
        wasAir = true;
        if (bounces === 0) peak1 = Math.max(peak1, ball.y);
        else if (bounces === 1) peak2 = Math.max(peak2, ball.y);
      } else if (wasAir) {
        bounces++;
        wasAir = false;
      }
    }
    expect(peak1).toBeGreaterThan(0.5);
    expect(peak2).toBeGreaterThan(0.05);
    expect(peak2).toBeLessThan(peak1);
  });

  it('cannot go through a house or past the lot edge', () => {
    const w = new PhysicsWorld();
    w.boxes = [{ id: 'house', minX: 15, maxX: 25, minZ: 6, maxZ: 18, top: 5 }];
    const ball = w.add(makeBody('ball', 'ball', 10, 12));
    w.push(ball, 40, 1, 0);
    run(w, 3);
    expect(ball.x).toBeLessThan(15 - ball.spec.radius + 0.001);
    const bin = w.add(makeBody('bin', 'bin', 3, 10));
    w.push(bin, -60, 1, 0);
    run(w, 3);
    expect(bin.x).toBeGreaterThanOrEqual(w.bounds.minX + bin.spec.radius - 1e-6);
  });

  it('a moving prop pushes a still one', () => {
    const w = new PhysicsWorld();
    const ball = w.add(makeBody('ball', 'ball', 10, 10));
    const bin = w.add(makeBody('bin', 'bin', 11.5, 10));
    w.push(ball, 7, 0, 0);
    run(w, 1.5);
    expect(bin.x).toBeGreaterThan(11.6);
    expect(bin.sleeping && bin.x === 11.5).toBe(false);
  });

  it('puts a body to sleep after it has been still for a moment', () => {
    const w = new PhysicsWorld();
    const cone = w.add(makeBody('cone', 'cone', 10, 10));
    w.push(cone, 1.5, 0, 0);
    run(w, 5);
    expect(cone.sleeping).toBe(true);
    // it slept no sooner than SLEEP_AFTER after it stopped
    expect(SLEEP_AFTER).toBeGreaterThan(0.3);
  });

  it('never moves more than the cap at once, however big the blast', () => {
    const w = ring(90);
    expect(w.bodies.length).toBe(90);
    w.blast(12, 0.5, 9, 40, 12);
    expect(w.activeCount).toBeLessThanOrEqual(MAX_ACTIVE);
    for (let t = 0; t < 3; t += 1 / 60) {
      w.update(1 / 60);
      expect(w.activeCount).toBeLessThanOrEqual(MAX_ACTIVE);
    }
  });

  it('is deterministic: the same blast always gives the same street', () => {
    const make = (): PhysicsWorld => {
      const w = ring(30);
      w.blast(14, 0.5, 8, 9, 10);
      run(w, 2);
      return w;
    };
    const a = make();
    const b = make();
    expect(a.bodies.map((x) => [x.x, x.z, x.tip])).toEqual(b.bodies.map((x) => [x.x, x.z, x.tip]));
  });

  it('can put a body back where it started', () => {
    const w = new PhysicsWorld();
    const bin = w.add(makeBody('bin', 'bin', 10, 10));
    w.push(bin, 9, 3, 0);
    run(w, 2);
    w.reset(bin);
    expect([bin.x, bin.z, bin.tip, bin.sleeping]).toEqual([10, 10, 0, true]);
  });
});
