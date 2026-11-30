import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Matrix4, type SkinnedMesh } from 'three';
import { describe, expect, it } from 'vitest';
import { STRIDE_FIX } from '../../../overlay/scene/animalMini';
import { animalProc, footPath } from './animalCatalog';
import {
  GAIT_LIMITS,
  GAITS,
  checkGaitOnRig,
  formatGaitTable,
  hasGait,
  type GaitName,
  type GaitReport,
} from './animalGaitCheck';
import { SHIPPED_ANIMALS, loadAnimalDef, loadAnimalRig } from './animalGaitCheck.testutil';
import { measureLegs } from './animalLegs';
import { AnimalAnimator, strideOf } from './animalPlayer';

const TROT: readonly GaitName[] = ['trotWalk', 'trotRun'];
const ALL: readonly GaitName[] = [
  'clipWalk',
  'clipRun',
  'procWalk',
  'procRun',
  'trotWalk',
  'trotRun',
];

function violations(r: GaitReport): string[] {
  const out: string[] = [];
  if (r.stretch > GAIT_LIMITS.stretch) out.push(`chain stretch ${r.stretch.toFixed(3)}`);
  if (r.scaleDev > GAIT_LIMITS.scaleDev) out.push(`bone scale ${r.scaleDev.toFixed(3)}`);
  if (r.skinEdge > GAIT_LIMITS.skinEdge) out.push(`skin edge p98 ${r.skinEdge.toFixed(2)}`);
  if (r.skinEdgeMax > GAIT_LIMITS.skinEdgeMax)
    out.push(`skin edge max ${r.skinEdgeMax.toFixed(2)}`);
  if (r.drift > GAIT_LIMITS.drift) out.push(`planted drift ${(r.drift * 100).toFixed(1)}%`);
  if (r.slide > GAIT_LIMITS.slide) out.push(`slide ${r.slide.toFixed(2)}`);
  const thin = r.legs.filter((l) => l.duty < GAIT_LIMITS.minDuty).map((l) => l.leg);
  if (thin.length > 0) out.push(`feet that never stand: ${thin.join(' ')}`);
  if (Math.abs(r.strideError) > GAIT_LIMITS.strideError)
    out.push(`stride off by ${(r.strideError * 100).toFixed(0)}%`);
  return out;
}

describe.each(SHIPPED_ANIMALS)(
  '%s: the walk and the run do not skate and do not stretch the legs',
  (id) => {
    it.each(TROT)('%s passes every limit, in the office and in desk mode', async (gait) => {
      // the office drives it at strideOf (one cycle covers that much ground)
      for (const fix of [1, STRIDE_FIX[id] ?? 1]) {
        const rig = await loadAnimalRig(id);
        const own = strideOf(rig)[GAITS[gait].run ? 'run' : 'walk'];
        const report = checkGaitOnRig(rig, id, gait, { stridePerCycle: own / fix });
        rig.dispose();
        expect(violations(report), `${id} ${gait}: ${JSON.stringify(report.legs)}`).toEqual([]);
      }
    });

    it('plays the trot in the definition: walking, entering, leaving and running are the trot refs', () => {
      const def = loadAnimalDef(id);
      for (const state of ['walk', 'entrance', 'exit'] as const)
        expect(
          def.animations[state].map((c) => c.ref),
          state,
        ).toEqual(['proc:animal.trot']);
      expect(def.animations.run.map((c) => c.ref)).toEqual(['proc:animal.trotRun']);
    });

    it('measures its legs at rest: soles on the floor, under a pivot; the pug swings from its girdles, the others from the hip', async () => {
      const rig = await loadAnimalRig(id);
      const legs = measureLegs(rig)!;
      expect(legs).not.toBeNull();
      for (const leg of ['FL', 'FR', 'BL', 'BR'] as const) {
        const g = legs[leg];
        expect(g.style, leg).toBe(id === 'pug' ? 'girdle' : 'jointed');
        // the middle of the sole is well under the pivot
        expect(g.pivot.y - g.sole.y, leg).toBeGreaterThan(rig.height * 0.2);
        expect(Math.abs(Math.min(...g.contact.map((v) => v.y))), leg).toBeLessThan(
          rig.height * 0.06,
        );
        expect(g.contact.length, leg).toBeGreaterThanOrEqual(12);
      }
      // the left legs are on +X (the dog stands off the origin: its file carries an armature
      // offset, see the report)
      expect(legs.FL.sole.x).toBeGreaterThan(legs.FR.sole.x);
      expect(legs.BL.sole.x).toBeGreaterThan(legs.BR.sole.x);
      expect(legs.FL.pivot.z).toBeGreaterThan(legs.BL.pivot.z);
      rig.dispose();
    });
  },
);

