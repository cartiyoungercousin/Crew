// what one desk says about its agent's state

import {
  BoxGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  type BufferGeometry,
} from 'three';
import type { VisualState } from '@shared/agent';
import type { OffTrackKind } from '@shared/offTrack';
import { LAMP_COLOR } from '../../shared/theme/sceneTokens';
import { DESK_TOP_Y } from './deskLayout';
import type { DeskInfo } from './DeskInfo';
import type { MonitorScreen } from './furniture';
import { easeToward } from './deskProps';
import { addOutline } from './style/outline';
import { toonMaterial } from './style/toon';
import type { CueMotionLevel } from './StateScreen';
import { cueFor, lampLevel, propAmount, type DeskCue, type LampMode } from './stateCues';

// Where the off-track cone stands when the monitor's size is not known
const PROP_AT = { x: 0.36, z: 2.06 } as const;
const PROP_ALONG = 0.78;
const PROP_SINK = 0.012;
const PROP_SCALE = 1.25;

const LEGACY_SHADE = new Color('#FFE3AE');
const REST_SHADE = new Color('#D6C9AD');
const LIT_SHADE = new Color('#FFCB62');
const AMBER_SHADE = new Color('#FFAE3E');
const DISC_GOLD = new Color(LAMP_COLOR);
const DISC_AMBER = new Color('#FFA94D');
const LAMP_RATE = 5;

const geometries = new Map<string, BufferGeometry>();

function shared(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = geometries.get(key);
  if (!g) {
    g = make();
    g.userData.crewKeep = true;
    geometries.set(key, g);
  }
  return g;
}

// A small warning cone on a flat foot
const CONE = {
  radius: 0.042,
  height: 0.15,
  foot: 0.11,
  footH: 0.012,
  stripeFrom: 0.04,
  stripeTo: 0.076,
} as const;

function buildCone(): Group {
  const g = new Group();
  const { radius: r, height: h, foot, footH, stripeFrom, stripeTo } = CONE;
  const at = (y: number): number => r * (1 - y / h);
  const parts: [BufferGeometry, string, number][] = [
    [shared('cone-foot', () => new BoxGeometry(foot, footH, foot)), '#6B5848', footH / 2],
    [shared('cone-body', () => new ConeGeometry(r, h, 16, 1)), '#EC8445', footH + h / 2],
    [
      shared(
        'cone-stripe',
        () =>
          new CylinderGeometry(
            at(stripeTo) + 0.0012,
            at(stripeFrom) + 0.0012,
            stripeTo - stripeFrom,
            16,
          ),
      ),
      '#FFF9EE',
      footH + (stripeFrom + stripeTo) / 2,
    ],
  ];
  for (const [geometry, color, y] of parts) {
    const mesh = new Mesh(geometry, toonMaterial(color));
    mesh.position.y = y;
    mesh.castShadow = true;
    g.add(mesh);
  }
  addOutline(g, 0.005);
  return g;
}

// Free the shared geometries (the whole scene is going away).
export function disposeDeskCuesShared(): void {
  for (const g of geometries.values()) g.dispose();
  geometries.clear();
}

export interface DeskCueParts {
  desk: Group;
  monitor: MonitorScreen;
  info: DeskInfo;
  /** this desk's own lamp-shade material (not the shared one: each lamp has its own brightness) */
  shade: MeshBasicMaterial;
  /** The warm light pool on the desk top */
  discMaterial: MeshBasicMaterial;
  disc: Mesh;
}

export interface CueReport {
  visual: VisualState | null;
  screen: string;
  motion: string;
  lamp: LampMode;
  lampLevel: number;
  offTrack: OffTrackKind | null;
  prop: number;
  near: boolean;
  displayPx: number;
  level: CueMotionLevel;
  card: ReturnType<MonitorScreen['cardSnapshot']>;
}

export class DeskCues {
  private visual: VisualState | null = null;
  private offTrack: OffTrackKind | null = null;
  private cue: DeskCue = cueFor(null, null);
  private ambient = 0;
  private shown = 0;
  private target = 0;
  private amber = false;
  private lampDirty = true;
  private level: CueMotionLevel = 'full';
  private prop = 0;
  private readonly propGroup = buildCone();
  private disposed = false;

