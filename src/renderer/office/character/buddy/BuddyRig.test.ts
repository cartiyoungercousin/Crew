import { Box3, Mesh, Vector3, type Material, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { validateCharacterDef } from '@shared/character';
import { BUDDY_IDS, BUDDY_SCALE, buddyDefinitions, rawBuddyDefinition } from '@shared/buddies';
import { AnimationPlayer } from '../animationPlayer';
import { procClip } from '../catalogAll';
import { measureTargetRig } from '../retarget';
import { measureRig } from '../rigMetrics';
import { POSE_BONES } from '../pose';
import { STANDARD_CHARACTER_HEIGHT } from '../scale';
import { DEFAULT_ANIMATIONS } from '../defaults';
import { BUDDY_SEAT_BOOST, BuddyRig } from './BuddyRig';
import { BUDDY_CLIP_IDS } from './buddyClips';
import { BUDDY_PALETTES, BUDDY_SPECIES, BUDDY_TEMPERAMENT, buddySpeciesOf } from './buddyLooks';

const OFFICE_SCALE = STANDARD_CHARACTER_HEIGHT * BUDDY_SCALE;

const THEMED = ['maple', 'flurry', 'puddle', 'smudge', 'posy'] as const;

interface Insides {
  tails: { pivot: Object3D }[];
  swells: { node: Object3D }[];
  nose: Object3D | null;
  ears: { pivot: Object3D }[];
  floaters: { node: Object3D }[];
  headPivot: Object3D;
}
const insides = (rig: BuddyRig): Insides => rig as unknown as Insides;

// every rotation and scale the rig's own motion writes, as one string.
function motionState(rig: BuddyRig): string {
  const r = insides(rig);
  const nodes = [
    r.headPivot,
    ...r.tails.map((t) => t.pivot),
    ...r.swells.map((s) => s.node),
    ...r.ears.map((e) => e.pivot),
    ...r.floaters.map((f) => f.node),
    ...(r.nose ? [r.nose] : []),
  ];
  return nodes
    .map((n) => [n.rotation.x, n.rotation.y, n.rotation.z, n.scale.x, n.scale.y, n.scale.z].map((v) => v.toFixed(6)).join(','))
    .join('|');
}

/** Everything drawn: a summary that two identical builds share */
function signature(rig: BuddyRig): string {
  const parts: string[] = [];
  rig.root.updateMatrixWorld(true);
  rig.root.traverse((o: Object3D) => {
    const m = o as Mesh;
    const p = o.getWorldPosition(new Vector3());
    parts.push(
      `${o.name}|${m.isMesh ? (m.geometry.getAttribute('position')?.count ?? 0) : '-'}|${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`,
    );
  });
  return parts.join('\n');
}

describe('BuddyRig (the code-built buddies)', () => {
  for (const species of BUDDY_SPECIES) {
    describe(species, () => {
      it('has every humanoid bone the clips use, named like VRM bones, with identity rest rotations', () => {
        const rig = new BuddyRig({ species, scale: OFFICE_SCALE });
        for (const bone of POSE_BONES) {
          const b = rig.getBone(bone);
          expect(b, bone).not.toBeNull();
          expect(b!.name).toBe(bone);
          expect(b!.quaternion.equals(b!.quaternion.clone().identity()), bone).toBe(true);
        }
        expect(rig.flipXZ).toBe(false);
        expect(rig.boneRoot).toBe(rig.root);
        // the retargeter reads the rest skeleton straight off the bones: a T-pose facing +Z, left =
        // +X
        const target = measureTargetRig((n) => rig.getBone(n as never), rig.scale, {
          stopAt: rig.boneRoot,
        });
        expect(target.pos.leftHand.x).toBeGreaterThan(target.pos.leftUpperArm.x);
        expect(target.pos.rightHand.x).toBeLessThan(target.pos.rightUpperArm.x);
        expect(target.pos.head.y).toBeGreaterThan(target.pos.chest.y);
        expect(target.pos.leftFoot.y).toBeLessThan(target.pos.hips.y);
        rig.dispose();
      });

      it('builds the same buddy every time', () => {
        const a = new BuddyRig({ species, scale: OFFICE_SCALE });
        const b = new BuddyRig({ species, scale: OFFICE_SCALE });
        expect(signature(a)).toBe(signature(b));
        expect(a.height).toBe(b.height);
        expect(a.metrics).toEqual(b.metrics);
        a.dispose();
        b.dispose();
      });

      it('stands on the floor, about two thirds of a person tall, with a big head', () => {
        const rig = new BuddyRig({ species, scale: OFFICE_SCALE });
        rig.root.updateMatrixWorld(true);
        const box = new Box3();
        rig.root.traverse((o) => {
          const m = o as Mesh;
          if (m.isMesh && !m.userData.isOutline) box.expandByObject(m, false);
        });
        expect(box.min.y).toBeGreaterThan(-0.03);
        expect(box.min.y).toBeLessThan(0.02);
        expect(box.max.y).toBeCloseTo(rig.height, 3);
        expect(rig.height / STANDARD_CHARACTER_HEIGHT).toBeGreaterThan(0.6);
        expect(rig.height / STANDARD_CHARACTER_HEIGHT).toBeLessThan(0.82);
        const head = rig.getBone('head')!.getWorldPosition(new Vector3());
        expect((rig.height - head.y) / rig.height).toBeGreaterThan(0.4);
        rig.dispose();
      });

      it('keeps the mittens on the forearms: the wrist joint is inside the hand', () => {
        const rig = new BuddyRig({ species });
        rig.root.updateMatrixWorld(true);
        for (const side of ['left', 'right'] as const) {
          const wrist = rig.getBone(`${side}Hand`)!;
          const at = wrist.getWorldPosition(new Vector3());
          const mitten = wrist.children.find((c) => (c as Mesh).isMesh) as Mesh;
          expect(new Box3().setFromObject(mitten).distanceToPoint(at)).toBeLessThan(0.02);
        }
        rig.dispose();
      });

      it('sits up on a raised chair: the seat goes up, the hips rise, the seat stays under the body', () => {
        const rig = new BuddyRig({ species, scale: OFFICE_SCALE });
        const m = measureRig(rig);
        expect(m).toBe(rig.metrics);
        expect(m.sitDrop).toBeLessThan(0); // negative: seated hips are higher than standing ones
        const seatedHips = m.hipsY - m.sitDrop;
        expect(seatedHips - m.hipsY).toBeCloseTo(
          BUDDY_SEAT_BOOST * rig.height - 0.08 * rig.scale * (1 - Math.cos(1.5)),
          5,
        );
        expect(m.seatY).toBeLessThan(seatedHips);
        expect(m.seatY).toBeGreaterThan(0.3); // a chair, not the floor
        rig.dispose();
      });

      it('plays the shared clips, its walk and every buddy move without a bad number', () => {
        const rig = new BuddyRig({ species, scale: OFFICE_SCALE });
        const player = new AnimationPlayer(rig, () => 0.5);
        player.params.sitDrop = rig.metrics.sitDrop;
        const refs = [
          ...BUDDY_CLIP_IDS.map((id) => `proc:${id}`),
          ...DEFAULT_ANIMATIONS.type.map((c) => c.ref),
          ...DEFAULT_ANIMATIONS.think.map((c) => c.ref),
          ...DEFAULT_ANIMATIONS.celebrate.filter((c) => c.ref.startsWith('proc:')).map((c) => c.ref),
        ];
        for (const seated of [false, true]) {
          player.params.seated = seated;
          for (const ref of refs) {
            player.play(ref, 0, 0);
            for (let i = 0; i < 12; i++) {
              player.params.walkPhase += 0.3;
              player.update(1 / 30);
              rig.update(1 / 30);
            }
          }
        }
        rig.root.updateMatrixWorld(true);
        const box = new Box3().setFromObject(rig.root);
        expect(Number.isFinite(box.max.y) && Number.isFinite(box.min.y)).toBe(true);
        rig.dispose();
      });

      it('wears its moods: happy closes the eyes into arcs, surprise opens the mouth, sadness frowns', () => {
        const rig = new BuddyRig({ species });
        const visible = (name: 'arc' | 'ball' | 'open' | 'frown' | 'smile'): boolean => {
          const r = rig as unknown as {
            eyes: { arc: Mesh; ball: Mesh }[];
            mouthOpen: Mesh;
            mouthFrown: Mesh;
            mouthSmile: Mesh;
          };
          if (name === 'arc') return r.eyes.every((e) => e.arc.visible);
          if (name === 'ball') return r.eyes.every((e) => e.ball.visible);
          if (name === 'open') return r.mouthOpen.visible;
          if (name === 'frown') return r.mouthFrown.visible;
          return r.mouthSmile.visible;
        };
        const settle = (): void => {
          for (let i = 0; i < 60; i++) rig.update(1 / 30);
        };
        rig.setFace({ relaxed: 0.3 });
        settle();
        expect(visible('ball')).toBe(true);
        expect(visible('smile')).toBe(true);
        rig.setFace({ happy: 1 });
        settle();
        expect(visible('arc')).toBe(true);
        expect(visible('ball')).toBe(false);
        rig.setFace({ surprised: 0.9 });
        settle();
        expect(visible('open')).toBe(true);
        rig.setFace({ sad: 1 });
        settle();
        expect(visible('frown')).toBe(true);
        expect(visible('smile')).toBe(false);
        rig.setFace({ relaxed: 0.3 });
        rig.setMouth(0.8);
        settle();
        expect(visible('open')).toBe(true);
        rig.dispose();
      });

      it('blinks, looks, hovers and freezes its springs without throwing', () => {
        const rig = new BuddyRig({ species });
        expect(() => {
          rig.setBlink(1);
          rig.update(1 / 60);
          rig.setBlink(0);
          rig.lookAt(new Vector3(1, 1, 3));
          rig.update(1 / 60);
          rig.lookAt(null);
          rig.setHover(1);
          rig.setHover(0.5);
          rig.setHover(0);
          rig.setSpringsActive(false);
          rig.update(1 / 60);
          rig.update(0);
        }).not.toThrow();
        rig.dispose();
      });

      it('moves on its own only while its springs are on (desk mode and the low-power paths freeze it)', () => {
        const rig = new BuddyRig({ species, scale: OFFICE_SCALE });
        rig.setFace({ happy: 0.4 });
        for (let i = 0; i < 20; i++) rig.update(1 / 30);
        const live = motionState(rig);
        for (let i = 0; i < 7; i++) rig.update(1 / 30);
        expect(motionState(rig)).not.toBe(live);
        rig.setSpringsActive(false);
        const frozen = motionState(rig);
        for (let i = 0; i < 30; i++) rig.update(1 / 30);
        expect(motionState(rig)).toBe(frozen);
        rig.dispose();
      });

      it('frees every geometry and material it made, outline hulls included', () => {
        const rig = new BuddyRig({ species });
        const geometries = new Set<{ dispose(): void }>();
        const materials = new Set<Material>();
        rig.root.traverse((o) => {
          const m = o as Mesh;
          if (!m.isMesh) return;
          geometries.add(m.geometry);
          if (!m.userData.isOutline) materials.add(m.material as Material);
        });
        const spies = [...geometries, ...materials].map((x) => vi.spyOn(x, 'dispose'));
        const parent = rig.root.parent;
        rig.dispose();
        for (const spy of spies) expect(spy).toHaveBeenCalled();
        expect(rig.root.parent).toBe(parent ?? null);
      });
    });
  }

  it('a silhouette each: the top of the head, seen from the front, differs between every pair of them', () => {
    // the head-top profile
    const BINS = 24;
    const HALF = 0.36;
    const profiles = BUDDY_SPECIES.map((species) => {
      const rig = new BuddyRig({ species });
      rig.root.updateMatrixWorld(true);
      const top = new Array<number>(BINS).fill(-Infinity);
      const v = new Vector3();
      rig.root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh || m.userData.isOutline) return;
        const pos = m.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
          const bin = Math.floor(((v.x + HALF) / (2 * HALF)) * BINS);
          if (bin >= 0 && bin < BINS) top[bin] = Math.max(top[bin]!, v.y);
        }
      });
      rig.dispose();
      const peak = Math.max(...top.filter(Number.isFinite));
      const floor = peak - 0.5;
      return { species, top: top.map((y) => Math.max(floor, Number.isFinite(y) ? y : floor) - peak) };
    });
    for (let i = 0; i < profiles.length; i++)
      for (let j = i + 1; j < profiles.length; j++) {
        const a = profiles[i]!;
        const b = profiles[j]!;
        const diff = a.top.reduce((s, y, k) => s + Math.abs(y - b.top[k]!), 0) / BINS;
        expect(diff, `${a.species}/${b.species}`).toBeGreaterThan(0.03);
      }
  });

  it('every themed buddy wears its own prop, built into its body', () => {
    const props: Record<(typeof THEMED)[number], string> = {
      maple: 'maple:scarf',
      flurry: 'flurry:beanie',
      puddle: 'puddle:cap',
      smudge: 'smudge:headphones',
      posy: 'posy:crown',
    };
    for (const species of THEMED) {
      expect(BUDDY_PALETTES[species].prop, species).toBeDefined();
      const rig = new BuddyRig({ species });
      const prop = rig.root.getObjectByName(props[species]) as Mesh | undefined;
      expect(prop?.isMesh, species).toBe(true);
      rig.dispose();
    }
  });

  it('each themed buddy has a living quirk of its own: a tail that sways, a throat that puffs, a nose that sniffs, a groove', () => {
    const run = (rig: BuddyRig, seconds: number, read: () => number): number[] => {
      const seen: number[] = [];
      for (let i = 0; i < seconds * 30; i++) {
        rig.update(1 / 30);
        seen.push(read());
      }
      return seen;
    };
    const spread = (xs: number[]): number => Math.max(...xs) - Math.min(...xs);
    for (const species of BUDDY_SPECIES) {
      const t = BUDDY_TEMPERAMENT[species];
      const rig = new BuddyRig({ species, scale: OFFICE_SCALE });
      const r = insides(rig);
      if (t.swish > 0) {
        expect(r.tails.length, species).toBeGreaterThan(0);
        expect(spread(run(rig, 3, () => r.tails[0]!.pivot.rotation.z)), species).toBeGreaterThan(t.swish);
      }
      if (t.puff > 0) {
        expect(r.swells.length, species).toBeGreaterThan(0);
        expect(spread(run(rig, 4, () => r.swells[0]!.node.scale.x)), species).toBeGreaterThan(0.05);
      }
      if (t.sniff > 0) {
        expect(r.nose, species).not.toBeNull();
        expect(spread(run(rig, 20, () => r.nose!.scale.x)), species).toBeGreaterThan(0.05);
      } else {
        expect(r.nose, species).toBeNull();
      }
      if (t.groove > 0) {
        expect(spread(run(rig, 2, () => r.headPivot.rotation.x)), species).toBeGreaterThan(t.groove * 0.8);
      } else {
        expect(spread(run(rig, 2, () => r.headPivot.rotation.x)), species).toBe(0);
      }
      rig.dispose();
    }
    // the five themed ones each have at least one of them
    for (const species of THEMED) {
      const t = BUDDY_TEMPERAMENT[species];
      expect(t.swish + t.puff + t.sniff + t.groove, species).toBeGreaterThan(0);
    }
  });

  it('a happy buddy wags faster, a sad one lets its tail droop', () => {
    const species = 'maple';
    const tailAt = (face: Parameters<BuddyRig['setFace']>[0]): { lift: number; swings: number } => {
      const rig = new BuddyRig({ species, scale: OFFICE_SCALE });
      rig.setFace(face);
      for (let i = 0; i < 60; i++) rig.update(1 / 30);
      const pivot = insides(rig).tails[0]!.pivot;
      let swings = 0;
      let last = pivot.rotation.z;
      let lift = 0;
      for (let i = 0; i < 120; i++) {
        rig.update(1 / 30);
        const z = pivot.rotation.z;
        if (Math.sign(z) !== Math.sign(last)) swings++;
        last = z;
        lift += pivot.rotation.x / 120;
      }
      rig.dispose();
      return { lift, swings };
    };
    const calm = tailAt({ relaxed: 0.3 });
    const happy = tailAt({ happy: 1 });
    const sad = tailAt({ sad: 1 });
    expect(happy.swings).toBeGreaterThan(calm.swings);
    expect(sad.lift).toBeGreaterThan(calm.lift); // rotation.x toward 0: less tipped up, a droop
  });
});