describe('the check itself', () => {
  it('flags the shipped Walk and Run clips of the pug and the dog (their legs stretch: the skin is bound to bones that sit at the paw)', async () => {
    for (const id of ['pug', 'dog'] as const) {
      const rig = await loadAnimalRig(id);
      const walk = checkGaitOnRig(rig, id, 'clipWalk');
      rig.dispose();
      expect(walk.skinEdge, `${id} walk clip`).toBeGreaterThan(GAIT_LIMITS.skinEdge);
    }
  });

  it('flags the cat Walk clip too: at no stride do all four paws stand on one floor (some never touch it)', async () => {
    for (const stride of [0.3, 0.36, 0.42, 0.5]) {
      const rig = await loadAnimalRig('cat');
      const r = checkGaitOnRig(rig, 'cat', 'clipWalk', { stridePerCycle: stride });
      rig.dispose();
      expect(
        r.legs.some((l) => l.duty < GAIT_LIMITS.minDuty),
        `stride ${stride}: ${JSON.stringify(r.legs.map((l) => l.duty))}`,
      ).toBe(true);
      expect(violations(r).length, `stride ${stride}`).toBeGreaterThan(0);
    }
  });

  it('a gait with the wrong stride is caught: a trot driven at twice its stride is far from the stride that plants the feet', async () => {
    const rig = await loadAnimalRig('pug');
    const own = strideOf(rig).walk;
    const r = checkGaitOnRig(rig, 'pug', 'trotWalk', { stridePerCycle: own * 2 });
    rig.dispose();
    expect(r.strideError).toBeGreaterThan(GAIT_LIMITS.strideError);
    expect(r.drift).toBeGreaterThan(GAIT_LIMITS.drift);
    expect(r.fitStride).toBeCloseTo(own, 1);
  });

  it('Crews own animals play the trot when anything asks for the Walk or Run clip (the owner avatar, the house); an animal the owner brought in keeps its clips', async () => {
    for (const id of SHIPPED_ANIMALS) {
      const rig = await loadAnimalRig(id);
      const animator = rig.createAnimator() as AnimalAnimator;
      animator.play('clip:Walk');
      expect(animator.current, id).toBe('proc:animal.trot');
      animator.play('clip:Run');
      expect(animator.current, id).toBe('proc:animal.trotRun');
      animator.play('proc:animal.stand');
      expect(animator.current, id).toBe('proc:animal.stand');
      animator.substituteGaits = false; // what the check does to measure the clips
      animator.play('clip:Walk');
      expect(animator.current, id).toBe('clip:Walk');
      rig.dispose();
    }
  });

  it('says which gaits a file has (the dog and the cat have no Run clip)', async () => {
    const dog = await loadAnimalRig('dog');
    expect(hasGait(dog, 'clipWalk')).toBe(true);
    expect(hasGait(dog, 'clipRun')).toBe(false);
    expect(hasGait(dog, 'trotRun')).toBe(true);
    dog.dispose();
    const pug = await loadAnimalRig('pug');
    expect(hasGait(pug, 'clipRun')).toBe(true);
    pug.dispose();
  });

  it.runIf(process.env.CREW_GAIT_TABLE)(
    'writes the table of every animal and gait (the path in CREW_GAIT_TABLE, or crew-gait-table.md in the temp folder when it is 1)',
    async () => {
      const reports: GaitReport[] = [];
      for (const id of SHIPPED_ANIMALS)
        for (const gait of ALL) {
          const rig = await loadAnimalRig(id);
          if (hasGait(rig, gait)) reports.push(checkGaitOnRig(rig, id, gait));
          rig.dispose();
        }
      const table = formatGaitTable(reports);
      const where =
        process.env.CREW_GAIT_TABLE === '1'
          ? join(tmpdir(), 'crew-gait-table.md')
          : process.env.CREW_GAIT_TABLE!;
      writeFileSync(where, `${table}\n`);
      expect(table.split('\n').length).toBe(reports.length + 2);
    },
  );
});

