// The things the user's avatar holds and pins

import {
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  SRGBColorSpace,
  SphereGeometry,
  type MeshToonMaterial,
} from 'three';
import { MUG_GEOMETRY, loadMugModel } from './mugModel';
import { addOutline, PROP_OUTLINE } from '../scene/style/outline';
import { toonMaterial } from '../scene/style/toon';
import { PAPER, panelBend, REFERENCE_HEIGHT } from './heldItems';

const NEWSPAPER_COLORS = {
  paper: '#FFFDF6',
  paper_back: '#F2EBDD',
  print: '#8E8579',
  headline: '#4B5C84',
  photo: '#F28B82',
};

export type PaperState = 'held' | 'lap' | 'folded' | 'carried' | 'hidden';

export const FOLD_SWAP = 0.55;

export const PAPER_OUTLINE = 0.0035;
const PAPER_INK = '#8C7E6C';

function pageTexture(kind: 'front' | 'inside' | 'back' | 'sheet'): CanvasTexture {
  const w = 256;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d');
  if (g) {
    g.fillStyle = NEWSPAPER_COLORS.paper;
    g.fillRect(0, 0, w, h);
    const lines = (x: number, y: number, cols: number, colW: number, rows: number): void => {
      g.fillStyle = NEWSPAPER_COLORS.print;
      for (let c = 0; c < cols; c++) {
        for (let r = 0; r < rows; r++) {
          const len = colW * (r % 5 === 4 ? 0.6 : 1);
          g.fillRect(x + c * (colW + 8), y + r * 9, len, 3);
        }
      }
    };
    g.fillStyle = NEWSPAPER_COLORS.headline;
    if (kind === 'front') {
      g.fillRect(14, 16, w - 28, 26);
      g.fillRect(14, 52, w * 0.6, 14);
      g.fillStyle = NEWSPAPER_COLORS.photo;
      g.fillRect(14, 78, 104, 80);
      lines(126, 80, 1, 112, 9);
      lines(14, 172, 2, 108, 18);
    } else if (kind === 'inside') {
      g.fillRect(14, 16, w * 0.7, 14);
      lines(14, 44, 2, 108, 30);
      g.fillStyle = NEWSPAPER_COLORS.photo;
      g.fillRect(138, 44, 104, 60);
    } else if (kind === 'sheet') {
      g.fillRect(14, 16, w * 0.55, 14);
      g.fillStyle = NEWSPAPER_COLORS.photo;
      g.fillRect(14, 40, 80, 56);
      lines(102, 42, 1, 140, 7);
      lines(14, 112, 2, 108, 24);
    } else {
      g.fillRect(14, 16, w * 0.5, 12);
      lines(14, 40, 2, 108, 34);
    }
  }
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class NewspaperModel {
  readonly group = new Group();
  readonly spine = new Group();
  private readonly flipHinge = new Group();
  private readonly textures: CanvasTexture[] = [];
  private readonly materials: MeshToonMaterial[] = [];
  readonly width = PAPER.width;
  readonly pageHeight = PAPER.pageHeight;

  constructor() {
    this.group.name = 'OwnerNewspaper';
    this.spine.name = 'NewspaperSpine';
    this.group.add(this.spine);
    const half = this.width / 2;
    const phi = panelBend();
    const panel = (side: 1 | -1, front: CanvasTexture, back: CanvasTexture): Group => {
      const hinge = new Group();
      hinge.rotation.y = -side * phi;
      const edge = toonMaterial(NEWSPAPER_COLORS.paper_back);
      const f = toonMaterial(NEWSPAPER_COLORS.paper, { map: front });
      const b = toonMaterial(NEWSPAPER_COLORS.paper, { map: back });
      this.materials.push(f, b);
      const geo = new BoxGeometry(half, this.pageHeight, PAPER.thickness);
      geo.translate((side * half) / 2, 0, 0);
      const mesh = new Mesh(geo, [edge, edge, edge, edge, f, b]);
      mesh.castShadow = true;
      hinge.add(mesh);
      return hinge;
    };
    const tFront = pageTexture('front');
    const tInside = pageTexture('inside');
    const tBack = pageTexture('back');
    const tSheet = pageTexture('sheet');
    this.textures.push(tFront, tInside, tBack, tSheet);
    this.spine.add(panel(-1, tInside, tBack), panel(1, tFront, tBack));
    // the hinged sheet lies on the right panel, a hair above it, and turns over to the left
    const sheetGeo = new BoxGeometry(half, this.pageHeight * 0.98, PAPER.thickness);
    sheetGeo.translate(half / 2, 0, 0);
    const sheetMat = toonMaterial(NEWSPAPER_COLORS.paper, { map: tSheet });
    this.materials.push(sheetMat);
    const sheet = new Mesh(sheetGeo, sheetMat);
    sheet.castShadow = true;
    sheet.position.z = PAPER.thickness * 1.5;
    this.flipHinge.add(sheet);
    this.flipHinge.rotation.y = -phi;
    this.spine.add(this.flipHinge);
    addOutline(this.group, PAPER_OUTLINE, PAPER_INK);
    this.group.scale.setScalar(1);
    this.flipHinge.visible = false;
  }

  setFlip(amount: number): void {
    const k = Math.min(1, Math.max(0, amount));
    const phi = panelBend();
    this.flipHinge.visible = k > 0.001;
    this.flipHinge.rotation.y = -(phi + k * (Math.PI - 2 * phi));
  }

  setFold(amount: number): void {
    this.spine.scale.x = 1 - 0.5 * Math.min(1, Math.max(0, amount));
  }

  /** The open width now (a fold narrows it), as a fraction of the full width */
  get openAmount(): number {
    return this.spine.scale.x;
  }

  // Scale the model to a character of this standing height (the model is built for 1.625).
  fitTo(height: number): void {
    this.group.scale.setScalar(height / REFERENCE_HEIGHT);
  }

  dispose(): void {
    for (const t of this.textures) t.dispose();
    for (const m of this.materials) m.dispose();
  }
}

// The folded paper in one hand
function buildFoldedPaper(): Group {
  const group = new Group();
  group.name = 'OwnerNewspaperFolded';
  const body = new Mesh(new BoxGeometry(0.1, 0.034, 0.15), toonMaterial(NEWSPAPER_COLORS.paper));
  body.castShadow = true;
  // the creased edge: a slightly darker spine along one side
  const spine = new Mesh(
    new BoxGeometry(0.012, 0.036, 0.152),
    toonMaterial(NEWSPAPER_COLORS.paper_back),
  );
  spine.position.x = -0.044;
  const headline = new Mesh(
    new BoxGeometry(0.07, 0.002, 0.016),
    toonMaterial(NEWSPAPER_COLORS.headline),
  );
  headline.position.set(0.006, 0.018, -0.045);
  const photo = new Mesh(
    new BoxGeometry(0.036, 0.002, 0.036),
    toonMaterial(NEWSPAPER_COLORS.photo),
  );
  photo.position.set(-0.012, 0.018, 0.022);
  const text = new Mesh(new BoxGeometry(0.03, 0.002, 0.052), toonMaterial(NEWSPAPER_COLORS.print));
  text.position.set(0.026, 0.018, 0.024);
  for (const m of [spine, headline, photo, text]) m.userData.noOutline = true;
  group.add(body, spine, headline, photo, text);
  addOutline(group, PROP_OUTLINE);
  group.visible = false;
  return group;
}

export interface PaperPose {
  p: readonly [number, number, number];
  r: readonly [number, number, number];
}

// The newspaper and the mug of one avatar. Everything is optional: a missing model just means no
// prop.
export class OwnerProps {
  readonly paper: Group;
  readonly newspaper = new NewspaperModel();
  // add to the right hand bone.
  readonly mug = new Group();
  readonly mugRim = MUG_GEOMETRY.rim;
  // Where the mug's handle is gripped, in mug space.
  readonly mugGrip = MUG_GEOMETRY.grip;
  /** add to the right hand bone: the folded paper while the avatar walks */
  readonly folded = buildFoldedPaper();
  private state: PaperState = 'hidden';
  private foldAmount = 0;
  private disposed = false;
  private gripped = false;
  private presets: Partial<Record<PaperState, PaperPose>> = {};

  constructor() {
    this.paper = this.newspaper.group;
    this.paper.visible = false;
    this.mug.name = 'OwnerMug';
    this.mug.visible = false;
    void loadMugModel().then((root) => {
      if (!root || this.disposed) return;
      this.mug.add(root);
    });
  }

  /** Where the paper goes for 'lap' (the avatar knows its own body) */
  setPresets(presets: Partial<Record<PaperState, PaperPose>>): void {
    this.presets = presets;
    this.applyPreset();
  }

  setState(state: PaperState): void {
    this.state = state;
    this.refresh();
    this.applyPreset();
  }

  private refresh(): void {
    const s = this.state;
    const foldedShows = s === 'carried' || (s === 'folded' && this.foldAmount >= FOLD_SWAP);
    this.paper.visible = s === 'held' || s === 'lap' || (s === 'folded' && !foldedShows);
    this.folded.visible = foldedShows;
  }

  get foldedVisible(): boolean {
    return this.folded.visible;
  }

  get inHands(): boolean {
    return this.gripped && (this.state === 'held' || this.state === 'folded');
  }

  setGripped(gripped: boolean): void {
    this.gripped = gripped;
    if (!gripped) {
      this.paper.matrixAutoUpdate = true;
      this.applyPreset();
    }
  }

  private applyPreset(): void {
    if (this.gripped) return;
    const preset = this.presets[this.state];
    if (!preset) return;
    this.paper.matrixAutoUpdate = true;
    this.paper.position.set(preset.p[0], preset.p[1], preset.p[2]);
    this.paper.rotation.set(preset.r[0], preset.r[1], preset.r[2]);
  }

  get paperState(): PaperState {
    return this.state;
  }

  setFlip(amount: number): void {
    this.newspaper.setFlip(amount);
  }

  setFold(amount: number): void {
    this.foldAmount = Math.min(1, Math.max(0, amount));
    this.newspaper.setFold(this.foldAmount);
    this.refresh();
  }

  setMugVisible(on: boolean): void {
    this.mug.visible = on;
  }

  dispose(): void {
    this.disposed = true;
    this.paper.removeFromParent();
    this.mug.removeFromParent();
    this.folded.removeFromParent();
    this.newspaper.dispose();
  }
}

export class PinnedCard {
  readonly group = new Group();
  private readonly materials: MeshBasicMaterial[] = [];
  private age = 0;

  constructor(
    color: string,
    private readonly lifeSeconds = 90,
  ) {
    const sheet = new Mesh(
      new BoxGeometry(0.2, 0.14, 0.012),
      toonMaterial(color, { unique: true }),
    );
    const pin = new Mesh(
      new SphereGeometry(0.014, 8, 6),
      new MeshBasicMaterial({ color: '#E5484D' }),
    );
    pin.position.set(0, 0.05, 0.012);
    this.materials.push(pin.material as MeshBasicMaterial);
    this.group.add(sheet, pin);
    sheet.castShadow = true;
    addOutline(this.group, PROP_OUTLINE);
    this.group.scale.setScalar(0.001);
  }

  update(dt: number): boolean {
    this.age += dt;
    const pop = Math.min(1, this.age / 0.25);
    const fade =
      this.age > this.lifeSeconds ? Math.max(0, 1 - (this.age - this.lifeSeconds) / 0.8) : 1;
    this.group.scale.setScalar(Math.max(0.001, pop * fade));
    return fade > 0;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) mesh.geometry.dispose();
    });
    for (const m of this.materials) m.dispose();
  }
}
