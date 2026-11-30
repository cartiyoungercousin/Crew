import { Vector3, type Camera, type Object3D } from 'three';
import { SPRAY_PALETTE, type StencilId } from '@shared/home/botsStencils';
import { castRay, type Hit, type Vec3, type World } from './ballistics';
import type { Effects } from './Effects';
import type { ToySfx } from './toySfx';
import {
  TOY_BY_ID,
  canCarry,
  canUse,
  cycleColor,
  cycleStencil,
  holster,
  initialToys,
  pressNumber,
  reconcile,
  tick,
  use as spendToy,
  type ToyContext,
  type ToyId,
  type ToyState,
} from './toyState';
import { ViewModel } from './ViewModel';

export interface ToyProbe {
  // Where the eyes are and the unit direction they look.
  eye: Vector3;
  dir: Vector3;
  camera: Camera;
  outdoors: boolean;
  /** First person, walking, nothing open over the picture */
  walking: boolean;
  speed: number;
  reduced: boolean;
}

/** What the street does with a toy's effect. Implemented by BotNeighborhood. */
export interface ToyWorld {
  // Everything a ray can hit: bot walls and fences and cars, the user's house, the ground, the
  // residents
  world(): World;
  spray(hit: Hit, stencil: StencilId, color: number, dir?: Vec3): 'painted' | 'blocked' | 'nowall';
  dig(at: Vec3): 'dug' | 'not_a_bot_lawn' | 'enough_holes';
  prank(at: Vec3): void;
}

const _v = new Vector3();

export class ToyKit {
  state: ToyState = initialToys();
  readonly view = new ViewModel(['spray', 'shovel']);
  private pending: { toy: ToyId; at: number } | null = null;
  private clock = 0;
  private last: ToyProbe | null = null;
  note: { text: string; until: number } | null = null;
  readonly uses: Record<ToyId, number> = { spray: 0, shovel: 0 };
  private context: ToyContext = { outdoors: false, walking: false };

  constructor(
    private readonly env: ToyWorld,
    private readonly effects: Effects,
    private readonly sfx: ToySfx,
    private readonly root: Object3D,
  ) {}

  get ctx(): ToyContext {
    return this.context;
  }

  // A key. True when the street toys took it (4 or 5, Q with a toy in hand, C for the can's
  // colour).
  key(k: string, shift: boolean): boolean {
    if (!canCarry(this.context)) return false;
    if (k === '4' || k === '5') {
      const before = this.state.equipped;
      this.state = pressNumber(this.state, k, this.context);
      if (this.state.equipped !== before) {
        this.applyEquipped();
        if (this.state.equipped) this.sfx.play('equip', 0.7);
      }
      return true;
    }
    if (k === 'q' && this.state.equipped) {
      this.state = holster(this.state);
      this.applyEquipped();
      return true;
    }
    if (k === 'c' && this.state.equipped === 'spray') {
      this.state = cycleColor(this.state, shift ? -1 : 1);
      this.view.setSprayColor(SPRAY_PALETTE[this.state.color] as string);
      this.sfx.play('equip', 0.4);
      return true;
    }
    return false;
  }

  /** the mouse wheel turns the can's stencil. True when it was used. */
  wheel(deltaY: number): boolean {
    if (this.state.equipped !== 'spray' || !canCarry(this.context) || deltaY === 0) return false;
    this.state = cycleStencil(this.state, deltaY > 0 ? 1 : -1);
    this.sfx.play('equip', 0.35);
    return true;
  }

  // Set the can's stencil or colour directly (the tray's buttons).
  setStencil(id: StencilId): void {
    this.state = { ...this.state, stencil: id };
  }

  setColor(index: number): void {
    this.state = { ...this.state, color: index };
    this.view.setSprayColor(SPRAY_PALETTE[index] as string);
  }

  pointerDown(): boolean {
    const eq = this.state.equipped;
    if (!eq || !canCarry(this.context)) return false;
    if (!canUse(this.state, this.context)) return true; // busy: the click is still the toy's
    this.state = spendToy(this.state, this.context);
    const def = TOY_BY_ID[eq];
    this.view.trigger(def.cooldown);
    this.pending = { toy: eq, at: this.clock + (this.last?.reduced ? 0.04 : def.windup) };
    return true;
  }

  holsterAll(): void {
    if (this.state.equipped === null) return;
    this.state = holster(this.state);
    this.applyEquipped();
  }

  private applyEquipped(): void {
    this.view.setEquipped(this.state.equipped);
    this.view.setSprayColor(SPRAY_PALETTE[this.state.color] as string);
    this.pending = null;
  }

