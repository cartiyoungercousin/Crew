// The only ground the backdrop has

import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshToonMaterial,
  type BufferGeometry,
} from 'three';
import { toonGradient, toonMaterial } from '../style/toon';
import { buildExtras } from './portals';
import { STAGES, type BackdropTheme, type LaneWorld, type StageId } from './theme';

interface Piece {
  group: Group;
  /** 0 = gone, 1 = fully grown */
  grow: number;
}

const THICKNESS = 0.05;
const DASH = { length: 0.34, gap: 0.42, width: 0.045 };

let extrasMaterial: MeshToonMaterial | null = null;
function extrasToon(): MeshToonMaterial {
  extrasMaterial ??= new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  return extrasMaterial;
}

export class Ribbons {
  readonly group = new Group();
  private readonly pieces = new Map<StageId, Piece>();
  private readonly geometries: BufferGeometry[] = [];
  private key = '';

  constructor(private readonly theme: BackdropTheme) {
    this.group.name = 'BackdropRibbons';
  }

  setLanes(lanes: Readonly<Record<StageId, LaneWorld>>, key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.clear();
    for (const stage of STAGES) {
      const lane = this.theme.lanes[stage];
      if (!lane.color) continue; // the sky lane is only a line for actors to follow
      const w = lanes[stage];
      const group = new Group();
      const body = lane.disc
        ? new CylinderGeometry(lane.width / 2, lane.width / 2, THICKNESS, 28)
        : new BoxGeometry(lane.width, THICKNESS, w.length);
      this.geometries.push(body);
      const surface = new Mesh(body, toonMaterial(lane.color));
      surface.position.y = -THICKNESS / 2;
      surface.userData.noAO = true;
      group.add(surface);
      if (lane.disc) {
        const shine = new CylinderGeometry(lane.width * 0.32, lane.width * 0.32, THICKNESS, 24);
        this.geometries.push(shine);
        const inner = new Mesh(shine, toonMaterial('#BCE3F6'));
        inner.position.y = -THICKNESS / 2 + 0.006;
        inner.userData.noAO = true;
        group.add(inner);
      } else if (lane.line) {
        const dash = new BoxGeometry(DASH.width, 0.012, DASH.length);
        this.geometries.push(dash);
        const count = Math.max(1, Math.floor(w.length / (DASH.length + DASH.gap)));
        const dashes = new InstancedMesh(dash, toonMaterial(lane.line), count);
        const m = new Matrix4();
        for (let i = 0; i < count; i++) {
          m.makeTranslation(0, 0.004, -w.length / 2 + (i + 0.5) * (w.length / count));
          dashes.setMatrixAt(i, m);
        }
        dashes.userData.noAO = true;
        dashes.frustumCulled = false;
        group.add(dashes);
      }
      // the verge beside the ribbon and a portal at each end (portals.ts)
      const extras = buildExtras(stage, lane.width, w.length, lane.color);
      if (extras) {
        this.geometries.push(extras);
        const mesh = new Mesh(extras, extrasToon());
        mesh.frustumCulled = false;
        group.add(mesh);
      }
      // lanes that share a line must not fight over the same pixels: each stage sits a hair above
      // the one before
      group.position.set((w.ax + w.bx) / 2, w.y + STAGES.indexOf(stage) * 0.004, (w.az + w.bz) / 2);
      group.rotation.y = Math.atan2(w.dx, w.dz);
      group.scale.set(0, 1, 0);
      group.visible = false;
      group.traverse((o) => {
        o.userData.noAO = true;
      });
      this.pieces.set(stage, { group, grow: 0 });
      this.group.add(group);
    }
  }

  // grow the ribbons of the stages in use, shrink the others.
  update(dt: number, active: ReadonlySet<StageId>): void {
    for (const [stage, piece] of this.pieces) {
      const want = active.has(stage) ? 1 : 0;
      if (piece.grow === want) continue;
      const step = dt / 0.9;
      piece.grow =
        want > piece.grow ? Math.min(1, piece.grow + step) : Math.max(0, piece.grow - step);
      const k = piece.grow * piece.grow * (3 - 2 * piece.grow);
      const lane = this.theme.lanes[stage];
      piece.group.visible = piece.grow > 0.001;
      if (lane.disc) piece.group.scale.set(k, 1, k);
      else piece.group.scale.set(k, 1, 1);
    }
  }

  showing(): StageId[] {
    const out: StageId[] = [];
    for (const [stage, piece] of this.pieces) if (piece.group.visible) out.push(stage);
    return out;
  }

  setAllGrown(): void {
    for (const piece of this.pieces.values()) {
      piece.grow = 1;
      piece.group.visible = true;
      piece.group.scale.set(1, 1, 1);
    }
  }

  private clear(): void {
    for (const piece of this.pieces.values()) this.group.remove(piece.group);
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.pieces.clear();
  }

  dispose(): void {
    this.clear();
  }
}
