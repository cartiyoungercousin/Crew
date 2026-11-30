import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { AnimationPlayer } from './animationPlayer';
import type { CharacterAnimator } from './animator';
import { accessoryFrame, measureHead, rigBounds } from './accessories';
import { measureRig } from './rigMetrics';
import { applyVariantTints } from './variantTint';
import type { CharacterRegistry } from './registry';

export interface SheetOptions {
  // Yaw of the character in degrees (0 = facing the camera), one still per angle.
  yaws?: readonly number[];
  // Colour variant (0 = the canonical look).
  variant?: number;
  width?: number;
  /** Developer probe: a regular expression of mesh names to hide (to see which mesh makes a shape) */
  hideMeshes?: string;
  noPalette?: boolean;
  framing?: 'full' | 'head';
}

const _head = new Vector3();

/** id -> one PNG data URL per yaw, in the order asked for; null where the character cannot load */
export async function renderSheet(
  registry: CharacterRegistry,
  ids: readonly string[],
  options: SheetOptions = {},
): Promise<Record<string, (string | null)[]>> {
  const yaws = options.yaws ?? [0, 35];
  const width = options.width ?? 360;
  const height = Math.round((width * 4) / 3);
  const gl = new WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  gl.setPixelRatio(1);
  gl.setSize(width, height, false);
  gl.setClearColor(0x000000, 0);
  const out: Record<string, (string | null)[]> = {};
  try {
    await registry.loadRoster?.();
    for (const id of ids) {
      const loaded = await registry.loadRig(id, {
        maxTextureSize: 1024,
        detailTextureSize: 1024,
        ...(options.variant ? { variant: options.variant } : {}),
      });
      if (!loaded) {
        out[id] = yaws.map(() => null);
        continue;
      }
      const rig = loaded.rig;
      if (options.noPalette) applyVariantTints(rig.root, null);
      if (options.hideMeshes) {
        const hide = new RegExp(options.hideMeshes, 'i');
        rig.root.traverse((o) => {
          if (hide.test(o.name)) o.visible = false;
        });
      }
      try {
        const scene = new Scene();
        scene.add(new HemisphereLight(0xfff4e0, 0x8a7a6a, 1.25), new AmbientLight(0xffffff, 0.45));
        const sun = new DirectionalLight(0xffffff, 1.35);
        sun.position.set(3, 5, 4);
        scene.add(sun, rig.root);
        const player: CharacterAnimator = rig.createAnimator?.() ?? new AnimationPlayer(rig);
        player.params.sitDrop = measureRig(rig).sitDrop;
        player.params.seated = false;
        const clips = !rig.createAnimator ? registry.clips.forRig(rig) : null;
        player.setClipResolver(clips ? (name) => clips.clip(name) : null);
        player.play(rig.createAnimator ? 'clip:Idle' : 'clip:Idle_Loop', 0, 0);
        for (let i = 0; i < 30; i++) {
          player.update(1 / 30);
          rig.update(1 / 30);
        }
        const bounds = rig.animal ? rigBounds(rig, { settle: false }) : null;
        const h = bounds ? bounds.maxY - bounds.minY : rig.height;
        const camera = new PerspectiveCamera(26, width / height, 0.05, 40);
        const fit = rig.animal ? 1.15 : 1.25;
        const dist = Math.max(
          (h * fit) / (2 * Math.tan((26 / 2) * (Math.PI / 180))),
          (h * 1.4) / 0.9,
        );
        const mid = bounds ? (bounds.minY + bounds.maxY) / 2 : h * 0.5;
        camera.position.set(0, mid + h * 0.12, dist);
        camera.lookAt(0, mid, 0);
        out[id] = [];
        // a close-up: the head with what it wears (a person: from the neck up; an animal: head and
        // collar)
        const hm = options.framing === 'head' ? measureHead(rig, { settle: false }) : null;
        const frame = accessoryFrame(rig).frame;
        for (const yaw of yaws) {
          rig.root.rotation.y = (yaw * Math.PI) / 180;
          rig.root.updateMatrixWorld(true);
          if (hm) {
            const low = rig.animal ? Math.min(hm.neck.y, hm.bottom) : hm.jointY;
            const cy = (hm.top + low) / 2;
            const span = Math.max(0.1, (hm.top - low) * (rig.animal ? 1.9 : 2.5));
            const near = span / (2 * Math.tan((26 / 2) * (Math.PI / 180)));
            frame.localToWorld(_head.set(0, cy, hm.centerZ));
            camera.position.set(_head.x, _head.y, _head.z + near);
            camera.lookAt(_head.x, _head.y, _head.z);
          }
          gl.render(scene, camera);
          out[id]!.push(gl.domElement.toDataURL('image/png'));
        }
      } finally {
        rig.dispose();
      }
    }
  } finally {
    gl.dispose();
  }
  return out;
}
