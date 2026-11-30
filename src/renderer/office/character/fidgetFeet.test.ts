import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Vector3 } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { afterAll, describe, expect, it } from 'vitest';
import { validateCharacterDef, type CharacterDef } from '@shared/character';
import { AnimationPlayer } from './animationPlayer';
import { ClipLibrary } from './clipLibrary';
import { GlbHumanRig, parseGlb } from './GlbHumanRig';
import { mulberry32 } from './fidget';
import { measureRig } from './rigMetrics';

const root = resolve(import.meta.dirname, '../../../../assets');

async function loadAnim(id: string): Promise<GLTF | null> {
  const buf = readFileSync(join(root, 'animations', `${id.split('/').pop()}.glb`));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return new GLTFLoader().parseAsync(ab, '');
}

const library = new ClipLibrary({ loadGltf: loadAnim });

function defOf(id: string): CharacterDef {
  const json: unknown = JSON.parse(
    readFileSync(join(root, 'characters', id, `${id}.char.json`), 'utf8'),
  );
  const checked = validateCharacterDef(json, id);
  if (!checked.ok) throw new Error(checked.errors.join('; '));
  return checked.def;
}

async function personRig(id: string): Promise<GlbHumanRig> {
  const buf = readFileSync(join(root, 'characters', id, `${id}.glb`));
  const gltf = await parseGlb(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
  );
  return new GlbHumanRig(gltf, { def: defOf(id) });
}

interface Feet {
  left: Vector3[];
  right: Vector3[];
}

async function sampleFeet(
  id: string,
  clip: string,
  seconds: number,
  weight: number,
  seated: boolean,
): Promise<{ feet: Feet; events: string[] }> {
  // a fresh rig for every run: the player keeps the hips it found at construction as the rest
  // position
  const rig = await personRig(id);
  const clips = library.forRig(rig);
  const player = new AnimationPlayer(rig, mulberry32(5));
  player.setClipResolver((name) => clips.clip(name));
  player.params.sitDrop = measureRig(rig).sitDrop;
  player.params.seated = seated;
  player.layers.seat.weight = seated ? 1 : 0;
  player.fidgetScheduler.keepLog = true;
  player.play(`clip:${clip}`, 0, 0);
  const feet: Feet = { left: [], right: [] };
  const left = rig.getBone('leftFoot')!;
  const right = rig.getBone('rightFoot')!;
  const dt = 1 / 30;
  for (let i = 0; i < seconds / dt; i++) {
    player.layers.fidget = weight;
    player.update(dt);
    rig.update(dt);
    rig.root.updateMatrixWorld(true);
    feet.left.push(left.getWorldPosition(new Vector3()));
    feet.right.push(right.getWorldPosition(new Vector3()));
  }
  rig.dispose();
  return { feet, events: player.fidgetScheduler.log.map((e) => e.kind) };
}

function worst(a: Vector3[], b: Vector3[]): { horizontal: number; vertical: number } {
  let horizontal = 0;
  let vertical = 0;
  for (let i = 0; i < a.length; i++) {
    horizontal = Math.max(horizontal, Math.hypot(a[i]!.x - b[i]!.x, a[i]!.z - b[i]!.z));
    vertical = Math.max(vertical, Math.abs(a[i]!.y - b[i]!.y));
  }
  return { horizontal, vertical };
}

export const FOOT_SLIDE_LIMIT = { horizontal: 0.002, vertical: 0.008 };

// CREW_FIDGET_REPORT=<file> writes the measured numbers (the test reporter hides console output).
const report: string[] = [];
afterAll(() => {
  const file = process.env.CREW_FIDGET_REPORT;
  if (file) writeFileSync(file, report.join('\n'));
});

describe('the fidget layer keeps the feet where the clip put them', () => {
  for (const id of ['theo', 'maya']) {
    it(`${id}: standing idle for 90 s, weight shifts included`, async () => {
      await library.load();
      const off = await sampleFeet(id, 'Idle_Loop', 90, 0, false);
      const on = await sampleFeet(id, 'Idle_Loop', 90, 1, false);
      // the layer really did something: weight shifts happened and the character differs from the
      // unfidgeted one
      expect(on.events.filter((e) => e === 'weightShift').length).toBeGreaterThanOrEqual(4);
      for (const side of ['left', 'right'] as const) {
        const d = worst(on.feet[side], off.feet[side]);
        report.push(
          `${id} standing ${side}: ${(d.horizontal * 1000).toFixed(2)} mm sideways, ${(d.vertical * 1000).toFixed(2)} mm up or down`,
        );
        expect(d.horizontal, `${id} ${side} foot slides`).toBeLessThanOrEqual(
          FOOT_SLIDE_LIMIT.horizontal,
        );
        expect(d.vertical, `${id} ${side} foot lifts or sinks`).toBeLessThanOrEqual(
          FOOT_SLIDE_LIMIT.vertical,
        );
      }
    });
  }

  it('seated: a settle in the chair does not move the feet at all', async () => {
    await library.load();
    const off = await sampleFeet('theo', 'Sitting_Idle_Loop', 60, 0, true);
    const on = await sampleFeet('theo', 'Sitting_Idle_Loop', 60, 1, true);
    expect(on.events.filter((e) => e === 'postureShift').length).toBeGreaterThanOrEqual(2);
    for (const side of ['left', 'right'] as const) {
      const d = worst(on.feet[side], off.feet[side]);
      report.push(
        `theo seated ${side}: ${(d.horizontal * 1000).toFixed(3)} mm sideways, ${(d.vertical * 1000).toFixed(3)} mm up or down`,
      );
      expect(d.horizontal).toBeLessThanOrEqual(0.0005);
      expect(d.vertical).toBeLessThanOrEqual(0.0005);
    }
  });

  it('the layer changes the upper body (it is not a no-op) and stays within a few degrees', async () => {
    await library.load();
    const sample = async (weight: number): Promise<Vector3[]> => {
      const rig = await personRig('theo');
      const head = rig.getBone('head')!;
      const clips = library.forRig(rig);
      const player = new AnimationPlayer(rig, mulberry32(5));
      player.setClipResolver((name) => clips.clip(name));
      player.play('clip:Idle_Loop', 0, 0);
      const out: Vector3[] = [];
      for (let i = 0; i < 30 * 60; i++) {
        player.layers.fidget = weight;
        player.update(1 / 30);
        rig.update(1 / 30);
        rig.root.updateMatrixWorld(true);
        out.push(head.getWorldPosition(new Vector3()));
      }
      rig.dispose();
      return out;
    };
    const off = await sample(0);
    const on = await sample(1);
    const moved = worst(on, off);
    expect(Math.hypot(moved.horizontal, moved.vertical)).toBeGreaterThan(0.004);
    // a few centimetres at the head at the most: a few degrees of lean on a 1.4 high character
    expect(moved.horizontal).toBeLessThan(0.06);
  });
});
