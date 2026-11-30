import { resolve } from 'node:path';
import { Group, Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  HANG_LEAN,
  MAX_RISE,
  applyDrape,
  findSkirtChainsIn,
  segmentDirection,
  segmentDirections,
  type DrapeBody,
  type DrapeLeg,
} from './skirtDrape';
import { readGlb } from './vrmFile.testutil';

const root = resolve(import.meta.dirname, '../../../../assets/characters');
const SKIRTED = ['vivi', 'victoria', 'vita', 'shino', 'shibu'];

// The bone tree of a .vrm file as three.js objects (names, transforms, hierarchy), plus the
// humanoid nodes
function loadTree(id: string): { scene: Group; bone: (name: string) => Object3D } {
  const g = readGlb(`${root}/${id}/${id}.vrm`);
  const nodes = g.json.nodes.map((n) => {
    const o = new Object3D();
    o.name = n.name ?? '';
    o.position.fromArray(n.translation ?? [0, 0, 0]);
    o.quaternion.fromArray(n.rotation ?? [0, 0, 0, 1]);
    o.scale.fromArray(n.scale ?? [1, 1, 1]);
    return o;
  });
  const child = new Set<number>();
  g.json.nodes.forEach((n, i) => {
    for (const c of n.children ?? []) {
      nodes[i]!.add(nodes[c]!);
      child.add(c);
    }
  });
  const scene = new Group();
  nodes.forEach((o, i) => {
    if (!child.has(i)) scene.add(o);
  });
  const humanBones = new Map(
    g.json.extensions.VRM.humanoid.humanBones.map((b) => [b.bone, b.node]),
  );
  scene.updateMatrixWorld(true);
  return { scene, bone: (name) => nodes[humanBones.get(name)!]! };
}

function sit(bone: (name: string) => Object3D): void {
  for (const side of ['left', 'right'] as const) {
    bone(`${side}UpperLeg`).quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2 - 0.1);
    bone(`${side}LowerLeg`).quaternion.setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2 + 0.1);
  }
}

describe('segmentDirection (the seated targets, pure)', () => {
  const leg: DrapeLeg = { hip: new Vector3(0, 0.5, 0), knee: new Vector3(0, 0.46, 0.4) };
  const pelvis = new Vector3(-0.1, 0.52, -0.05);
  const radius = 0.07;
  const up = new Vector3(0, 1, 0);

  it('a front chain follows the thigh, never rising above its slope plus a few degrees', () => {
    const thighSlope = Math.asin(leg.knee.clone().sub(leg.hip).normalize().y);
    for (const startY of [0.46, 0.5, 0.56, 0.66, 0.8]) {
      for (const startZ of [0, 0.1, 0.25]) {
        const d = segmentDirection(
          'front',
          new Vector3(0, startY, startZ),
          0.1,
          leg,
          pelvis,
          radius,
        );
        expect(d.length()).toBeCloseTo(1, 8);
        expect(Math.asin(d.y)).toBeLessThanOrEqual(thighSlope + MAX_RISE + 1e-6);
        expect(d.z).toBeGreaterThan(0); // toward the knee
      }
    }
  });

  it('a front chain that starts above the thigh settles onto it, and one inside the thigh climbs out gently', () => {
    const high = segmentDirection('front', new Vector3(0, 0.7, 0.05), 0.1, leg, pelvis, radius);
    expect(high.y).toBeLessThan(0); // falls onto the thigh
    const inside = segmentDirection('front', new Vector3(0, 0.44, 0.05), 0.1, leg, pelvis, radius);
    expect(inside.y).toBeGreaterThan(0);
    expect(Math.asin(inside.y)).toBeLessThanOrEqual(Math.asin(-0.1) + MAX_RISE + 1e-6);
  });

  it('past the knee a front chain falls straight down (a little forward)', () => {
    const d = segmentDirection('front', new Vector3(0, 0.46, 0.39), 0.1, leg, pelvis, radius);
    expect(d.y).toBeLessThan(-0.95);
    expect(d.z).toBeGreaterThan(0);
  });

  it('side chains fall off the seat leaning outward, back chains hang behind', () => {
    const side = segmentDirection('side', new Vector3(0.12, 0.5, 0), 0.1, leg, pelvis, radius);
    expect(side.y).toBeLessThan(-0.9);
    expect(side.x).toBeGreaterThan(0);
    expect(side.x).toBeLessThanOrEqual(HANG_LEAN + 1e-9);
    const back = segmentDirection('back', new Vector3(0.05, 0.45, -0.1), 0.1, leg, pelvis, radius);
    expect(back.y).toBeLessThan(-0.9);
    expect(back.z).toBeLessThan(0); // tucked behind
    expect(back.dot(up)).toBeLessThan(0);
  });
});