  update(dt: number, probe: ToyProbe): void {
    this.clock += dt;
    this.last = probe;
    this.state = tick(this.state, this.clock);
    this.context = { outdoors: probe.outdoors, walking: probe.walking };
    const before = this.state.equipped;
    this.state = reconcile(this.state, this.context);
    if (this.state.equipped !== before) this.applyEquipped();
    // a camera draws its children only when it hangs in the scene
    if (probe.camera.parent !== this.root) this.root.add(probe.camera);
    this.view.attach(probe.camera);
    this.view.reduced = probe.reduced;
    this.view.walk = Math.min(1, probe.speed / 4);
    this.view.group.visible = this.state.equipped !== null && probe.walking;
    this.view.update(dt);
    this.effects.reduced = probe.reduced;
    if (this.pending && this.clock >= this.pending.at) {
      const toy = this.pending.toy;
      this.pending = null;
      if (this.state.equipped === toy) this.fire(toy, probe);
    }
    if (this.note && this.clock > this.note.until) this.note = null;
  }

  get ready(): number {
    const eq = this.state.equipped;
    if (!eq) return 1;
    const cd = TOY_BY_ID[eq].cooldown;
    return Math.max(0, Math.min(1, 1 - (this.state.busyUntil - this.clock) / cd));
  }

  private muzzleWorld(probe: ToyProbe, out: Vector3): Vector3 {
    this.view.muzzle(out);
    return probe.camera.localToWorld(out);
  }

  private fire(toy: ToyId, probe: ToyProbe): void {
    this.uses[toy]++;
    if (toy === 'spray') this.spray(probe);
    else this.dig(probe);
  }

  private spray(probe: ToyProbe): void {
    const w = this.env.world();
    const hit = castFrom(probe, 4, w);
    const color = SPRAY_PALETTE[this.state.color] as string;
    this.sfx.play('spray', 0.9);
    const at = this.muzzleWorld(probe, _v).clone();
    if (!hit) {
      this.effects.mist(at.x + probe.dir.x, at.y + probe.dir.y, at.z + probe.dir.z, 0, 0, 0, color);
      // a spray into the air still tells a guard nearby that somebody is at it
      this.env.prank({ x: probe.eye.x, y: probe.eye.y, z: probe.eye.z });
      return;
    }
    const r = this.env.spray(hit, this.state.stencil, this.state.color, {
      x: probe.dir.x,
      y: probe.dir.y,
      z: probe.dir.z,
    });
    this.effects.mist(
      hit.point.x,
      hit.point.y,
      hit.point.z,
      hit.normal.x,
      hit.normal.y,
      hit.normal.z,
      color,
    );
    if (r === 'nowall') this.say('Only the bot houses take paint.');
    this.env.prank(hit.point);
  }

  private dig(probe: ToyProbe): void {
    const w = this.env.world();
    // the lawn in front of the user's feet: the crosshair's ground point when it is near, else a
    // step ahead
    let hit = castFrom(probe, 3.2, { solids: [], groundY: w.groundY });
    if (!hit) {
      const fx = probe.eye.x + probe.dir.x * 1.5;
      const fz = probe.eye.z + probe.dir.z * 1.5;
      hit = {
        t: 1.5,
        point: { x: fx, y: w.groundY, z: fz },
        normal: { x: 0, y: 1, z: 0 },
        kind: 'ground',
      };
    }
    const r = this.env.dig(hit.point);
    const p = hit.point;
    this.sfx.play('dig', 1);
    if (r === 'dug') {
      this.effects.dirt(p.x, p.y + 0.1, p.z, 24);
      this.env.prank(p);
    } else if (r === 'enough_holes') {
      this.effects.dirt(p.x, p.y + 0.05, p.z, 6);
      this.sfx.play('boing', 0.6);
      this.say('That lawn has enough holes.');
    } else {
      this.effects.dirt(p.x, p.y + 0.05, p.z, 5);
      this.say('Dig on a bot lawn: your own stays tidy.');
    }
  }

  private say(text: string): void {
    this.note = { text, until: this.clock + 3.2 };
  }

  dispose(): void {
    this.view.dispose();
  }
}

function castFrom(probe: ToyProbe, far: number, w: World): Hit | null {
  const o = { x: probe.eye.x, y: probe.eye.y, z: probe.eye.z };
  const d = { x: probe.dir.x, y: probe.dir.y, z: probe.dir.z };
  return castRay(o, d, far, w);
}