describe('the buddies in the roster', () => {
  it('every definition validates as a "proc" buddy, out of the random pool, in the Buddies group', () => {
    const defs = buddyDefinitions();
    expect(defs.map((d) => d.id)).toEqual([...BUDDY_IDS]);
    for (const id of BUDDY_IDS) {
      const result = validateCharacterDef(rawBuddyDefinition(id), id);
      expect(result.ok, id).toBe(true);
      if (!result.ok) continue;
      expect(result.warnings, id).toEqual([]);
      const def = result.def;
      expect(def.kind).toBe('proc');
      expect(def.rig).toBe('buddy');
      expect(def.group).toBe('buddies');
      expect(def.inRandomPool).toBe(false);
      expect(buddySpeciesOf(def.model)).toBe(id);
    }
  });

  it('every buddy in the roster has a body, and every body is in the roster', () => {
    expect([...BUDDY_SPECIES]).toEqual([...BUDDY_IDS]);
    expect(buddyDefinitions()).toHaveLength(8);
  });

  it('each themed buddy walks its own way, and none of them shares a signature', () => {
    const walkOf = (id: string): string => buddyDefinitions().find((d) => d.id === id)!.animations.walk![0]!.ref;
    const walks = THEMED.map(walkOf);
    expect(new Set(walks).size).toBe(THEMED.length);
    expect(walks).not.toContain(walkOf('toffee'));
    const sigs = buddyDefinitions().flatMap((d) => d.signatures.map((s) => s.ref));
    expect(new Set(sigs).size).toBe(sigs.length);
    for (const def of buddyDefinitions()) {
      expect(def.tagline.length, def.id).toBeGreaterThan(10);
      expect(def.tagline.length, def.id).toBeLessThanOrEqual(60);
      expect(def.signatures.some((s) => s.states.includes('celebrate')), def.id).toBe(true);
    }
  });

  it('carries the hire/fire box in its mittens, like the first buddies (the moments read the handoff style)', () => {
    for (const def of buddyDefinitions()) {
      expect(def.handoff.style, def.id).toBe('hands');
      if ((THEMED as readonly string[]).includes(def.id)) expect(def.handoff.hand, def.id).toBe('both');
      const rig = new BuddyRig({ species: buddySpeciesOf(def.model)!, scale: OFFICE_SCALE });
      rig.root.updateMatrixWorld(true);
      const l = rig.getBone('leftHand')!.getWorldPosition(new Vector3());
      const r = rig.getBone('rightHand')!.getWorldPosition(new Vector3());
      expect(l.x, def.id).toBeCloseTo(-r.x, 5);
      expect(rig.animal, def.id).toBeFalsy();
      rig.dispose();
    }
  });

  it('borrows no name from a known character or mascot', () => {
    const famous =
      /pikachu|kitty|pooh|winnie|kermit|keroppi|pepe|\btux\b|pingu|pinga|\bduo\b|miffy|melody|cinnamoroll|totoro|rocket|\btails\b|sonic|bugs|thumper|judy|rascal|mario|\btoad\b|paddington|snoopy|stitch|kirby|hedwig|piplup|bulbasaur|eevee|jigglypuff/i;
    for (const def of buddyDefinitions()) {
      expect(`${def.id} ${def.name} ${def.tagline} ${def.bio}`, def.id).not.toMatch(famous);
    }
  });

  it('every animation and signature ref resolves to a registered clip', () => {
    for (const def of buddyDefinitions()) {
      const refs = [
        ...Object.values(def.animations).flatMap((pool) => pool.map((c) => c.ref)),
        ...def.signatures.map((s) => s.ref),
      ];
      for (const ref of refs) {
        if (ref.startsWith('proc:')) expect(procClip(ref.slice(5)), `${def.id}: ${ref}`).toBeDefined();
      }
      expect(def.signatures.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('names nothing from the engines they nod to, anywhere a person reads', () => {
    const banned =
      /claude|anthropic|openai|chatgpt|\bgpt\b|codex|gemini|google|deepmind|bard|copilot|microsoft/i;
    for (const def of buddyDefinitions()) {
      const text = [
        def.id,
        def.name,
        def.tagline,
        def.bio,
        def.model,
        ...def.signatures.map((s) => `${s.id} ${s.label} ${s.ref}`),
      ].join(' ');
      expect(text, def.id).not.toMatch(banned);
    }
  });

  it('rejects a buddy body on a model file and a model file on a buddy', () => {
    const base = rawBuddyDefinition('toffee');
    expect(validateCharacterDef({ ...base, model: 'toffee.vrm' }, 'toffee').ok).toBe(false);
    expect(validateCharacterDef({ ...base, kind: 'glb' }, 'toffee').ok).toBe(false);
    expect(validateCharacterDef({ ...base, rig: 'universal' }, 'toffee').ok).toBe(false);
    expect(
      validateCharacterDef({ ...base, kind: 'vrm', rig: 'vrm', model: 'x.vrm' }, 'toffee').ok,
    ).toBe(true);
  });
});
