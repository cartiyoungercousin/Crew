import {
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Shape,
  Vector3,
  type BufferGeometry,
  type MeshToonMaterial,
} from 'three';
import { STATE, SURFACE, UI } from '../../../shared/theme/sceneTokens';
import { addOutline } from '../../scene/style/outline';
import { toonMaterial } from '../../scene/style/toon';

const WIDTH = 0.12;
const HEIGHT = 0.23;
const DEPTH = 0.025;
const CORNER = 0.025;
const SIDE = 0.18;
const DROP = 0.07;
const FORWARD = 0.03;
// The way the office camera looks in from, as a yaw: (1, _, 1) in world space (OfficeScene's
// CAMERA_DIRECTION).
const CAMERA_YAW = Math.PI / 4;

export function earSide(yaw: number): 1 | -1 {
  // right = (-cos, 0, sin); the camera is toward (sin, 0, cos) of CAMERA_YAW
  const toward = -Math.cos(yaw) * Math.sin(CAMERA_YAW) + Math.sin(yaw) * Math.cos(CAMERA_YAW);
  return toward >= 0 ? 1 : -1;
}

export function phoneAnchor(
  head: { x: number; y: number; z: number },
  yaw: number,
  scale: number,
  out: Vector3,
  side: 1 | -1 = 1,
): Vector3 {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  // right = forward x up = (-cos, 0, sin)
  return out.set(
    head.x + (-c * SIDE * side + s * FORWARD) * scale,
    head.y + DROP * scale,
    head.z + (s * SIDE * side + c * FORWARD) * scale,
  );
}

function roundedPlate(): BufferGeometry {
  const w = WIDTH / 2;
  const h = HEIGHT / 2;
  const r = CORNER;
  const shape = new Shape();
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);
  const geometry = new ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: false,
    curveSegments: 4,
  });
  geometry.translate(0, 0, -DEPTH / 2);
  return geometry;
}

export class PhoneProp {
  // add to the scene (not to the rig): `update` places it every frame.
  readonly group = new Group();
  private readonly body: Mesh;
  private readonly screen: Mesh;
  private readonly bodyGeometry: BufferGeometry;
  private readonly screenGeometry: BufferGeometry;
  private readonly screenMaterial: MeshBasicMaterial;
  private readonly bodyMaterial: MeshToonMaterial;
  private open = false;
  /** 0 = away, 1 = at the ear (eased, so it lifts and drops instead of popping) */
  private amount = 0;

  constructor() {
    this.bodyGeometry = roundedPlate();
    this.bodyMaterial = toonMaterial(UI.text);
    this.body = new Mesh(this.bodyGeometry, this.bodyMaterial);
    // the lit face, a little smaller, on the +Z side (turned toward the camera in `update`)
    this.screenGeometry = roundedPlate();
    this.screenMaterial = new MeshBasicMaterial({ color: STATE.working.tint });
    this.screenMaterial.toneMapped = false;
    this.screen = new Mesh(this.screenGeometry, this.screenMaterial);
    this.screen.scale.set(0.78, 0.84, 0.2);
    this.screen.position.z = DEPTH / 2 + 0.0005;
    this.body.add(this.screen);
    addOutline(this.body, 0.006, SURFACE.outline);
    this.group.add(this.body);
    this.group.visible = false;
  }

  setOpen(on: boolean): void {
    this.open = on;
  }

  get isOpen(): boolean {
    return this.open;
  }

  update(
    dt: number,
    time: number,
    head: Vector3,
    yaw: number,
    scale: number,
    reduced: boolean,
  ): void {
    const goal = this.open ? 1 : 0;
    this.amount += (goal - this.amount) * Math.min(1, dt * 10);
    if (Math.abs(goal - this.amount) < 0.01) this.amount = goal;
    this.group.visible = this.amount > 0;
    if (!this.group.visible) return;
    phoneAnchor(head, yaw, scale, this.group.position, earSide(yaw));
    // lifted from below the chin as it comes up; a very small sway while talking
    this.group.position.y -= (1 - this.amount) * 0.12 * scale;
    this.group.scale.setScalar(scale * (0.4 + 0.6 * this.amount));
    const sway = reduced ? 0 : Math.sin(time * 3.2) * 0.04;
    // the lit face to the camera, the top leaning in toward the head a little
    this.group.rotation.order = 'YXZ';
    this.group.rotation.set(-0.12, CAMERA_YAW, -0.18 * earSide(yaw) + sway);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.bodyGeometry.dispose();
    this.screenGeometry.dispose();
    this.screenMaterial.dispose();
    // the body material and the outline hull material are shared and cached: not disposed one by
    // one
  }
}
