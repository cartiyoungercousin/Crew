// The small props of the lively office's activities, built in code like everything else (no asset)

import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Vector3,
  type Object3D,
} from 'three';
import { disposeToon, toonModel, type ToonResult } from '../character/glbToon';
import { FolderProp } from '../character/folder';
import { DESK_TOP_Y } from '../scene/deskLayout';
import { SPOT } from '../scene/furniture';

const PAD_AT = { x: SPOT.papers.x, z: SPOT.papers.z - 0.27 } as const;
const PAD_SIZE = { w: 0.18, h: 0.012, d: 0.2 } as const;

function buildPad(accent: string): { group: Group; toon: ToonResult } {
  const group = new Group();
  group.name = 'ActivityNotepad';
  const part = (
    geometry: BoxGeometry | CylinderGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
  ): Mesh => {
    const mesh = new Mesh(geometry, new MeshStandardMaterial({ color: new Color(color) }));
    mesh.name = `pad_${color.slice(1)}`;
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const { w, h, d } = PAD_SIZE;
  part(new BoxGeometry(w, h, d), '#fbf5e4', 0, h / 2, 0);
  // the binding strip across the top edge (away from the writer) in the agent's colour, then a few
  // ruled lines
  part(new BoxGeometry(w, h * 1.25, 0.03), accent, 0, h / 2 + 0.001, -d / 2 + 0.015);
  for (let i = 0; i < 4; i++)
    part(new BoxGeometry(w * 0.78, 0.0015, 0.006), '#b8c2d6', 0, h + 0.001, -0.06 + i * 0.05);
  // a pencil lying across the pad (the writer holds a second one in the hand: the hand is too small
  // to show it)
  const pencil = part(
    new CylinderGeometry(0.0065, 0.0065, 0.15, 8),
    '#f2c230',
    0.03,
    h + 0.008,
    0.07,
  );
  pencil.rotation.set(0, 0.5, Math.PI / 2);
  const toon = toonModel(group, 0.003);
  return { group, toon };
}

const PHONE = { w: 0.1, h: 0.19, d: 0.02 } as const;

function buildPhone(): { group: Group; materials: MeshBasicMaterial[]; toon: ToonResult } {
  const group = new Group();
  group.name = 'ActivityPhone';
  const body = new Mesh(
    new BoxGeometry(PHONE.w, PHONE.h, PHONE.d),
    new MeshStandardMaterial({ color: new Color('#d3d8e6') }),
  );
  body.name = 'phone_body';
  group.add(body);
  // the dark glass on the -z side
  const screenMaterial = new MeshBasicMaterial({ color: new Color('#2b3142') });
  screenMaterial.toneMapped = false;
  const screen = new Mesh(new BoxGeometry(PHONE.w * 0.82, PHONE.h * 0.86, 0.002), screenMaterial);
  screen.position.z = -PHONE.d / 2 - 0.0008;
  group.add(screen);
  const toon = toonModel(body, 0.004);
  return { group, materials: [screenMaterial], toon };
}

// What the actor tells the props each frame.
export interface ActivityPropFrame {
  notepad: boolean;
  /** the file should be in the hands, and how far open its cover is (0..1) */
  file: boolean;
  fileOpen: number;
  phone: boolean;
}

const _anchor = new Vector3();
const _hand = new Vector3();

export class ActivityProps {
  private pad: { group: Group; toon: ToonResult } | null = null;
  private padAmount = 0;
  private file: FolderProp | null = null;
  private fileAmount = 0;
  private fileOpen = 0;
  private phone: ReturnType<typeof buildPhone> | null = null;
  private phoneAmount = 0;

  constructor(
    private readonly desk: Object3D,
    private readonly scene: Object3D,
    private readonly accent: () => string,
    /** Compile a new prop's shader programs in the background (the scene's `warm`) */
    private readonly warm?: (root: Object3D) => Promise<void>,
  ) {}

  get showing(): boolean {
    return this.padAmount > 0.004 || this.fileAmount > 0.004 || this.phoneAmount > 0.004;
  }

  update(
    dt: number,
    frame: ActivityPropFrame,
    holdAt: (out: Vector3) => Vector3,
    handAt: (out: Vector3) => Vector3 | null,
    yaw: number,
    scale: number,
  ): void {
    if (frame.notepad && !this.pad) {
      this.pad = buildPad(this.accent());
      this.pad.group.position.set(PAD_AT.x, DESK_TOP_Y, PAD_AT.z);
      this.pad.group.visible = false;
      this.desk.add(this.pad.group);
      void this.warm?.(this.pad.group).catch(() => undefined);
    }
    if (this.pad) {
      const want = frame.notepad ? 1 : 0;
      this.padAmount += (want - this.padAmount) * Math.min(1, dt * 8);
      if (Math.abs(want - this.padAmount) < 0.004) this.padAmount = want;
      this.pad.group.visible = this.padAmount > 0.01;
      const a = Math.max(0.001, this.padAmount);
      this.pad.group.scale.set(a, a, a);
    }

    if (frame.file && !this.file) {
      this.file = new FolderProp(this.accent(), 'Notes');
      this.file.setScale(0.001);
      this.file.group.visible = false;
      this.scene.add(this.file.group);
      void this.warm?.(this.file.group).catch(() => undefined);
    }
    if (this.file) {
      const want = frame.file ? 1 : 0;
      this.fileAmount += (want - this.fileAmount) * Math.min(1, dt * 9);
      if (Math.abs(want - this.fileAmount) < 0.004) this.fileAmount = want;
      this.file.group.visible = this.fileAmount > 0.01;
      if (this.file.group.visible) {
        holdAt(_anchor);
        this.file.group.position.set(_anchor.x, _anchor.y, _anchor.z);
        this.file.group.rotation.y = yaw;
        this.file.setScale(Math.max(0.001, 0.95 * this.fileAmount));
        this.fileOpen += (frame.fileOpen - this.fileOpen) * Math.min(1, dt * 6);
        this.file.setOpen(this.fileOpen);
      }
    }

    if (frame.phone && !this.phone) {
      this.phone = buildPhone();
      this.phone.group.visible = false;
      this.scene.add(this.phone.group);
      void this.warm?.(this.phone.group).catch(() => undefined);
    }
    if (this.phone) {
      const want = frame.phone ? 1 : 0;
      this.phoneAmount += (want - this.phoneAmount) * Math.min(1, dt * 9);
      if (Math.abs(want - this.phoneAmount) < 0.004) this.phoneAmount = want;
      const hand = this.phoneAmount > 0.01 ? handAt(_hand) : null;
      this.phone.group.visible = hand !== null;
      if (hand) {
        // in the right palm, a little ahead of it, the lit face tilted up toward the head
        const s = Math.sin(yaw);
        const c = Math.cos(yaw);
        this.phone.group.position.set(
          hand.x + s * 0.045 * scale,
          hand.y + 0.03 * scale,
          hand.z + c * 0.045 * scale,
        );
        this.phone.group.rotation.order = 'YXZ';
        this.phone.group.rotation.set(0.95, yaw, 0);
        this.phone.group.scale.setScalar(scale * Math.max(0.05, this.phoneAmount));
      }
    }
  }

  dispose(): void {
    if (this.pad) {
      this.pad.group.removeFromParent();
      this.pad.group.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
      disposeToon(this.pad.toon);
      this.pad = null;
    }
    this.file?.dispose();
    this.file = null;
    if (this.phone) {
      this.phone.group.removeFromParent();
      this.phone.group.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
      for (const m of this.phone.materials) m.dispose();
      disposeToon(this.phone.toon);
      this.phone = null;
    }
  }
}