  constructor(private readonly parts: DeskCueParts) {
    this.propGroup.name = 'OffTrackProp';
    // it stands on top of the monitor, on the side of the screen the camera sees, a little left of
    // the middle
    const box = parts.monitor.bodyBounds();
    if (!box) this.propGroup.position.set(PROP_AT.x, DESK_TOP_Y + 0.46, PROP_AT.z);
    else
      this.propGroup.position.set(
        (box.min.x + box.max.x) / 2,
        box.max.y - PROP_SINK,
        box.min.z + (box.max.z - box.min.z) * PROP_ALONG,
      );
    this.propGroup.visible = false;
    parts.desk.add(this.propGroup);
    this.apply();
    // a desk that is never updated (a preview) still has the lamp it always had
    this.paintLamp();
  }

  setVisual(visual: VisualState | null): void {
    if (visual === this.visual || this.disposed) return;
    this.visual = visual;
    this.apply();
  }

  setOffTrack(kind: OffTrackKind | null): void {
    if (kind === this.offTrack || this.disposed) return;
    this.offTrack = kind;
    this.apply();
  }

  setAmbientLamp(level: number): void {
    if (level === this.ambient) return;
    this.ambient = level;
    this.lampDirty = true;
  }

  private apply(): void {
    this.cue = cueFor(this.visual, this.offTrack);
    this.parts.monitor.setStateCard(this.cue.screen);
    this.parts.info.setTone(this.cue.tone);
    this.lampDirty = true;
  }

  /** True while the lamp or the prop is still easing (a calm office wakes for it) */
  get animating(): boolean {
    return (
      this.lampDirty ||
      Math.abs(this.shown - this.target) > 0.004 ||
      this.prop !== (this.cue.prop === 'cone' ? 1 : 0)
    );
  }

  update(dt: number, t: number, level: CueMotionLevel): void {
    if (this.disposed) return;
    this.level = level;
    this.parts.monitor.updateCards(t, level);

    // the lamp
    const want = lampLevel(this.cue.lamp, this.ambient, t, level === 'still');
    this.target = want.level;
    this.amber = want.amber;
    const next =
      this.cue.lamp === 'ambient' ? want.level : easeToward(this.shown, want.level, dt, LAMP_RATE);
    if (next !== this.shown || this.lampDirty) {
      this.shown = next;
      this.lampDirty = false;
      this.paintLamp();
    }

    // the prop
    const wantProp = this.cue.prop === 'cone';
    if (this.prop !== (wantProp ? 1 : 0)) {
      this.prop = propAmount(this.prop, wantProp, dt);
      this.propGroup.visible = this.prop > 0.01;
      const k = this.prop * this.prop * (3 - 2 * this.prop);
      this.propGroup.scale.setScalar(Math.max(0.001, k * PROP_SCALE));
    }
  }

  private paintLamp(): void {
    const { shade, discMaterial, disc } = this.parts;
    const l = Math.min(1, Math.max(0, this.shown));
    if (this.cue.lamp === 'ambient') {
      // nothing is known about this agent: the lamp behaves as it always did
      shade.color.copy(LEGACY_SHADE).multiplyScalar(1 + 0.18 * l);
      discMaterial.opacity = 0.12 * l;
      discMaterial.color.copy(DISC_GOLD);
    } else {
      const lit = this.amber ? AMBER_SHADE : LIT_SHADE;
      shade.color
        .copy(REST_SHADE)
        .lerp(lit, l)
        .multiplyScalar(0.93 + (this.amber ? 0.4 : 0.35) * l);
      discMaterial.opacity = 0.17 * l;
      discMaterial.color.copy(this.amber ? DISC_AMBER : DISC_GOLD);
    }
    disc.visible = discMaterial.opacity > 0.004;
  }

  describe(): CueReport {
    return {
      visual: this.visual,
      screen: this.cue.screen,
      motion: this.cue.motion,
      lamp: this.cue.lamp,
      lampLevel: Math.round(this.shown * 1000) / 1000,
      offTrack: this.offTrack,
      prop: this.prop,
      near: this.parts.monitor.cardNear,
      displayPx: Math.round(this.parts.monitor.displayWidthPx),
      level: this.level,
      card: this.parts.monitor.cardSnapshot(),
    };
  }

  dispose(): void {
    this.disposed = true;
    // (the cone's geometries and its outlines' are shared by every desk: freed with the scene)
    this.propGroup.removeFromParent();
  }
}
