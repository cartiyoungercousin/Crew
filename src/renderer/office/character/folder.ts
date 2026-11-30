// The folder a handoff carries

import {
  BoxGeometry,
  CanvasTexture,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshToonMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three';
import { toonMaterial } from '../scene/style/toon';

/** body size at scale 1 (x across, y thickness, z depth) */
export const FOLDER_SIZE = { w: 0.2, h: 0.016, d: 0.27 };

let sharedBody: BoxGeometry | null = null;
let sharedTab: BoxGeometry | null = null;
let sharedPaper: BoxGeometry | null = null;
let sharedLabel: PlaneGeometry | null = null;
let users = 0;

function geometries() {
  sharedBody ??= new BoxGeometry(FOLDER_SIZE.w, FOLDER_SIZE.h, FOLDER_SIZE.d);
  sharedTab ??= new BoxGeometry(FOLDER_SIZE.w * 0.4, FOLDER_SIZE.h, 0.035);
  sharedPaper ??= new BoxGeometry(FOLDER_SIZE.w * 0.88, 0.004, FOLDER_SIZE.d * 0.9);
  sharedLabel ??= new PlaneGeometry(FOLDER_SIZE.w * 0.82, FOLDER_SIZE.d * 0.34);
  return { body: sharedBody, tab: sharedTab, paper: sharedPaper, label: sharedLabel };
}

// A white label with the title and a stripe in the folder's color.
function drawLabel(title: string, color: string): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 160;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#fbf7ec';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 14, c.height);
    ctx.fillStyle = '#24283a';
    ctx.font = '700 36px system-ui, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';
    // Up to three short lines, wrapped on spaces
    const lines: string[] = [];
    let line = '';
    for (const word of title.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > 214 && line) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    const shown = lines.slice(0, 3);
    if (lines.length > 3) shown[2] = `${shown[2] ?? ''}…`;
    const lineHeight = 44;
    const top = c.height / 2 - ((shown.length - 1) * lineHeight) / 2;
    shown.forEach((text, i) => {
      let t = text;
      while (t.length > 1 && ctx.measureText(t).width > 214) t = t.slice(0, -2) + '…';
      ctx.fillText(t, 28, top + i * lineHeight);
    });
  }
  const texture = new CanvasTexture(c);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

export class FolderProp {
  readonly group = new Group();
  private readonly cover = new Group();
  private readonly materials: MeshBasicMaterial[] = [];
  private readonly lambert: MeshToonMaterial[] = [];
  private readonly texture: CanvasTexture;
  private opacity = 1;
  private disposed = false;

  constructor(color: string, title: string) {
    users++;
    const g = geometries();
    const { w, h, d } = FOLDER_SIZE;
    const body = toonMaterial(color, { unique: true });
    const inside = toonMaterial('#EDE6D6', { unique: true });
    const paper = toonMaterial('#FFFDF6', { unique: true });
    this.lambert.push(body, inside, paper);

    // Back panel + a sheet of paper that shows when the cover opens
    const back = new Mesh(g.body, inside);
    back.position.y = h / 2;
    this.group.add(back);
    const sheet = new Mesh(g.paper, paper);
    sheet.position.set(0, h + 0.003, 0.004);
    this.group.add(sheet);

    // Front cover: hinged on its back edge (z = -d/2), carries the tab and the label
    this.cover.position.set(0, h + 0.002, -d / 2);
    const lid = new Mesh(g.body, body);
    lid.position.set(0, h / 2, d / 2);
    this.cover.add(lid);
    const tab = new Mesh(g.tab, body);
    tab.position.set(-w * 0.28, h / 2, d + 0.017);
    this.cover.add(tab);
    this.texture = drawLabel(title, color);
    const labelMaterial = new MeshBasicMaterial({ map: this.texture, transparent: true });
    this.materials.push(labelMaterial);
    const label = new Mesh(g.label, labelMaterial);
    label.rotation.x = -Math.PI / 2;
    label.position.set(0, h + 0.002, d * 0.5);
    this.cover.add(label);
    this.group.add(this.cover);
  }

  setOpen(amount: number): void {
    this.cover.rotation.x = -Math.min(1, Math.max(0, amount)) * 1.9;
  }

  setScale(scale: number): void {
    this.group.scale.setScalar(Math.max(0.0001, scale));
  }

  // 0..1, fades the whole folder (it is only visible while above ~0).
  setOpacity(opacity: number): void {
    const o = Math.min(1, Math.max(0, opacity));
    if (o === this.opacity) return;
    this.opacity = o;
    for (const m of [...this.lambert, ...this.materials]) {
      m.transparent = o < 1;
      m.opacity = o;
    }
    this.group.visible = o > 0.01;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.texture.dispose();
    for (const m of [...this.lambert, ...this.materials]) m.dispose();
    users--;
    if (users === 0) {
      sharedBody?.dispose();
      sharedTab?.dispose();
      sharedPaper?.dispose();
      sharedLabel?.dispose();
      sharedBody = sharedTab = sharedPaper = null;
      sharedLabel = null;
    }
  }
}