describe('the seated drape on the five skirted characters', () => {
  for (const id of SKIRTED) {
    describe(id, () => {
      const { scene, bone } = loadTree(id);
      const legs = [bone('leftUpperLeg'), bone('rightUpperLeg')];
      const chains = findSkirtChainsIn(scene, legs);
      const restQuats = chains.map((c) => c.bones.map((b) => b.quaternion.clone()));
      // the radius from the proportions (the real mesh estimate is exercised in the app)
      const length = bone('leftUpperLeg')
        .getWorldPosition(new Vector3())
        .distanceTo(bone('leftLowerLeg').getWorldPosition(new Vector3()));
      const body = (): DrapeBody => ({
        hips: bone('hips'),
        leftHip: bone('leftUpperLeg'),
        leftKnee: bone('leftLowerLeg'),
        rightHip: bone('rightUpperLeg'),
        rightKnee: bone('rightLowerLeg'),
        thighRadius: length * 0.16,
      });

      it('finds the skirt chains (front, side and back)', () => {
        expect(chains.length).toBeGreaterThanOrEqual(4);
        expect(chains.some((c) => c.part === 'front')).toBe(true);
        expect(chains.some((c) => c.part === 'back')).toBe(true);
        expect(chains.every((c) => c.bones.length >= 1)).toBe(true);
      });

      it('seated, no skirt segment points above the thigh plane, and nothing flares up at the lap', () => {
        sit(bone);
        scene.updateMatrixWorld(true);
        const b = body();
        applyDrape(chains, 1, b);
        const hipL = b.leftHip.getWorldPosition(new Vector3());
        const kneeL = b.leftKnee.getWorldPosition(new Vector3());
        const thigh = kneeL.clone().sub(hipL).normalize();
        const slope = Math.asin(thigh.y);
        for (const s of segmentDirections(chains)) {
          // no bone rises more than a few degrees above the thigh's own slope (the "thigh plane")
          expect(Math.asin(s.dir.y), `${s.chain.bones[0]!.name} #${s.index}`).toBeLessThanOrEqual(
            slope + MAX_RISE + 1e-4,
          );
          // and, relative to the pelvis, nothing points upward at all except that gentle climb out
          // of the thigh
          expect(s.dir.y).toBeLessThanOrEqual(Math.sin(Math.max(0, slope) + MAX_RISE) + 1e-4);
          if (s.chain.part !== 'front') expect(s.dir.y).toBeLessThan(-0.5);
        }
      });

      it('is a pure function of the legs: the same pose gives the same drape however often it runs', () => {
        sit(bone);
        scene.updateMatrixWorld(true);
        applyDrape(chains, 1, body());
        const first = chains.flatMap((c) => c.bones.map((b) => b.quaternion.clone()));
        applyDrape(chains, 1, body());
        const second = chains.flatMap((c) => c.bones.map((b) => b.quaternion.clone()));
        first.forEach((q, i) => expect(Math.abs(q.dot(second[i]!))).toBeGreaterThan(0.99999));
      });

      it('eases: at half amount every bone is between the rest pose and the drape', () => {
        for (const [i, c] of chains.entries())
          c.bones.forEach((b, j) => b.quaternion.copy(restQuats[i]![j]!));
        scene.updateMatrixWorld(true);
        applyDrape(chains, 1, body());
        const full = chains.map((c) => c.bones.map((b) => b.quaternion.clone()));
        for (const [i, c] of chains.entries())
          c.bones.forEach((b, j) => b.quaternion.copy(restQuats[i]![j]!));
        scene.updateMatrixWorld(true);
        applyDrape(chains, 0.5, body());
        chains.forEach((c, i) =>
          c.bones.forEach((b, j) => {
            const rest = restQuats[i]![j]!;
            const toFull = rest.angleTo(full[i]![j]!);
            expect(rest.angleTo(b.quaternion)).toBeLessThanOrEqual(toFull + 1e-6);
            expect(b.quaternion.angleTo(full[i]![j]!)).toBeLessThanOrEqual(toFull + 1e-6);
          }),
        );
      });

      it('amount 0 leaves the bones alone', () => {
        for (const [i, c] of chains.entries())
          c.bones.forEach((b, j) => b.quaternion.copy(restQuats[i]![j]!));
        applyDrape(chains, 0, body());
        chains.forEach((c, i) =>
          c.bones.forEach((b, j) => expect(b.quaternion.angleTo(restQuats[i]![j]!)).toBe(0)),
        );
      });
    });
  }

  it('gives the same drape under a scaled and turned model root (the rig is scaled to the standard height)', () => {
    for (const id of SKIRTED) {
      const { scene, bone } = loadTree(id);
      const legs = [bone('leftUpperLeg'), bone('rightUpperLeg')];
      const chains = findSkirtChainsIn(scene, legs);
      const holder = new Group();
      holder.scale.setScalar(0.78);
      holder.rotation.y = 2.3;
      holder.position.set(3, 0.2, -1);
      holder.add(scene);
      sit(bone);
      holder.updateMatrixWorld(true);
      const length = bone('leftUpperLeg')
        .getWorldPosition(new Vector3())
        .distanceTo(bone('leftLowerLeg').getWorldPosition(new Vector3()));
      applyDrape(chains, 1, {
        hips: bone('hips'),
        leftHip: bone('leftUpperLeg'),
        leftKnee: bone('leftLowerLeg'),
        rightHip: bone('rightUpperLeg'),
        rightKnee: bone('rightLowerLeg'),
        thighRadius: length * 0.16,
      });
      const thigh = bone('leftLowerLeg')
        .getWorldPosition(new Vector3())
        .sub(bone('leftUpperLeg').getWorldPosition(new Vector3()))
        .normalize();
      for (const seg of segmentDirections(chains)) {
        expect(Math.asin(seg.dir.y), id + ' ' + seg.chain.bones[0]!.name).toBeLessThanOrEqual(
          Math.asin(thigh.y) + MAX_RISE + 1e-4,
        );
      }
    }
  });

  it('works on spring bones, which switch off their automatic matrix update (the live rig does)', () => {
    for (const id of SKIRTED) {
      const { scene, bone } = loadTree(id);
      const chains = findSkirtChainsIn(scene, [bone('leftUpperLeg'), bone('rightUpperLeg')]);
      for (const c of chains) for (const b of c.bones) b.matrixAutoUpdate = false;
      sit(bone);
      scene.updateMatrixWorld(true);
      const length = bone('leftUpperLeg')
        .getWorldPosition(new Vector3())
        .distanceTo(bone('leftLowerLeg').getWorldPosition(new Vector3()));
      const body: DrapeBody = {
        hips: bone('hips'),
        leftHip: bone('leftUpperLeg'),
        leftKnee: bone('leftLowerLeg'),
        rightHip: bone('rightUpperLeg'),
        rightKnee: bone('rightLowerLeg'),
        thighRadius: length * 0.16,
      };
      applyDrape(chains, 1, body);
      const p = (o: Object3D): Vector3 => o.getWorldPosition(new Vector3());
      const lh = p(body.leftHip);
      const lk = p(body.leftKnee);
      const pelvis = lh.clone().add(p(body.rightHip)).multiplyScalar(0.5);
      for (const c of chains) {
        const start = p(c.bones[0]!);
        const end = p(c.bones[1] ?? c.tip!);
        const leg = c.left
          ? { hip: lh, knee: lk }
          : { hip: p(body.rightHip), knee: p(body.rightKnee) };
        const want = segmentDirection(
          c.part,
          start,
          start.distanceTo(end),
          leg,
          pelvis,
          body.thighRadius,
        );
        // the first segment really points where the solver wanted it (not left at the spring pose)
        expect(
          end.sub(start).normalize().distanceTo(want),
          id + ' ' + c.bones[0]!.name,
        ).toBeLessThan(1e-4);
      }
    }
  });

  it('Quaternion sanity: the identity is its own rest', () => {
    expect(new Quaternion().angleTo(new Quaternion())).toBe(0);
  });
});