describe('the trot', () => {
  it('footPath: a planted foot keeps its place in the world through the stance, and the swing joins the stance without a jump', () => {
    for (const duty of [0.42, 0.62]) {
      const e = 0.3;
      const stride = e / duty;
      const steps = 200;
      let world: number | null = null;
      for (let i = 0; i < Math.floor(steps * duty) - 1; i++) {
        const c = i / steps;
        const here = footPath(c, e, duty).dz + stride * c;
        world ??= here;
        expect(here).toBeCloseTo(world, 6);
        expect(footPath(c, e, duty).lift).toBe(0);
      }
      // the end of the stance is the start of the swing; the end of the swing is the start of the
      // next stance
      expect(footPath(duty - 1e-9, e, duty).dz).toBeCloseTo(footPath(duty, e, duty).dz, 6);
      expect(footPath(1 - 1e-9, e, duty).dz).toBeCloseTo(footPath(0, e, duty).dz, 4);
      // the swing carries the foot from behind to ahead, up and down
      const mid = footPath(duty + (1 - duty) / 2, e, duty);
      expect(mid.lift).toBeCloseTo(1, 5);
      expect(Math.abs(mid.dz)).toBeLessThan(e * 0.2);
    }
  });

  it('the pug paw skin follows its leg: with a girdle swung, each IK controller sits exactly where the girdle puts its skin', async () => {
    const rig = await loadAnimalRig('pug');
    const animator = rig.createAnimator() as AnimalAnimator;
    animator.play('proc:animal.trot', 0, 0.05);
    animator.update(1);
    const mesh = [...skinnedOf(rig)][0]!;
    const bones = mesh.skeleton.bones;
    const skinMatrix = (name: string): Matrix4 => {
      const i = bones.findIndex((b) => b.name === name);
      return bones[i]!.matrixWorld.clone().multiply(mesh.skeleton.boneInverses[i]!);
    };
    for (const c of [0.1, 0.35, 0.6, 0.85]) {
      animator.params.walkPhase = c * strideOf(rig).walk * 8;
      animator.update(1 / 60);
      rig.root.updateMatrixWorld(true);
      for (const leg of ['FL', 'FR', 'BL', 'BR']) {
        const g = skinMatrix(`leg${leg}_girdle`).elements;
        const k = skinMatrix(`ik${leg}`).elements;
        for (let i = 0; i < 16; i++) expect(k[i]!, `${leg} ${c} [${i}]`).toBeCloseTo(g[i]!, 4);
      }
    }
    rig.dispose();
  });

  it('with no legs measured (a stand-in) the trot falls back to the old gait instead of failing', () => {
    const written: number[] = [];
    const api = {
      species: 'pug' as const,
      params: { seated: false, sitDrop: 0, walkPhase: 5 },
      stride: { walk: 0.6, run: 1 },
      root: { x: 0, y: 0, z: 0, pitch: 0, roll: 0 },
      clock: 0,
      rump: { y: 0.4, z: -0.3 },
      core: { y: 0.45, z: 0 },
      has: () => true,
      rot: (_b: string, pitch: number) => void written.push(pitch),
      move: () => undefined,
    };
    animalProc('animal.trot')!.fn(api as never, 0.3);
    animalProc('animal.trotRun')!.fn(api as never, 0.3);
    expect(written.length).toBeGreaterThan(0);
    expect(written.every(Number.isFinite)).toBe(true);
  });
});

function skinnedOf(rig: { model: { traverse: (f: (o: unknown) => void) => void } }): SkinnedMesh[] {
  const out: SkinnedMesh[] = [];
  rig.model.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) out.push(o as SkinnedMesh);
  });
  return out;
}
