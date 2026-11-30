// One vignette actor in the 3D world

import {
  AnimationMixer,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
  type AnimationAction,
} from 'three';
import type { ActorState } from './vignettes/engine';
import type { ModelInstance } from './models';
import type { LightDef } from './vignettes/types';

const RAD = Math.PI / 180;
const bulb = new SphereGeometry(1, 8, 6);
const bulbMaterials = new Map<string, MeshBasicMaterial>();

function bulbMaterial(color: string): MeshBasicMaterial {
  let m = bulbMaterials.get(color);
  if (!m) {
    m = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(1.6) });
    m.toneMapped = false;
    bulbMaterials.set(color, m);
  }
  return m;
}

export class ActorRig {
  readonly group = new Group();
  private mixer: AnimationMixer | null = null;
  private readonly actions = new Map<string, AnimationAction>();
  private readonly lights: { mesh: Mesh; blink: number; always: boolean }[] = [];
  private lastX = Number.NaN;
  private lastZ = Number.NaN;
  // A walk or run clip is driven by the distance travelled, not by the clock: seconds of the clip
  // at rate 1
  private syncClip: string | null = null;
  private syncAt = -1;
  private syncTime = 0;

  constructor(
    readonly model: ModelInstance,
    lights: readonly LightDef[] = [],
  ) {
    this.group.add(model.root);
    this.group.rotation.order = 'YXZ';
    for (const def of lights) {
      const mesh = new Mesh(bulb, bulbMaterial(def.color));
      mesh.scale.setScalar(def.size ?? 0.09);
      mesh.position.set(...def.at);
      mesh.visible = false;
      mesh.userData.noAO = true;
      model.root.add(mesh);
      this.lights.push({ mesh, blink: def.blink ?? 0, always: def.always === true });
    }
    if (model.clips.size > 0) this.mixer = new AnimationMixer(model.root);
  }

  pose(
    x: number,
    y: number,
    z: number,
    yawDeg: number,
    pitchDeg: number,
    rollDeg: number,
    scale: number,
    state: ActorState,
    t: number,
    night: number,
    fade: number,
  ): void {
    const g = this.group;
    g.position.set(x, y, z);
    g.rotation.set(-pitchDeg * RAD, yawDeg * RAD, rollDeg * RAD);
    const k = fade * fade * (3 - 2 * fade);
    g.scale.setScalar(Math.max(0.0001, scale * k));
    g.visible = k > 0.002 && scale > 0;
    if (scale <= 0) {
      // deep inside a portal (the engine passes no scale)
      this.lastX = x;
      this.lastZ = z;
      for (const light of this.lights) light.mesh.visible = false;
      return;
    }
    for (const [name, shown] of state.nodes) {
      const node = this.model.nodes.get(name);
      if (node) node.visible = shown;
    }
    // the distance travelled since the last frame (a jump, like a vignette starting, does not
    // count)
    const travel = Number.isNaN(this.lastX)
      ? 0
      : Math.min(Math.hypot(x - this.lastX, z - this.lastZ), 2);
    if (state.clip) {
      const stride = state.clipLoop ? this.model.strides.get(state.clip) : undefined;
      let local: number;
      if (stride) {
        if (this.syncClip !== state.clip || this.syncAt !== state.clipAt) {
          this.syncClip = state.clip;
          this.syncAt = state.clipAt;
          this.syncTime = 0;
        }
        this.syncTime += travel / Math.max(1e-4, scale) / stride;
        local = this.syncTime;
      } else {
        local = Math.max(0, t - state.clipAt) * state.clipSpeed;
      }
      const proc = this.model.procClips[state.clip];
      if (proc) proc(local);
      else this.playClip(state.clip, local, state.clipLoop);
    }
    // wheels turn with the distance travelled
    if (travel > 0 && this.model.wheels.length > 0) {
      const angle =
        (travel / Math.max(1e-4, scale * this.model.wheelRadius)) * this.model.wheelSign;
      for (const w of this.model.wheels) w.rotation.x += angle;
    }
    this.lastX = x;
    this.lastZ = z;
    for (const light of this.lights) {
      const dark = night > 0.15 || light.always;
      const on = dark && (light.blink <= 0 || Math.sin((t / light.blink) * Math.PI * 2) > -0.2);
      light.mesh.visible = on;
    }
  }

  private playClip(name: string, local: number, loop: boolean): void {
    if (!this.mixer) return;
    let action = this.actions.get(name);
    if (!action) {
      const clip = this.model.clips.get(name);
      if (!clip) return;
      action = this.mixer.clipAction(clip);
      action.play();
      action.paused = true;
      this.actions.set(name, action);
    }
    const duration = action.getClip().duration || 1;
    action.time = loop ? local % duration : Math.min(local, duration);
    this.mixer.update(0);
  }

  dispose(): void {
    this.mixer?.stopAllAction();
    this.group.removeFromParent();
    // a built-in model owns its geometry (a glTF's is shared by every copy): free it with the run
    this.model.root.traverse((o) => {
      if (o.userData.ownGeometry === true) (o as Mesh).geometry.dispose();
    });
  }
}
