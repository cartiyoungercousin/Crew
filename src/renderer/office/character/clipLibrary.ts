import type { AnimationClip, Object3D } from 'three';
import type { AssetLoader } from '../../shared/assets/AssetLoader';
import type { CharacterRig } from './CharacterRig';
import type { Clip } from './clips';
import {
  bakeClip,
  buildSourceRig,
  measureTargetRig,
  sampleBaked,
  type BakedClip,
  type SourceRig,
  type TargetRig,
} from './retarget';
import type { ClipSource } from './refs';
import type { ClipInfo } from './variants';

export const LIBRARY_IDS: readonly string[] = ['animations/ual1', 'animations/ual2'];

const SEATED_CLIPS: ReadonlySet<string> = new Set(['Sitting_Idle_Loop', 'Sitting_Talking_Loop']);

export const LOCOMOTION_STRIDE: Readonly<Record<string, { stride: number; phasePerUnit: number }>> =
  {
    Walk_Loop: { stride: 1.25, phasePerUnit: 8 },
    Walk_Formal_Loop: { stride: 1.25, phasePerUnit: 8 },
    Walk_Carry_Loop: { stride: 1.25, phasePerUnit: 8 },
    Jog_Fwd_Loop: { stride: 2.0, phasePerUnit: 6 },
    Sprint_Loop: { stride: 2.6, phasePerUnit: 6 },
  };

export function loopDwell(duration: number): number {
  return duration * Math.max(1, Math.ceil(5 / Math.max(0.2, duration)));
}

export function isLoopClip(name: string): boolean {
  return name.endsWith('_Loop');
}

interface Entry {
  clip: AnimationClip;
  source: SourceRig;
}

export class ClipLibrary {
  private readonly entries = new Map<string, Entry>();
  private loading: Promise<void> | null = null;

  constructor(
    private readonly loader: Pick<AssetLoader, 'loadGltf'>,
    private readonly ids: readonly string[] = LIBRARY_IDS,
  ) {}

  load(): Promise<void> {
    this.loading ??= (async () => {
      for (const id of this.ids) {
        const gltf = await this.loader.loadGltf(id);
        if (!gltf) continue;
        const source = buildSourceRig(gltf.scene as Object3D);
        if (!source) {
          console.warn(`[crew] animation library "${id}" has a skeleton we cannot retarget`);
          continue;
        }
        for (const clip of gltf.animations) {
          if (clip.name === 'A_TPose' || this.entries.has(clip.name)) continue;
          this.entries.set(clip.name, { clip, source });
        }
      }
    })().catch((error) => {
      console.warn('[crew] animation library failed to load', error);
    });
    return this.loading;
  }

  get size(): number {
    return this.entries.size;
  }

  names(): string[] {
    return [...this.entries.keys()];
  }

  has(name: string): boolean {
    return this.entries.has(name);
  }

  info(name: string): ClipInfo | null {
    const entry = this.entries.get(name);
    if (!entry) return null;
    const loop = isLoopClip(name);
    const seated = SEATED_CLIPS.has(name);
    return {
      duration: loop ? loopDwell(entry.clip.duration) : entry.clip.duration,
      oneShot: !loop,
      seatedOnly: seated,
      standingOnly: !seated,
    };
  }

  bake(name: string, target: TargetRig): BakedClip | null {
    const entry = this.entries.get(name);
    if (!entry) return null;
    return bakeClip(entry.clip, entry.source, target, isLoopClip(name));
  }

  // This library as seen by one rig.
  forRig(rig: CharacterRig): RigClips {
    return new RigClips(this, rig);
  }
}

export class RigClips implements ClipSource {
  private readonly baked = new Map<string, Clip>();
  private target: TargetRig | null = null;

  constructor(
    private readonly library: ClipLibrary,
    private readonly rig: CharacterRig,
  ) {}

  info(name: string): ClipInfo | null {
    return this.library.info(name);
  }

  /** A playable clip function (baked on first use), or null if the library does not have it */
  clip(name: string): Clip | null {
    const cached = this.baked.get(name);
    if (cached) return cached;
    if (!this.library.has(name)) return null;
    this.target ??= measureTargetRig((bone) => this.rig.getBone(bone as never), this.rig.scale, {
      flipXZ: this.rig.flipXZ,
      stopAt: this.rig.boneRoot ?? null,
    });
    const baked = this.library.bake(name, this.target);
    if (!baked) return null;
    const seated = SEATED_CLIPS.has(name);
    // Centre the hips on the chair / the character's spot so in-place clips do not drift sideways.
    let mx = 0;
    let mz = 0;
    let my = 0;
    for (let f = 0; f < baked.frames; f++) {
      mx += baked.hips[f * 3]!;
      my += baked.hips[f * 3 + 1]!;
      mz += baked.hips[f * 3 + 2]!;
    }
    mx /= baked.frames;
    my /= baked.frames;
    mz /= baked.frames;
    const gait = LOCOMOTION_STRIDE[name];
    const fn: Clip = (pose, t, params) => {
      // Locomotion follows the distance walked; everything else follows time.
      const time = gait ? (params.walkPhase / gait.phasePerUnit / gait.stride) * baked.duration : t;
      sampleBaked(baked, time, pose);
      pose.hips.x -= mx;
      pose.hips.z -= mz;
      // A seated clip sits at the height of THIS rig's chair (the clip's own drop is only its
      // wobble)
      if (seated) pose.hips.y += -params.sitDrop - my;
    };
    this.baked.set(name, fn);
    return fn;
  }
}
