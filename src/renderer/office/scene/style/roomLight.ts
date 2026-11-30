// The room's light and atmosphere in one place (art direction section 3, "Atmosphere")

import { Group, Vector3, type Object3D, type Scene } from 'three';
import type { LightingPreset } from '../../../shared/theme/sceneTokens';
import type { OfficeLayout } from '../deskLayout';
import { GroundLight } from './groundLight';
import {
  commonsPools,
  deskFootprint,
  floorLampPools,
  furnitureFootprints,
  lampPool,
  monitorDeskGlow,
  monitorFloorGlow,
  type DeskPose,
  type Footprint,
  type Pool,
} from './lightPlan';
import type { LightDetail } from './quality';
import { WindowLight } from './windowLight';

export interface LitDesk extends DeskPose {
  chair: Object3D;
}

export interface RoomLightEnv {
  reduced: boolean;
  pxScale: number;
  /** How strongly the lamps burn (0..1): the lamp pools follow it */
  lamp: number;
}

// The warm pool of a lamp at full strength and the cool monitor glow, as the gain of their shaders.
const LAMP_POOL_GAIN = 0.5;
const MONITOR_GAIN = 0.85;

export class RoomLight {
  readonly group = new Group();
  readonly windows = new WindowLight();
  readonly ground = new GroundLight();

  private furniture: Footprint[] = [];
  private floorLamps: Pool[] = [];
  private commons: Pool[] = [];
  private themePools: Pool[] = [];
  // The soft shadows and the lamp pools of what the user put in the room (the shop's decor).
  private decorFootprints: Footprint[] = [];
  private decorPools: Pool[] = [];
  private desks: LitDesk[] = [];
  /** Where each desk's chair is right now (refilled in place every frame: no allocation) */
  private chairPos: { x: number; z: number }[] = [];
  private preset: LightingPreset | null = null;
  private detail: LightDetail = 3;
  private ao = true;
  private level = 1;
  private lastWarm = -1;
  private lastCool = -1;
  private lastShade = -1;
  private readonly scratch = new Vector3();

  constructor(private readonly scene: Scene) {
    this.group.name = 'RoomLight';
    this.group.add(this.windows.group, this.ground.group);
    scene.add(this.group);
  }

  setLayout(layout: OfficeLayout): void {
    this.windows.setWindows(layout.windows);
    this.ground.shade.setRoom(layout.width, layout.depth);
    this.furniture = furnitureFootprints(layout);
    this.floorLamps = floorLampPools(layout);
    this.commons = commonsPools(layout);
    this.rebuild();
  }

  setThemeGlows(
    glows: readonly { x: number; z: number; rx: number; rz: number; strength: number }[],
  ): void {
    this.themePools = glows.map((g) => ({
      x: g.x,
      y: 0.022,
      z: g.z,
      rx: g.rx,
      rz: g.rz,
      yaw: 0,
      strength: g.strength,
    }));
    this.rebuild();
  }

  setDesks(desks: readonly LitDesk[]): void {
    this.desks = desks.map((d) => ({ x: d.x, z: d.z, yaw: d.yaw, chair: d.chair }));
    this.chairPos = this.desks.map(() => ({ x: 0, z: 0 }));
    this.rebuild();
  }

  /** What stands in the room because the user put it there */
  setDecorLight(plan: { footprints: Footprint[]; pools: Pool[] }): void {
    this.decorFootprints = plan.footprints;
    this.decorPools = plan.pools;
    this.rebuild();
  }

  private rebuild(): void {
    this.ground.contact.setFixed([
      ...this.furniture,
      ...this.desks.map(deskFootprint),
      ...this.decorFootprints,
    ]);
    this.ground.warm.set([
      ...this.desks.map(lampPool),
      ...this.floorLamps,
      ...this.commons,
      ...this.decorPools,
      ...this.themePools,
    ]);
    this.ground.cool.set(this.desks.flatMap((d) => [monitorDeskGlow(d), monitorFloorGlow(d)]));
    this.lastWarm = this.lastCool = -1;
  }

  /** How much is drawn (the quality ladder) */
  setDetail(detail: LightDetail, ao: boolean): void {
    if (detail === this.detail && ao === this.ao) return;
    this.detail = detail;
    this.ao = ao;
    this.windows.setDetail(detail);
    if (this.preset) this.ground.contact.setLook(this.preset.atmosphere, ao);
    this.lastWarm = this.lastCool = this.lastShade = -1;
  }

  setLevel(level: number): void {
    if (level === this.level) return;
    this.level = level;
    this.windows.setLevel(level);
    this.lastWarm = this.lastCool = this.lastShade = -1;
  }

  apply(preset: LightingPreset): void {
    if (preset === this.preset) return;
    this.preset = preset;
    this.windows.apply(preset);
    this.ground.contact.setLook(preset.atmosphere, this.ao);
    this.lastWarm = this.lastCool = this.lastShade = -1;
  }

  update(t: number, preset: LightingPreset, env: RoomLightEnv): void {
    this.apply(preset);
    const a = preset.atmosphere;

    // the chairs roll back when their users get up
    for (let i = 0; i < this.desks.length; i++) {
      (this.desks[i] as LitDesk).chair.getWorldPosition(this.scratch);
      const at = this.chairPos[i] as { x: number; z: number };
      at.x = this.scratch.x;
      at.z = this.scratch.z;
    }
    this.ground.contact.setChairs(this.chairPos);

    const shade = this.detail >= 1 ? a.shade * this.level : 0;
    if (shade !== this.lastShade) {
      this.lastShade = shade;
      this.ground.shade.setLook(shade, a.grade.shadow);
    }
    const warm = this.detail >= 2 ? LAMP_POOL_GAIN * env.lamp * this.level : 0;
    if (Math.abs(warm - this.lastWarm) > 0.002) {
      this.lastWarm = warm;
      this.ground.warm.setLook('#FFB466', warm);
    }
    const cool = this.detail >= 2 ? MONITOR_GAIN * a.monitor * this.level : 0;
    if (Math.abs(cool - this.lastCool) > 0.002) {
      this.lastCool = cool;
      this.ground.cool.setLook('#8FC4FF', cool);
    }

    this.windows.update(t, env.reduced, env.pxScale);
  }

  dispose(): void {
    this.windows.dispose();
    this.ground.dispose();
    this.scene.remove(this.group);
  }
}
